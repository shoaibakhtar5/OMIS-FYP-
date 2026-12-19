"""HTTP client for model services that run on another machine.

For now that machine is the Google Colab notebook in tools/colab/, reached through
an ngrok tunnel with a password (docs/ISSUES.md #28). The language model and the
remote speech models both use this client.
"""

import base64
import json
import urllib.error
import urllib.parse
import urllib.request


class RemoteServiceError(Exception):
    """The service could not be reached, timed out or answered with an error."""


class RemoteService:
    def __init__(
        self,
        base_url: str,
        *,
        auth_user: str = "",
        auth_password: str = "",
        timeout_seconds: float = 600,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout_seconds
        self._headers: dict[str, str] = {}
        if auth_user or auth_password:  # the tunnel's password (HTTP basic auth)
            token = base64.b64encode(f"{auth_user}:{auth_password}".encode()).decode()
            self._headers["Authorization"] = f"Basic {token}"

    def post(self, path: str, body: bytes, content_type: str, query: dict | None = None) -> dict:
        """POST the body and return the JSON answer."""
        url = self._base_url + path
        if query:
            url += "?" + urllib.parse.urlencode(query)
        request = urllib.request.Request(
            url,
            data=body,
            headers={**self._headers, "Content-Type": content_type},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self._timeout) as response:
                return json.loads(response.read().decode())
        except urllib.error.HTTPError as exc:
            raise RemoteServiceError(f"The service answered HTTP {exc.code} on {path}") from exc
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            raise RemoteServiceError(f"The service could not be reached on {path}: {exc}") from exc

    def post_json(self, path: str, body: dict) -> dict:
        return self.post(path, json.dumps(body).encode(), "application/json")
