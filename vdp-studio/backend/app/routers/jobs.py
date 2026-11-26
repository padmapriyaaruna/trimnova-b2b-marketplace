"""Batch generation jobs router."""

import io
import os
import uuid
import zipfile
import copy
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel
from lxml import etree

from ..database import get_db
from ..models import GenerationJob, Template, SizeChart
from ..svg_utils import (
    embed_barcode_in_svg,
    inject_size_data,
    inject_text_field,
    svg_to_pdf_bytes,
    merge_pdfs,
    SVG_NS,
)

router = APIRouter()

OUTPUTS_DIR = Path("outputs")
OUTPUTS_DIR.mkdir(exist_ok=True)

SIZE_FIELD_TYPES = {"size_code", "size_cm", "size_highlight"}
BARCODE_FIELD_TYPES = {"EAN-13 Barcode Slot", "barcode"}


def _run_generation(job_id: str, db_url: str):
    """Background worker for batch label generation."""
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from .database import Base

    engine = create_engine(db_url, connect_args={"check_same_thread": False} if db_url.startswith("sqlite") else {})
    Session = sessionmaker(bind=engine)
    db = Session()

    try:
        job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
        if not job:
            return

        job.status = "running"
        db.commit()

        template = db.query(Template).filter(Template.id == job.template_id).first()
        size_chart = db.query(SizeChart).filter(SizeChart.id == job.size_chart_id).first() if job.size_chart_id else None

        # Load data file
        data_path = OUTPUTS_DIR / job_id / "input_data"
        if not data_path.exists():
            job.status = "error"
            job.error_message = "Input data file not found"
            db.commit()
            return

        # Find the data file
        data_files = list(data_path.iterdir())
        if not data_files:
            job.status = "error"
            job.error_message = "No data file found"
            db.commit()
            return

        data_file = data_files[0]
        import pandas as pd
        if data_file.suffix.lower() == ".csv":
            df = pd.read_csv(data_file)
        else:
            df = pd.read_excel(data_file)

        job.total_rows = len(df)
        db.commit()

        output_dir = OUTPUTS_DIR / job_id / "labels"
        output_dir.mkdir(parents=True, exist_ok=True)

        pdf_pages: list[bytes] = []
        column_mapping = job.column_mapping or {}
        field_manifest = template.field_manifest or {}

        for idx, row in df.iterrows():
            row_dict = row.to_dict()

            # Clone SVG tree
            svg_root = etree.fromstring(template.svg_content.encode("utf-8"))

            # Inject text fields
            for field_id, field_info in field_manifest.items():
                field_type = field_info.get("type", "Dynamic Text")
                if field_type in ("Static",):
                    continue  # Static fields already in SVG

                # Find matching column from mapping
                col_name = column_mapping.get(field_id)
                if col_name and col_name in row_dict:
                    value = str(row_dict[col_name]) if row_dict[col_name] is not None else ""
                    bbox = field_info.get("bbox")
                    inject_text_field(svg_root, field_id, value, bbox)

            # Auto-inject by matching field IDs directly to column names
            for col_name, value in row_dict.items():
                if value is None:
                    continue
                elem = svg_root.find(f".//*[@id='{col_name}']")
                if elem is not None:
                    local_tag = etree.QName(elem.tag).localname if "{" in elem.tag else elem.tag
                    if local_tag == "text":
                        elem.text = str(value)

            # Inject size chart data
            size_col = column_mapping.get("size_code") or "size_code"
            garment_col = column_mapping.get("garment_category") or "garment_category"
            active_size = str(row_dict.get(size_col, "M"))
            garment_cat = str(row_dict.get(garment_col, ""))

            chart_to_use = size_chart
            if garment_cat and not chart_to_use:
                chart_to_use = db.query(SizeChart).filter(SizeChart.category == garment_cat).first()
            if chart_to_use:
                # Determine primary measurement key
                size_data = chart_to_use.sizes.get(active_size.upper(), {})
                primary_key = list(size_data.keys())[0] if size_data else "chest_cm"
                inject_size_data(svg_root, chart_to_use.sizes if hasattr(chart_to_use, 'sizes') else chart_to_use,
                                 active_size, primary_key)

            # Actually pass the chart sizes dict
            if chart_to_use:
                chart_dict = {"sizes": chart_to_use.sizes}
                size_data_ctx = chart_dict.get("sizes", {}).get(active_size.upper(), {})
                primary_key = list(size_data_ctx.keys())[0] if size_data_ctx else "chest_cm"
                inject_size_data(svg_root, chart_dict, active_size, primary_key)

            # Inject EAN-13 barcode
            ean_col = column_mapping.get("ean_code") or "ean_code"
            ean_value = str(row_dict.get(ean_col, ""))
            if ean_value and ean_value.strip():
                try:
                    embed_barcode_in_svg(svg_root, "ean_code", ean_value.strip())
                except Exception as e:
                    print(f"[Row {idx}] Barcode error for {ean_value}: {e}")

            # Serialize to SVG
            svg_out = etree.tostring(svg_root, pretty_print=True, xml_declaration=True, encoding="unicode")

            # Save individual SVG
            style_no = str(row_dict.get("style_no", f"label_{idx:04d}"))
            safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in style_no)
            svg_path = output_dir / f"{safe_name}_{active_size}.svg"
            with open(svg_path, "w", encoding="utf-8") as f:
                f.write(svg_out)

            # Export to PDF
            try:
                pdf_bytes = svg_to_pdf_bytes(svg_out)
                pdf_path = output_dir / f"{safe_name}_{active_size}.pdf"
                with open(pdf_path, "wb") as f:
                    f.write(pdf_bytes)
                pdf_pages.append(pdf_bytes)
            except Exception as e:
                print(f"[Row {idx}] PDF export error: {e}")

            job.processed_rows = int(idx) + 1
            db.commit()

        # Create ZIP archive
        zip_path = OUTPUTS_DIR / job_id / f"labels_{job_id[:8]}.zip"
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in output_dir.iterdir():
                zf.write(f, arcname=f.name)
        job.output_zip_path = str(zip_path)

        # Create merged PDF
        if pdf_pages:
            try:
                merged_pdf = merge_pdfs(pdf_pages)
                merged_path = OUTPUTS_DIR / job_id / f"all_labels_{job_id[:8]}.pdf"
                with open(merged_path, "wb") as f:
                    f.write(merged_pdf)
                job.output_pdf_path = str(merged_path)
            except Exception as e:
                print(f"[Merge PDF] Error: {e}")

        job.status = "done"
        db.commit()

    except Exception as e:
        db = Session()
        job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
        if job:
            job.status = "error"
            job.error_message = str(e)
            db.commit()
        raise
    finally:
        db.close()


