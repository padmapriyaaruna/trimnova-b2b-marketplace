"""Templates router — upload, normalize, update, list."""

import os
import uuid
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..database import get_db
from ..models import Template
from ..svg_utils import normalize_svg, inkscape_convert_to_svg

router = APIRouter()

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)

SUPPORTED_TYPES = {
    "image/svg+xml": "svg",
    "application/pdf": "pdf",
    "application/postscript": "eps",
    "application/illustrator": "ai",
}


class TemplateUpdateBody(BaseModel):
    name: Optional[str] = None
    svg_content: Optional[str] = None
    field_manifest: Optional[dict] = None


@router.post("/upload")
async def upload_template(
    file: UploadFile = File(...),
    name: Optional[str] = Form(None),
    db: Session = Depends(get_db),
):
    """
    Accept SVG / PDF / EPS / AI file.
    Convert non-SVG via Inkscape CLI (if available), then normalize with lxml.
    """
    content = await file.read()
    filename = file.filename or "upload"
    template_name = name or filename.rsplit(".", 1)[0] or "Untitled Template"
    ext = Path(filename).suffix.lower().lstrip(".")

    if ext == "svg":
        svg_bytes = content
    elif ext in ("pdf", "eps", "ai"):
        # Save to temp file for Inkscape
        with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp:
            tmp.write(content)
            tmp_path = tmp.name
        try:
            svg_bytes = inkscape_convert_to_svg(tmp_path)
        except (RuntimeError, FileNotFoundError) as e:
            msg = str(e)
            if "not installed" in msg or isinstance(e, FileNotFoundError):
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Inkscape is not available on this server — SVG conversion of .{ext} files is not supported. "
                        "Please upload your design as an SVG file. "
                        "You can export SVG from Adobe Illustrator (File → Export → SVG) or any vector design tool."
                    ),
                )
            if ext == "ai":
                raise HTTPException(
                    status_code=422,
                    detail=(
                        "Adobe Illustrator file is not PDF-compatible and could not be converted. "
                        "Please save the file as PDF-compatible AI, export as PDF, or export as SVG from Illustrator. "
                        f"Detail: {msg}"
                    ),
                )
            raise HTTPException(status_code=422, detail=msg)
        finally:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
    else:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type: .{ext}. Supported: svg, pdf, eps, ai",
        )

    # Normalize SVG
    try:
        svg_str, meta = normalize_svg(svg_bytes)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"SVG normalization failed: {e}")

    template = Template(
        id=str(uuid.uuid4()),
        name=template_name,
        original_filename=filename,
        svg_content=svg_str,
        field_manifest={},
        canvas_width=meta.get("width", "400"),
        canvas_height=meta.get("height", "600"),
    )
    db.add(template)
    db.commit()
    db.refresh(template)

    return {
        "id": template.id,
        "name": template.name,
        "canvas_width": template.canvas_width,
        "canvas_height": template.canvas_height,
        "field_ids": meta.get("field_ids", []),
        "svg_content": template.svg_content,
    }


@router.get("/")
def list_templates(db: Session = Depends(get_db)):
    templates = db.query(Template).order_by(Template.created_at.desc()).all()
    return [
        {
            "id": t.id,
            "name": t.name,
            "original_filename": t.original_filename,
            "canvas_width": t.canvas_width,
            "canvas_height": t.canvas_height,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in templates
    ]


@router.get("/{template_id}")
def get_template(template_id: str, db: Session = Depends(get_db)):
    t = db.query(Template).filter(Template.id == template_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Template not found")
    return {
        "id": t.id,
        "name": t.name,
        "svg_content": t.svg_content,
        "field_manifest": t.field_manifest,
        "canvas_width": t.canvas_width,
        "canvas_height": t.canvas_height,
    }


@router.put("/{template_id}")
def update_template(
    template_id: str,
    body: TemplateUpdateBody,
    db: Session = Depends(get_db),
):
    t = db.query(Template).filter(Template.id == template_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Template not found")

    if body.name is not None:
        t.name = body.name
    if body.svg_content is not None:
        t.svg_content = body.svg_content
    if body.field_manifest is not None:
        t.field_manifest = body.field_manifest

    db.commit()
    db.refresh(t)
    return {"id": t.id, "name": t.name, "field_manifest": t.field_manifest}


@router.delete("/{template_id}")
def delete_template(template_id: str, db: Session = Depends(get_db)):
    t = db.query(Template).filter(Template.id == template_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Template not found")
    db.delete(t)
    db.commit()
    return {"deleted": template_id}
