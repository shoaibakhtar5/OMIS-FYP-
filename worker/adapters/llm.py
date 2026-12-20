"""Language model adapters (SW-04, NFR-MNT: each model behind its own interface).

The analysis stage only knows LanguageModel: "answer these instructions with JSON
that fits this schema". Where the model runs is decided here and in the settings:

- OllamaModel: an Ollama server reached over HTTP. For now that server runs in a
  Google Colab notebook behind an ngrok tunnel (tools/colab/, docs/ISSUES.md #28);
  pointing LLM_BASE_URL at a local Ollama keeps every transcript on our own server
  (NFR-SEC-12).

To use another provider later, add a class here and one line in
make_language_model(); nothing else in the worker changes.
"""

from abc import ABC, abstractmethod

from worker.adapters.remote import RemoteService, RemoteServiceError


class LanguageModelError(Exception):
    """The service failed or timed out (retried by the caller, FR-MA-12)."""


class LanguageModel(ABC):
    name: str

    @abstractmethod
    def complete_json(self, instructions: str, content: str, schema: dict) -> str:
        """Return the model's answer: text that should be JSON fitting `schema`.
        The caller checks it (FR-MA-06)."""

    def version(self) -> str:
        return "unknown"


class OllamaModel(LanguageModel):
    """An Ollama server (https://github.com/ollama/ollama/blob/main/docs/api.md)."""

    def __init__(
        self,
        base_url: str,
        model: str,
        *,
        auth_user: str = "",
        auth_password: str = "",
        timeout_seconds: float = 600,
        context_tokens: int = 16_384,
    ) -> None:
        self.name = model
        self._service = RemoteService(
            base_url,
            auth_user=auth_user,
            auth_password=auth_password,
            timeout_seconds=timeout_seconds,
        )
        self._context_tokens = context_tokens
        self._version: str | None = None

    def _post(self, path: str, body: dict) -> dict:
        try:
            return self._service.post_json(path, body)
        except RemoteServiceError as exc:
            raise LanguageModelError(f"Ollama: {exc}") from exc

    def complete_json(self, instructions: str, content: str, schema: dict) -> str:
        answer = self._post(
            "/api/chat",
            {
                "model": self.name,
                "messages": [
                    {"role": "system", "content": instructions},
                    {"role": "user", "content": content},
                ],
                "format": schema,  # Ollama keeps the answer to this JSON schema
                "stream": False,
                "think": False,  # Qwen3: answer directly, without a reasoning section
                "options": {"temperature": 0.2, "num_ctx": self._context_tokens},
            },
        )
        return answer.get("message", {}).get("content", "")

    def version(self) -> str:
        """FR-MA-10: parameter size and quantization, e.g. '8.2B Q4_K_M'."""
        if self._version is None:
            try:
                details = self._post("/api/show", {"model": self.name}).get("details", {})
                found = " ".join(
                    v
                    for v in (details.get("parameter_size"), details.get("quantization_level"))
                    if v
                )
                self._version = found or "unknown"
            except LanguageModelError:
                return "unknown"
        return self._version


def make_language_model(settings) -> LanguageModel:
    """The model the settings choose (LLM_PROVIDER)."""
    if settings.llm_provider == "ollama":
        return OllamaModel(
            settings.llm_base_url,
            settings.llm_model,
            auth_user=settings.llm_auth_user,
            auth_password=settings.llm_auth_password,
            timeout_seconds=settings.llm_timeout_seconds,
            context_tokens=settings.llm_context_tokens,
        )
    raise ValueError(f"Unknown LLM_PROVIDER: {settings.llm_provider!r}")
