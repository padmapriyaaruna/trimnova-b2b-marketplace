"""
SVG normalization, barcode injection, and size chart utilities.
All vector operations — no rasterization.
"""

import io
import re
import uuid
import subprocess
import tempfile
import os
from pathlib import Path
from typing import Dict, Any, Optional, List, Tuple

from lxml import etree


SVG_NS = "http://www.w3.org/2000/svg"
NSMAP = {"svg": SVG_NS}

# ─── EAN-13 Vector Barcode ───────────────────────────────────────────────────

def ean13_check_digit(digits_12: str) -> int:
    """Calculate EAN-13 check digit from first 12 digits."""
    total = sum(
        int(d) * (3 if i % 2 else 1)
        for i, d in enumerate(digits_12)
    )
    return (10 - (total % 10)) % 10


def validate_and_fix_ean13(code: str) -> str:
    """Accept 12 or 13-digit code; validate/compute check digit."""
    code = re.sub(r"[^0-9]", "", code)
    if len(code) == 12:
        code = code + str(ean13_check_digit(code))
    if len(code) != 13:
        raise ValueError(f"EAN-13 must be 12 or 13 digits, got: {code!r}")
    expected = ean13_check_digit(code[:12])
    if int(code[12]) != expected:
        raise ValueError(f"EAN-13 check digit invalid for {code}")
    return code


def generate_ean13_svg(ean_code: str) -> str:
    """
    Generate a pure-vector EAN-13 barcode as an SVG string using python-barcode.
    Returns the full SVG content.
    """
    try:
        import barcode
        from barcode.writer import SVGWriter
    except ImportError:
        raise ImportError("python-barcode is required: pip install python-barcode")

    code = validate_and_fix_ean13(ean_code)
    buf = io.BytesIO()
    ean = barcode.get("ean13", code, writer=SVGWriter())
    ean.write(buf, options={
        "module_width": 0.33,
        "module_height": 15.0,
        "font_size": 8,
        "text_distance": 2.0,
        "quiet_zone": 3.0,
        "background": "white",
        "foreground": "black",
        "write_text": True,
    })
    return buf.getvalue().decode("utf-8")


def embed_barcode_in_svg(
    root: etree._Element,
    slot_id: str,
    ean_code: str,
) -> None:
    """
    Replace the placeholder <rect> (id=slot_id) with a scaled EAN-13 vector barcode.
    The barcode SVG is extracted and inserted as a <g> group scaled to fit the slot bounding box.
    """
    # Find the placeholder element
    placeholder = root.find(f".//*[@id='{slot_id}']")
    if placeholder is None:
        return  # slot not in template, skip gracefully

    # Get slot geometry
    x = float(placeholder.get("x", "0"))
    y = float(placeholder.get("y", "0"))
    w = float(placeholder.get("width", "280"))
    h = float(placeholder.get("height", "60"))

    # Generate barcode SVG
    barcode_svg_str = generate_ean13_svg(ean_code)

    # Parse barcode SVG
    barcode_root = etree.fromstring(barcode_svg_str.encode("utf-8"))

    # Extract viewBox from barcode SVG to compute scale
    vb = barcode_root.get("viewBox", "")
    if vb:
        parts = vb.split()
        bc_w = float(parts[2])
        bc_h = float(parts[3])
    else:
        bc_w = float(barcode_root.get("width", "100").replace("mm", "").replace("px", ""))
        bc_h = float(barcode_root.get("height", "30").replace("mm", "").replace("px", ""))

    # Scale to fit slot (preserve aspect ratio, center)
    scale_x = w / bc_w
    scale_y = h / bc_h
    scale = min(scale_x, scale_y)

    offset_x = x + (w - bc_w * scale) / 2
    offset_y = y + (h - bc_h * scale) / 2

    # Build a <g> wrapper with transform
    g = etree.SubElement(root, f"{{{SVG_NS}}}g" if SVG_NS else "g")
    g.set("id", f"{slot_id}_barcode")
    g.set("transform", f"translate({offset_x:.2f},{offset_y:.2f}) scale({scale:.4f})")

    # Copy all children from barcode SVG into the wrapper group
    for child in barcode_root:
        # Strip namespace from tag for cleaner output
        g.append(child)

    # Remove original placeholder
    parent = placeholder.getparent()
    if parent is not None:
        parent.remove(placeholder)

    # Also remove any sibling text labels for the placeholder
    for sibling in list(root.iter()):
        if sibling.get("id") in (f"{slot_id}_placeholder_label", "ean_placeholder_label"):
            p = sibling.getparent()
            if p is not None:
                p.remove(sibling)


