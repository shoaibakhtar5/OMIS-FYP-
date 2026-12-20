FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

# ffmpeg: ffprobe reads the length of an uploaded recording (FR-MM-07, FR-MM-08)
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir .

COPY . .

# Run as a non-root user (NFR-SEC, docs/ISSUES.md #32). User 1000 is the same as the
# worker's, and storage-init gives the recordings to it.
RUN useradd --uid 1000 --create-home omis
USER omis

EXPOSE 8000

CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
