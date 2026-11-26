"""Size charts CRUD router."""

import uuid
from typing import Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from ..database import get_db
from ..models import SizeChart

router = APIRouter()


class SizeChartCreate(BaseModel):
    name: str
    category: str
    sizes: Dict[str, Dict[str, Any]]


class SizeChartUpdate(BaseModel):
    name: Optional[str] = None
    sizes: Optional[Dict[str, Dict[str, Any]]] = None


@router.get("/")
def list_size_charts(db: Session = Depends(get_db)):
    charts = db.query(SizeChart).order_by(SizeChart.name).all()
    return [
        {"id": c.id, "name": c.name, "category": c.category, "sizes": c.sizes}
        for c in charts
    ]


@router.get("/{chart_id}")
def get_size_chart(chart_id: str, db: Session = Depends(get_db)):
    c = db.query(SizeChart).filter(SizeChart.id == chart_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Size chart not found")
    return {"id": c.id, "name": c.name, "category": c.category, "sizes": c.sizes}


@router.post("/")
def create_size_chart(body: SizeChartCreate, db: Session = Depends(get_db)):
    existing = db.query(SizeChart).filter(SizeChart.category == body.category).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Size chart for category '{body.category}' already exists (id: {existing.id})"
        )
    chart = SizeChart(
        id=str(uuid.uuid4()),
        name=body.name,
        category=body.category,
        sizes=body.sizes,
    )
    db.add(chart)
    db.commit()
    db.refresh(chart)
    return {"id": chart.id, "name": chart.name, "category": chart.category, "sizes": chart.sizes}


@router.put("/{chart_id}")
def update_size_chart(chart_id: str, body: SizeChartUpdate, db: Session = Depends(get_db)):
    c = db.query(SizeChart).filter(SizeChart.id == chart_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Size chart not found")
    if body.name is not None:
        c.name = body.name
    if body.sizes is not None:
        c.sizes = body.sizes
    db.commit()
    db.refresh(c)
    return {"id": c.id, "name": c.name, "category": c.category, "sizes": c.sizes}


@router.delete("/{chart_id}")
def delete_size_chart(chart_id: str, db: Session = Depends(get_db)):
    c = db.query(SizeChart).filter(SizeChart.id == chart_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Size chart not found")
    db.delete(c)
    db.commit()
    return {"deleted": chart_id}
