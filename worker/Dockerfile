FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# FFmpeg converts every upload to 16 kHz mono WAV (pipeline/audio.py).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app/worker

COPY pyproject.toml ./
# The CPU-only build of PyTorch is much smaller than the default (CUDA) one.
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir torch==2.5.1 torchaudio==2.5.1 \
        --index-url https://download.pytorch.org/whl/cpu && \
    pip install --no-cache-dir ".[speech]"

COPY . .

# Run as a non-root user. /models is the model volume; it must belong to that user.
RUN useradd --create-home omis && mkdir -p /models && chown omis /models
USER omis

# The code is the package "worker", so Celery starts from its parent folder.
WORKDIR /app
CMD ["celery", "-A", "worker.celery_app", "worker", "--queues=processing", "--concurrency=1", "-B", "--schedule=/tmp/celerybeat-schedule", "--loglevel=INFO"]
