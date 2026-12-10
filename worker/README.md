# OMIS AI worker (CMP-05)

Runs processing jobs taken from the job queue, in a separate process from the API (DD-02).
Two kinds of job:

- `TRANSCRIBE_DIARIZE` (B-03): speech to text with faster-whisper, speakers with pyannote,
  on this machine's CPU or, with `SPEECH_PROVIDER=remote`, on the GPU server in
  `tools/colab/` (docs/ISSUES.md item 28).
- `ANALYZE` (B-04): summary, decisions, risks and suggested tasks from the transcript, by
  a language model behind `adapters/llm.py` (settings `LLM_*` in `.env.example`). For now
  the model is Qwen3 8B on Ollama in Google Colab (`tools/colab/`).

## Where it runs

**Docker or WSL only.** Celery does not support native Windows. On Windows, use
`docker compose up worker` (Docker Desktop runs it under WSL 2).

## Folders (SDS Table 43)

| Folder | Content |
|---|---|
| `pipeline/` | Stages: convert, transcribe, diarize, merge, analyze, suggest tasks |
| `adapters/` | Interfaces and implementations for WhisperX, pyannote.audio and the language model (DD-06) |
| `prompts/` | Instructions and the JSON schema for the language model |

## Queue (TBC-06, provisional: Celery with Redis)

- The API sends the task `omis.run_processing_job` with one argument, the `processing_jobs.id`,
  to the queue `processing`. The worker reads everything else from the database.
- One job at a time, in the order queued (FR-SP-12): concurrency 1, prefetch 1.
- A job is not lost if the worker stops (NFR-REL-04):
  - A task is acknowledged only after it finishes (`acks_late`); if the process running it
    dies, it goes back to the queue.
  - When the worker starts, any job still `RUNNING` in `processing_jobs` is set back to
    `QUEUED` and sent again. This is correct only with **one** worker (docs/ISSUES.md item 21).
  - A job starts only while it is `QUEUED`, so a second message for the same job is skipped.
  - A job started `MAX_JOB_ATTEMPTS` times (default 3) without finishing is marked `FAILED`
    instead of being requeued again. The organizer can still retry it (EP-21), which creates
    a new job row (one row per attempt, SDS Table 47).
- Every job change also updates its recording (`status`, `failed_stage`, `error_message`),
  which the frontend reads through EP-20.
- Redis visibility timeout: `REDIS_VISIBILITY_TIMEOUT_SECONDS`, default 14 400 s (4 hours),
  must be above 10 800 s (the 3-hour recording limit).

## Tests

Run from the repository root (the code is the package `worker`):

```
cd worker && python -m venv .venv && .venv/Scripts/pip install -e ".[dev]" && cd ..
worker/.venv/Scripts/ruff check worker
worker/.venv/Scripts/python -m pytest worker
```

The job tests need `TEST_DATABASE_URL` (a database whose name ends with `_test`). They use a
temporary table inside a rolled-back transaction, so no real table is touched.
