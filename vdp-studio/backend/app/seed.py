"""Database seed — loads sample_size_charts.json on first startup."""

import json
import os
from pathlib import Path

from .database import SessionLocal
from .models import SizeChart


SAMPLE_DATA_PATH = Path(__file__).parent.parent.parent.parent / "sample_data" / "sample_size_charts.json"


def seed_database():
    db = SessionLocal()
    try:
        if db.query(SizeChart).count() == 0:
            if SAMPLE_DATA_PATH.exists():
                with open(SAMPLE_DATA_PATH, "r") as f:
                    charts = json.load(f)
                for chart in charts:
                    db.add(SizeChart(
                        id=chart["id"],
                        name=chart["name"],
                        category=chart["category"],
                        sizes=chart["sizes"],
                    ))
                db.commit()
    finally:
        db.close()
