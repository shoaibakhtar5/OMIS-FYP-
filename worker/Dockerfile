FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app/worker

COPY pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir .

COPY . .

# Run as a non-root user.
RUN useradd --create-home omis
USER omis

# The code is the package "worker", so Celery starts from its parent folder.
WORKDIR /app
CMD ["celery", "-A", "worker.celery_app", "worker", "--queues=processing", "--concurrency=1", "--loglevel=INFO"]
