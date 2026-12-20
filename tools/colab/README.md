# tools/colab (temporary)

`omis_ai_server.ipynb` runs the OMIS models in a free GPU notebook, on Kaggle (two T4s:
the language model on one, speech on the other) or Google Colab (one T4), reached
through an ngrok tunnel with a password. Its first cell says where the secrets go.

- the language model for the analysis (B-04): Qwen3 8B on Ollama;
- the speech models (B-03), when the worker has `SPEECH_PROVIDER=remote`:
  faster-whisper large-v3-turbo and pyannote speaker-diarization-3.1.

It is a stopgap until the organization has its own GPU server (docs/ISSUES.md item 28).

Nothing in the worker depends on Colab. It talks to this server through
`worker/adapters/remote.py` (`/api/...` for Ollama, `/speech/transcribe` and
`/speech/diarize` for speech). To stop using it, point `LLM_BASE_URL` at another
server, set `SPEECH_PROVIDER=local` or a new `SPEECH_BASE_URL`, and delete this folder.
