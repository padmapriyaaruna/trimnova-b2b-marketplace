"""
Pytest tests for VDP Studio backend.
Run: cd vdp-studio/backend && pytest tests/ -v
"""

import io
import pytest
from pathlib import Path

# ─── EAN-13 Tests ─────────────────────────────────────────────────────────────

class TestEan13:
    def test_check_digit_valid(self):
        from app.svg_utils import ean13_check_digit, validate_and_fix_ean13
        # 8901234567897 — check digit is 7
        assert ean13_check_digit("890123456789") == 7

    def test_validate_12_digits(self):
        from app.svg_utils import validate_and_fix_ean13
        result = validate_and_fix_ean13("890123456789")
        assert result == "8901234567897"
        assert len(result) == 13

    def test_validate_13_digits_correct(self):
        from app.svg_utils import validate_and_fix_ean13
        result = validate_and_fix_ean13("8901234567897")
        assert result == "8901234567897"

    def test_validate_13_digits_wrong_check(self):
        from app.svg_utils import validate_and_fix_ean13
        with pytest.raises(ValueError, match="check digit invalid"):
            validate_and_fix_ean13("8901234567890")  # wrong last digit

    def test_generate_ean13_svg_contains_bars(self):
        from app.svg_utils import generate_ean13_svg
        svg = generate_ean13_svg("8901234567897")
        assert "<svg" in svg or "<?xml" in svg
        assert "rect" in svg or "path" in svg  # bars are rects or paths


# ─── SVG Normalization Tests ──────────────────────────────────────────────────

class TestSvgNormalization:
    def test_normalize_assigns_ids(self):
        from app.svg_utils import normalize_svg
        svg = b"""<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600">
          <rect width="400" height="600"/>
          <text x="10" y="20">Hello</text>
          <g><rect x="10" y="10" width="100" height="30"/></g>
        </svg>"""
        normalized, meta = normalize_svg(svg)
        assert 'id="vdp_' in normalized
        assert meta["width"] == "400"
        assert meta["height"] == "600"

    def test_normalize_preserves_existing_ids(self):
        from app.svg_utils import normalize_svg
        svg = b"""<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="200" height="300">
          <text id="style_no" x="10" y="20">STYLE</text>
          <rect id="ean_code" x="10" y="10" width="100" height="30"/>
        </svg>"""
        normalized, meta = normalize_svg(svg)
        assert 'id="style_no"' in normalized
        assert 'id="ean_code"' in normalized

    def test_meta_extracts_dimensions(self):
        from app.svg_utils import normalize_svg
        svg = b"""<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 595 842">
          <text>Test</text>
        </svg>"""
        _, meta = normalize_svg(svg)
        assert "595" in meta["viewBox"] or meta["viewBox"] != ""


# ─── Size Chart Injection Tests ───────────────────────────────────────────────

class TestSizeChartInjection:
    def _get_test_svg(self):
        svg = b"""<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">
          <text id="size_code" x="200" y="430">M</text>
          <text id="size_cm" x="200" y="466">—</text>
          <text id="size_m_chest" x="170" y="18">—</text>
          <text id="size_l_chest" x="210" y="18">—</text>
          <rect id="highlight_M" x="148" y="268" width="44" height="80" visibility="hidden"/>
          <rect id="highlight_L" x="192" y="268" width="44" height="80" visibility="hidden"/>
        </svg>"""
        from lxml import etree
        return etree.fromstring(svg)

    def test_inject_size_code(self):
        from app.svg_utils import inject_size_data
        from lxml import etree
        root = self._get_test_svg()
        chart = {"sizes": {"M": {"chest_cm": "96-101", "length_cm": "72"}, "L": {"chest_cm": "101-106", "length_cm": "74"}}}
        inject_size_data(root, chart, "M", "chest_cm")
        size_code = root.find(".//*[@id='size_code']")
        assert size_code.text == "M"

    def test_inject_highlight_visibility(self):
        from app.svg_utils import inject_size_data
        from lxml import etree
        root = self._get_test_svg()
        chart = {"sizes": {"M": {"chest_cm": "96-101"}, "L": {"chest_cm": "101-106"}}}
        inject_size_data(root, chart, "L", "chest_cm")
        highlight_m = root.find(".//*[@id='highlight_M']")
        highlight_l = root.find(".//*[@id='highlight_L']")
        assert highlight_m.get("visibility") == "hidden"
        assert highlight_l.get("visibility") == "visible"

    def test_inject_cm_value(self):
        from app.svg_utils import inject_size_data
        from lxml import etree
        root = self._get_test_svg()
        chart = {"sizes": {"M": {"chest_cm": "96-101", "length_cm": "72"}}}
        inject_size_data(root, chart, "M", "chest_cm")
        size_cm = root.find(".//*[@id='size_cm']")
        assert "96-101" in size_cm.text


# ─── Barcode Injection Tests ──────────────────────────────────────────────────

class TestBarcodeInjection:
    def test_embed_barcode_replaces_placeholder(self):
        from app.svg_utils import embed_barcode_in_svg
        from lxml import etree
        svg = b"""<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="400" height="600">
          <rect id="ean_code" x="60" y="530" width="280" height="60" data-field-type="EAN-13 Barcode Slot"/>
        </svg>"""
        root = etree.fromstring(svg)
        embed_barcode_in_svg(root, "ean_code", "8901234567897")
        # The original rect should be gone
        orig = root.find(".//*[@id='ean_code']")
        assert orig is None
        # A new barcode group should exist
        barcode_g = root.find(".//*[@id='ean_code_barcode']")
        assert barcode_g is not None


# ─── PDF Export Tests ─────────────────────────────────────────────────────────

class TestPdfExport:
    def test_svg_to_pdf_returns_bytes(self):
        from app.svg_utils import svg_to_pdf_bytes
        svg = """<?xml version="1.0"?>
        <svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">
          <rect width="200" height="100" fill="white"/>
          <text x="10" y="50" font-size="20" fill="black">Test PDF</text>
        </svg>"""
        try:
            pdf = svg_to_pdf_bytes(svg)
            assert pdf[:4] == b"%PDF" or len(pdf) > 100
        except RuntimeError:
            pytest.skip("No PDF library available in this environment")
