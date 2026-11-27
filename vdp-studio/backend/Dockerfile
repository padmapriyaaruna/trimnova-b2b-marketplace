# Dockerfile for VDP Studio Python backend.
# Includes Inkscape CLI, system fonts, and all Python dependencies.
FROM python:3.12-slim

# Install system dependencies: Inkscape, Cairo, fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    inkscape \
    libcairo2 \
    libcairo2-dev \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf2.0-0 \
    libffi-dev \
    shared-mime-info \
    fonts-dejavu-core \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# PORT is injected by Render at runtime (default 8000 for local)
EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