# ─── SVG Normalization ───────────────────────────────────────────────────────

def normalize_svg(svg_bytes: bytes) -> Tuple[str, Dict[str, Any]]:
    """
    1. Parse SVG with lxml.
    2. Assign deterministic IDs to all <text>, <rect>, <g> elements missing one.
    3. Extract canvas dimensions from viewBox / width / height.
    4. Return (normalized_svg_string, {width, height, viewBox, field_ids}).
    """
    root = etree.fromstring(svg_bytes)

    # Strip namespace for easier processing
    counter = {"n": 0}

    def next_id(tag: str) -> str:
        counter["n"] += 1
        return f"vdp_{tag}_{counter['n']:04d}"

    tagged_elements = ["text", "rect", "g", "circle", "ellipse", "path", "image"]
    field_ids: List[str] = []

    for elem in root.iter():
        local_tag = etree.QName(elem.tag).localname if "{" in elem.tag else elem.tag
        if local_tag in tagged_elements:
            if not elem.get("id"):
                elem.set("id", next_id(local_tag))
            field_ids.append(elem.get("id"))

    # Extract canvas dimensions
    viewbox = root.get("viewBox", "")
    width = root.get("width", "400")
    height = root.get("height", "600")

    meta = {
        "viewBox": viewbox,
        "width": str(width).replace("px", "").replace("mm", ""),
        "height": str(height).replace("px", "").replace("mm", ""),
        "field_ids": field_ids,
    }

    svg_str = etree.tostring(root, pretty_print=True, xml_declaration=True, encoding="unicode")
    return svg_str, meta


def inkscape_convert_to_svg(input_path: str) -> bytes:
    """
    Use Inkscape CLI to convert .ai / .pdf / .eps → plain SVG.
    Returns SVG bytes.
    Raises RuntimeError if Inkscape is not installed.
    """
    # Check if Inkscape is available first
    check = subprocess.run(
        ["inkscape", "--version"],
        capture_output=True,
    )
    if check.returncode != 0:
        raise RuntimeError(
            "Inkscape is not installed on this server. "
            "Please upload an SVG file directly. "
            "To convert PDF/AI/EPS files, install Inkscape locally and upload the resulting SVG."
        )

    with tempfile.NamedTemporaryFile(suffix=".svg", delete=False) as tmp:
        out_path = tmp.name

    try:
        result = subprocess.run(
            [
                "inkscape",
                input_path,
                "--export-type=svg",
                "--export-plain-svg",
                f"--export-filename={out_path}",
            ],
            capture_output=True,
            timeout=60,
        )
        if result.returncode != 0:
            stderr = result.stderr.decode("utf-8", errors="replace")
            raise RuntimeError(f"Inkscape conversion failed: {stderr}")
        with open(out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_path):
            os.unlink(out_path)


# ─── Size Chart Injection ────────────────────────────────────────────────────

SIZE_KEYS = ["XS", "S", "M", "L", "XL", "XXL"]


