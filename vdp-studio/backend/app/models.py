"""SQLAlchemy ORM models."""

import uuid
from datetime import datetime
from sqlalchemy import Column, String, Text, DateTime, JSON, Integer, ForeignKey
from sqlalchemy.orm import relationship
from .database import Base


def gen_id():
    return str(uuid.uuid4())


class Template(Base):
    __tablename__ = "templates"

    id = Column(String, primary_key=True, default=gen_id)
    name = Column(String(255), nullable=False)
    original_filename = Column(String(255))
    svg_content = Column(Text, nullable=False)        # Normalized SVG
    field_manifest = Column(JSON, default={})          # {id: {type, bbox}}
    canvas_width = Column(String(50), default="400")
    canvas_height = Column(String(50), default="600")
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    jobs = relationship("GenerationJob", back_populates="template")


class SizeChart(Base):
    __tablename__ = "size_charts"

    id = Column(String, primary_key=True, default=gen_id)
    name = Column(String(255), nullable=False)
    category = Column(String(255), nullable=False, unique=True)
    # {size_key: {measurement_key: value}}
    sizes = Column(JSON, nullable=False, default={})
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class GenerationJob(Base):
    __tablename__ = "generation_jobs"

    id = Column(String, primary_key=True, default=gen_id)
    template_id = Column(String, ForeignKey("templates.id"), nullable=False)
    size_chart_id = Column(String, ForeignKey("size_charts.id"))
    column_mapping = Column(JSON, default={})          # {template_field_id: csv_column}
    status = Column(String(50), default="pending")     # pending | running | done | error
    total_rows = Column(Integer, default=0)
    processed_rows = Column(Integer, default=0)
    output_zip_path = Column(String(500))
    output_pdf_path = Column(String(500))
    error_message = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    template = relationship("Template", back_populates="jobs")
