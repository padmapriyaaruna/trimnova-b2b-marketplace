"""
VDP Studio — FastAPI Backend
Main application entry point.
"""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os

from .database import engine, Base
from .routers import templates, size_charts, jobs
from .seed import seed_database

# Create tables
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="VDP Studio API",
    description="Variable Data Printing Studio for Garment Labels & Tags",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Seed on startup
@app.on_event("startup")
async def on_startup():
    seed_database()

# Mount output directory for file downloads
os.makedirs("outputs", exist_ok=True)
os.makedirs("uploads", exist_ok=True)
app.mount("/outputs", StaticFiles(directory="outputs"), name="outputs")
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

app.include_router(templates.router, prefix="/api/templates", tags=["Templates"])
app.include_router(size_charts.router, prefix="/api/size-charts", tags=["Size Charts"])
app.include_router(jobs.router, prefix="/api/jobs", tags=["Jobs"])

@app.get("/health")
def health():
    return {"status": "ok", "service": "vdp-studio"}