@router.post("/generate")
async def create_generation_job(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    template_id: str = Form(...),
    size_chart_id: Optional[str] = Form(None),
    column_mapping: Optional[str] = Form("{}"),  # JSON string
    db: Session = Depends(get_db),
):
    """
    Start a batch label generation job.
    Accepts CSV/XLSX + template ID + size chart ID + column mapping JSON.
    """
    import json

    template = db.query(Template).filter(Template.id == template_id).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    try:
        col_mapping = json.loads(column_mapping or "{}")
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="column_mapping must be valid JSON")

    # Save uploaded data file
    job_id = str(uuid.uuid4())
    data_dir = OUTPUTS_DIR / job_id / "input_data"
    data_dir.mkdir(parents=True)

    filename = file.filename or "data.csv"
    data_path = data_dir / filename
    content = await file.read()
    with open(data_path, "wb") as f:
        f.write(content)

    # Count rows for progress tracking
    import pandas as pd
    if filename.endswith(".csv"):
        df = pd.read_csv(io.BytesIO(content))
    else:
        df = pd.read_excel(io.BytesIO(content))
    total_rows = len(df)
    headers = list(df.columns)

    job = GenerationJob(
        id=job_id,
        template_id=template_id,
        size_chart_id=size_chart_id,
        column_mapping=col_mapping,
        status="pending",
        total_rows=total_rows,
    )
    db.add(job)
    db.commit()

    # Run in background
    from ..database import engine as db_engine
    background_tasks.add_task(_run_generation, job_id, str(db_engine.url))

    return {
        "job_id": job_id,
        "status": "pending",
        "total_rows": total_rows,
        "data_headers": headers,
        "message": f"Generation job started for {total_rows} labels.",
    }


@router.get("/preview-headers")
async def preview_csv_headers(file: UploadFile = File(...)):
    """
    Upload a CSV/XLSX and return column headers for the mapping UI.
    """
    import pandas as pd
    content = await file.read()
    filename = file.filename or "data.csv"
    if filename.endswith(".csv"):
        df = pd.read_csv(io.BytesIO(content))
    else:
        df = pd.read_excel(io.BytesIO(content))
    return {"headers": list(df.columns), "row_count": len(df)}


@router.get("/{job_id}")
def get_job_status(job_id: str, db: Session = Depends(get_db)):
    job = db.query(GenerationJob).filter(GenerationJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return {
        "id": job.id,
        "status": job.status,
        "total_rows": job.total_rows,
        "processed_rows": job.processed_rows,
        "output_zip_path": f"/outputs/{job.id}/labels_{job.id[:8]}.zip" if job.output_zip_path else None,
        "output_pdf_path": f"/outputs/{job.id}/all_labels_{job.id[:8]}.pdf" if job.output_pdf_path else None,
        "error_message": job.error_message,
        "created_at": job.created_at.isoformat() if job.created_at else None,
    }


@router.get("/")
def list_jobs(db: Session = Depends(get_db)):
    jobs = db.query(GenerationJob).order_by(GenerationJob.created_at.desc()).limit(50).all()
    return [
        {
            "id": j.id,
            "template_id": j.template_id,
            "status": j.status,
            "total_rows": j.total_rows,
            "processed_rows": j.processed_rows,
            "created_at": j.created_at.isoformat() if j.created_at else None,
        }
        for j in jobs
    ]
