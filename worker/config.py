"""Worker configuration from environment variables (NFR-MNT-04, NFR-SEC-09)."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# The longest recording the system accepts (SDS Table 47: 10 800 s = 3 hours).
MAX_RECORDING_SECONDS = 10_800


class WorkerSettings(BaseSettings):
    """Typed settings for the AI worker."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    database_url: str = "postgresql+psycopg://omis:omis@localhost:5432/omis"
    redis_url: str = "redis://localhost:6379/0"

    # How long Redis waits for an acknowledgement before giving a task to a worker
    # again. It must be longer than the longest job, or a running job would be
    # handed out a second time. Default 4 hours (NFR-REL-04).
    redis_visibility_timeout_seconds: int = Field(default=14_400, gt=MAX_RECORDING_SECONDS)
    # A job that was started this many times without finishing (the worker stopped
    # each time) is marked Failed instead of being requeued again.
    max_job_attempts: int = Field(default=3, ge=1)
    log_level: str = "INFO"

    # The same recording files as the API (shared volume in Docker, CMP-07).
    recordings_dir: str = "./storage/recordings"

    # Speech models (Step 3). small runs on a laptop CPU; medium or large-v3-turbo are
    # more accurate (especially for Urdu) but slower. int8 halves the memory on CPU.
    whisper_model: str = "small"
    whisper_compute_type: str = "int8"
    whisper_model_dir: str = "./models/whisper"
    # Hugging Face token: only to download the pyannote model once (its licence must
    # be accepted on huggingface.co). Audio is never sent anywhere. Keep it in .env.
    hf_token: str = ""
    # Where the speech models run: "local" (this machine's CPU, the default) or
    # "remote" (a GPU server; for now the Colab notebook, docs/ISSUES.md #28).
    # remote uses SPEECH_BASE_URL, or LLM_BASE_URL when empty, with the LLM password.
    speech_provider: str = "local"
    speech_base_url: str = ""
    speech_timeout_seconds: float = Field(default=3600, gt=0)

    # Language model for the analysis (Step 4b, worker/adapters/llm.py). For now an
    # Ollama server in a Google Colab notebook behind an ngrok tunnel (tools/colab/,
    # docs/ISSUES.md #28). A local Ollama (http://localhost:11434) keeps every
    # transcript on our own server (NFR-SEC-12).
    llm_provider: str = "ollama"
    llm_base_url: str = "http://localhost:11434"
    llm_model: str = "qwen3:8b"
    # The tunnel's password (HTTP basic auth); empty for a local server. Keep in .env.
    llm_auth_user: str = ""
    llm_auth_password: str = ""
    llm_timeout_seconds: float = Field(default=600, gt=0)
    llm_context_tokens: int = Field(default=16_384, ge=2_048)
    # Transcript characters per request; longer meetings are sent in parts (FR-MA-08).
    llm_part_chars: int = Field(default=24_000, ge=1_000)


@lru_cache
def get_worker_settings() -> WorkerSettings:
    """Return cached worker settings."""
    return WorkerSettings()
