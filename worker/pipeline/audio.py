"""Convert a recording to the format both models read (FR-SP-01).

Every upload format (MP3, WAV, M4A, OGG, WebM) becomes 16 kHz mono 16-bit WAV with
FFmpeg, so the models never have to decode the original file themselves.
"""

import subprocess
from pathlib import Path


def to_wav(source: Path, target: Path) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(source),
            "-vn",  # audio only
            "-ac",
            "1",
            "-ar",
            "16000",
            "-sample_fmt",
            "s16",
            str(target),
        ],
        check=True,
        capture_output=True,
        timeout=1800,
    )