def inject_size_data(
    root: etree._Element,
    size_chart: Dict[str, Any],
    active_size: str,
    primary_measurement: str = "chest_cm",
) -> None:
    """
    Inject size chart data into the SVG:
    1. Fill all size matrix cells (size_{xs|s|m|l|xl|xxl}_{measurement}).
    2. Set active size_code element text.
    3. Set size_cm element to the active size's primary measurement.
    4. Toggle highlight_{SIZE} visibility.
    """
    sizes = size_chart.get("sizes", {})

    # Fill matrix cells for each size × each measurement
    for size_key in SIZE_KEYS:
        size_lower = size_key.lower()
        size_data = sizes.get(size_key, {})
        for meas_key, meas_val in size_data.items():
            # strip trailing _cm for shorter id variant
            short_key = meas_key.replace("_cm", "")
            cell_id = f"size_{size_lower}_{short_key}"
            elem = root.find(f".//*[@id='{cell_id}']")
            if elem is not None:
                elem.text = str(meas_val)

    # Set the active size code display
    active_upper = active_size.upper()
    size_code_elem = root.find(".//*[@id='size_code']")
    if size_code_elem is not None:
        size_code_elem.text = active_upper

    # Set the primary cm measurement for the active size
    active_data = sizes.get(active_upper, {})
    # Find the first measurement key that matches primary_measurement or just the first
    cm_val = active_data.get(primary_measurement) or (list(active_data.values())[0] if active_data else "—")
    size_cm_elem = root.find(".//*[@id='size_cm']")
    if size_cm_elem is not None:
        # Build label: measurement name + value
        meas_label = primary_measurement.replace("_cm", "").upper()
        size_cm_elem.text = f"{cm_val} cm"

    # Toggle highlight visibility
    for size_key in SIZE_KEYS:
        highlight_id = f"highlight_{size_key}"
        elem = root.find(f".//*[@id='{highlight_id}']")
        if elem is not None:
            elem.set("visibility", "visible" if size_key == active_upper else "hidden")


# ─── Text injection ──────────────────────────────────────────────────────────

def inject_text_field(
    root: etree._Element,
    field_id: str,
    value: str,
    bbox: Optional[Dict] = None,
) -> None:
    """
    Set the text content of an element by ID.
    If bbox is provided and text is wide, apply textLength + lengthAdjust.
    """
    elem = root.find(f".//*[@id='{field_id}']")
    if elem is None:
        return

    local_tag = etree.QName(elem.tag).localname if "{" in elem.tag else elem.tag

    if local_tag == "text":
        elem.text = str(value)
        if bbox and len(str(value)) * 7 > float(bbox.get("width", 9999)):
            elem.set("textLength", str(bbox["width"]))
            elem.set("lengthAdjust", "spacingAndGlyphs")
    elif local_tag in ("tspan", "g"):
        # Try to find a child text or tspan
        for child in elem.iter():
            child_tag = etree.QName(child.tag).localname if "{" in child.tag else child.tag
            if child_tag in ("text", "tspan"):
                child.text = str(value)
                break


# ─── SVG → PDF export ───────────────────────────────────────────────────────

def svg_to_pdf_bytes(svg_content: str) -> bytes:
    """
    Convert SVG string to PDF bytes using CairoSVG.
    Falls back to PyMuPDF if CairoSVG fails.
    """
    try:
        import cairosvg
        return cairosvg.svg2pdf(bytestring=svg_content.encode("utf-8"))
    except Exception:
        pass

    try:
        import fitz  # PyMuPDF
        doc = fitz.open()
        # Insert SVG as image in a new page
        svg_bytes = svg_content.encode("utf-8")
        img = fitz.open("svg", svg_bytes)
        rect = img[0].rect
        page = doc.new_page(width=rect.width, height=rect.height)
        page.show_pdf_page(rect, img, 0)
        return doc.write()
    except Exception as e:
        raise RuntimeError(f"PDF export failed with both CairoSVG and PyMuPDF: {e}")


def merge_pdfs(pdf_bytes_list: List[bytes]) -> bytes:
    """Merge multiple PDF byte strings into a single multi-page PDF using PyMuPDF."""
    import fitz
    merged = fitz.open()
    for pdf_bytes in pdf_bytes_list:
        doc = fitz.open("pdf", pdf_bytes)
        merged.insert_pdf(doc)
    return merged.write()
