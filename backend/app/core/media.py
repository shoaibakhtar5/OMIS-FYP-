"""Reading the length of an audio file (FR-MM-07, FR-MM-08; SDS: "read duration with FFmpeg").

Behind an interface so the tests do not need FFmpeg installed.
"""

import subprocess
from abc import ABC, abstractmethod
from pathlib import Path


class DurationReader(ABC):
    @abstractmethod
    def seconds(self, path: Path) -> float | None:
        """Length of the audio in seconds, or None if the file is not readable audio."""


class FfprobeDurationReader(DurationReader):
    """Uses ffprobe from FFmpeg (installed in the API container image)."""

    def seconds(self, path: Path) -> float | None:
        try:
            result = subprocess.run(
                [
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "a:0",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    str(path),
                ],
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        if result.returncode != 0:
            return None
        try:
            value = float(result.stdout.strip())
        except ValueError:
            return None
        return value if value > 0 else None


def get_duration_reader() -> DurationReader:
    """FastAPI dependency (replaced by a fake in tests)."""
    return FfprobeDurationReader()
