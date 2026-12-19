"""Recording file storage on the local disk (CMP-07, NFR-SEC-07, NFR-SEC-08).

Files live outside any public directory, each upload in its own folder with a random
name. Chunks are written one by one and joined at the end, so a 500 MB upload is
never held in memory (NFR-PERF-05). The worker reads the same folder (shared volume).
"""

import json
import os
import secrets
import shutil
from collections.abc import AsyncIterator
from pathlib import Path

from app.core.exceptions import AppError

_CHUNK_PREFIX = "chunk_"
_SESSION_FILE = "session.json"


class ChunkTooLargeError(AppError):
    def __init__(self, limit: int) -> None:
        super().__init__(
            status_code=413,
            code="FILE_TOO_LARGE",
            message=f"A part of the upload is larger than {limit} bytes. Try the upload again.",
        )


# Folders are shared with the worker (deletes files, BR-16) and the LiveKit recorder
# (writes live tracks): group-writable, and new files keep the folder's group (the
# setgid bit). docker-compose's storage-init gives the root folder to that group.
# Windows has no such permissions, so this applies on Linux (Docker, CI) only.
SHARED_FOLDER_MODE = 0o2775


def share_folder(path: Path) -> None:
    if os.name == "posix":
        path.chmod(SHARED_FOLDER_MODE)


class RecordingStorage:
    def __init__(self, root: str | Path) -> None:
        self._root = Path(root).resolve()

    def _path(self, relative: str) -> Path:
        """Absolute path for a stored name; refuses anything outside the root."""
        path = (self._root / relative).resolve()
        if path != self._root and self._root not in path.parents:
            raise ValueError("Path outside the recordings folder")
        return path

    def absolute(self, relative: str) -> Path:
        return self._path(relative)

    def new_upload_folder(self, name: str | None = None) -> str:
        """Create a folder with a random, unguessable name and return the name."""
        name = name or secrets.token_hex(16)
        folder = self._path(name)
        folder.mkdir(parents=True, exist_ok=False)
        share_folder(folder)
        return name

    def write_session(self, folder: str, data: dict) -> None:
        """Keep the details of an upload in progress next to its chunks."""
        (self._path(folder) / _SESSION_FILE).write_text(json.dumps(data), encoding="utf-8")

    def read_session(self, folder: str) -> dict | None:
        path = self._path(folder) / _SESSION_FILE
        if not path.is_file():
            return None
        return json.loads(path.read_text(encoding="utf-8"))

    def remove_session(self, folder: str) -> None:
        (self._path(folder) / _SESSION_FILE).unlink(missing_ok=True)

    async def write_chunk(
        self, folder: str, n: int, data: AsyncIterator[bytes], *, max_bytes: int
    ) -> int:
        """Store chunk n. Writing the same chunk again replaces it (safe retry)."""
        target = self._path(folder) / f"{_CHUNK_PREFIX}{n:05d}"
        partial = target.with_suffix(".part")
        written = 0
        try:
            with partial.open("wb") as fh:
                async for piece in data:
                    written += len(piece)
                    if written > max_bytes:
                        raise ChunkTooLargeError(max_bytes)
                    fh.write(piece)
            partial.replace(target)
        finally:
            partial.unlink(missing_ok=True)
        return written

    def received_chunks(self, folder: str) -> set[int]:
        path = self._path(folder)
        if not path.is_dir():
            return set()
        return {
            int(p.name.removeprefix(_CHUNK_PREFIX))
            for p in path.iterdir()
            if p.name.startswith(_CHUNK_PREFIX) and p.suffix != ".part"
        }

    def join_chunks(self, folder: str, total: int, extension: str) -> tuple[str, int]:
        """Join chunks 0..total-1 into one file; return (stored name, size in bytes)."""
        base = self._path(folder)
        name = f"{folder}/audio.{extension}"
        size = 0
        with self._path(name).open("wb") as out:
            for n in range(total):
                chunk = base / f"{_CHUNK_PREFIX}{n:05d}"
                with chunk.open("rb") as fh:
                    shutil.copyfileobj(fh, out, length=1024 * 1024)
                size += chunk.stat().st_size
        for n in range(total):
            (base / f"{_CHUNK_PREFIX}{n:05d}").unlink(missing_ok=True)
        return name, size

    def delete(self, relative: str | None) -> None:
        """Delete a stored file and, for an upload, its whole folder."""
        if not relative:
            return
        folder = self._path(relative.split("/")[0])
        if folder != self._root:
            shutil.rmtree(folder, ignore_errors=True)
