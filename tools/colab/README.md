# tools/colab (temporary)

`omis_llm_server.ipynb` runs the language model for the analysis stage (B-04) in a free
Google Colab notebook: Ollama with Qwen3 8B on a T4 GPU, reached through an ngrok tunnel
with a password. It is a stopgap until the organization has its own GPU server
(docs/ISSUES.md item 28).

Nothing in the worker depends on Colab. The worker talks to any Ollama server through
`worker/adapters/llm.py`; to stop using Colab, point `LLM_BASE_URL` at another Ollama
server (or add another provider class there) and delete this folder.
