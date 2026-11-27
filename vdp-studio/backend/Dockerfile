# Dockerfile for VDP Studio Python backend.
# Inkscape is NOT included (too large for cloud build).
# SVG upload works natively; PDF/AI/EPS requires Inkscape locally or via Docker.
FROM python:3.12-slim

# Install only lightweight system dependencies for CairoSVG PDF export
RUN apt-get update && apt-get install -y --no-install-recommends \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf2.0-0 \
    libffi-dev \
    shared-mime-info \
    fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# PORT is injected by Render at runtime (default 8000 for local)
EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
