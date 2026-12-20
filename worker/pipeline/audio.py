"""FFmpeg helpers.

to_wav: every upload format (MP3, WAV, M4A, OGG, WebM) becomes 16 kHz mono 16-bit
WAV, the format both models read (FR-SP-01), so the models never have to decode the
original file themselves.

mix_command: a live meeting's participant tracks become one file for playback.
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


def mix_command(sources: list[tuple[Path, int]], target: Path) -> list[str]:
    """The FFmpeg command that mixes the tracks into one mono Ogg Opus file.

    sources: (file, offset_ms) pairs. Each track is delayed by its offset, the time
    its owner started speaking after the meeting began, so everyone is heard at the
    right moment. normalize=0 keeps each voice at its own volume (by default amix
    makes every track quieter as more are added).
    """
    command = ["ffmpeg", "-nostdin", "-loglevel", "error", "-y"]
    for source, _offset in sources:
        command += ["-i", str(source)]
    delays = ";".join(
        f"[{n}:a]adelay={max(offset, 0)}:all=1[a{n}]" for n, (_s, offset) in enumerate(sources)
    )
    inputs = "".join(f"[a{n}]" for n in range(len(sources)))
    mix = f"{inputs}amix=inputs={len(sources)}:duration=longest:normalize=0[out]"
    return command + [
        "-filter_complex",
        f"{delays};{mix}",
        "-map",
        "[out]",
        "-ac",
        "1",
        "-c:a",
        "libopus",
        "-b:a",
        "32k",
        str(target),
    ]


def mix(sources: list[tuple[Path, int]], target: Path) -> None:
    subprocess.run(mix_command(sources, target), check=True, capture_output=True, timeout=1800)
