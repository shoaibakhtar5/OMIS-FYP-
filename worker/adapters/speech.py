"""Speech-to-text and diarization adapters (DD-06, CMP-05).

The pipeline only sees the two interfaces below, so a model can be swapped (or faked
in tests) without touching the pipeline. The real models are imported and loaded
only when first used: the tests and the API never need them.

Choice (Step 3, agreed 3 December 2026): faster-whisper for the text and
pyannote.audio for the speaker turns. WhisperX is built on the same two pieces and
adds a word-alignment model, which is too heavy for a CPU-only laptop.

SPEECH_PROVIDER chooses where they run: "local" (the classes below the "real models"
line, on this machine's CPU) or "remote" (RemoteTranscriber and RemoteDiarizer: the
same models on a GPU elsewhere, for now the Colab notebook, docs/ISSUES.md #28).
"""

import math
import wave
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path

from worker.adapters.remote import RemoteService, RemoteServiceError


@dataclass(frozen=True)
class TextSegment:
    """A stretch of speech with its text; times in seconds from the start."""

    start: float
    end: float
    text: str
    confidence: float | None = None


@dataclass(frozen=True)
class Transcript:
    language: str  # the language the text was written in: "en" or "ur"
    segments: list[TextSegment]


@dataclass(frozen=True)
class SpeakerTurn:
    """pyannote's answer: this anonymous speaker talked from start to end (seconds)."""

    start: float
    end: float
    label: str


class Transcriber(ABC):
    @abstractmethod
    def transcribe(self, wav_path: Path, language: str) -> Transcript:
        """language is the meeting's setting: "en", "ur" or "mixed"."""

    @abstractmethod
    def describe(self) -> str:
        """Model name for processing_jobs.model_info."""


class Diarizer(ABC):
    @abstractmethod
    def diarize(self, wav_path: Path) -> list[SpeakerTurn]: ...

    @abstractmethod
    def describe(self) -> str: ...


# ---- real models --------------------------------------------------------------


class FasterWhisperTranscriber(Transcriber):
    def __init__(self, model_name: str, compute_type: str, download_dir: str) -> None:
        self._model_name = model_name
        self._compute_type = compute_type
        self._download_dir = download_dir
        self._model = None

    def describe(self) -> str:
        return f"faster-whisper {self._model_name} ({self._compute_type}, cpu)"

    def _loaded(self):
        if self._model is None:
            from faster_whisper import WhisperModel

            self._model = WhisperModel(
                self._model_name,
                device="cpu",
                compute_type=self._compute_type,
                download_root=self._download_dir,
            )
        return self._model

    def transcribe(self, wav_path: Path, language: str) -> Transcript:
        model = self._loaded()
        options = {"vad_filter": True, "beam_size": 5}  # the VAD skips silence
        if language in ("en", "ur"):
            chosen = language
            segments, _ = model.transcribe(str(wav_path), language=chosen, **options)
        else:
            # Mixed meeting: let Whisper detect, but only choose between English and
            # Urdu. Whisper often hears spoken Urdu as Hindi, so Hindi counts as Urdu.
            segments, info = model.transcribe(str(wav_path), **options)
            probs = dict(info.all_language_probs or [])
            urdu = probs.get("ur", 0.0) + probs.get("hi", 0.0)
            chosen = "ur" if urdu > probs.get("en", 0.0) else "en"
            if info.language != chosen:
                # Nothing was transcribed yet (segments is lazy), so this is cheap.
                segments, _ = model.transcribe(str(wav_path), language=chosen, **options)
        return Transcript(
            language=chosen,
            segments=[
                TextSegment(
                    start=s.start,
                    end=s.end,
                    text=s.text.strip(),
                    # avg_logprob is a log probability; exp gives a 0..1 score.
                    confidence=round(min(1.0, math.exp(s.avg_logprob)), 3),
                )
                for s in segments
                if s.text.strip()
            ],
        )


class PyannoteDiarizer(Diarizer):
    MODEL = "pyannote/speaker-diarization-3.1"

    def __init__(self, hf_token: str) -> None:
        self._hf_token = hf_token
        self._pipeline = None

    def describe(self) -> str:
        return f"{self.MODEL} (cpu)"

    def _loaded(self):
        if self._pipeline is None:
            if not self._hf_token:
                raise RuntimeError("HF_TOKEN is not set: the diarization model cannot load")
            from pyannote.audio import Pipeline

            self._pipeline = Pipeline.from_pretrained(self.MODEL, use_auth_token=self._hf_token)
        return self._pipeline

    def diarize(self, wav_path: Path) -> list[SpeakerTurn]:
        import numpy as np
        import torch

        # The file is already 16 kHz mono 16-bit WAV (see pipeline/audio.py), so it is
        # read here directly instead of relying on torchaudio's file backends.
        with wave.open(str(wav_path), "rb") as fh:
            rate = fh.getframerate()
            pcm = np.frombuffer(fh.readframes(fh.getnframes()), dtype=np.int16)
        waveform = torch.from_numpy(pcm.astype(np.float32) / 32768.0).unsqueeze(0)
        annotation = self._loaded()({"waveform": waveform, "sample_rate": rate})
        return [
            SpeakerTurn(start=turn.start, end=turn.end, label=label)
            for turn, _, label in annotation.itertracks(yield_label=True)
        ]


# ---- the same models on another machine (SPEECH_PROVIDER=remote) ----------------


def _send_wav(service: RemoteService, path: str, wav_path: Path, query: dict | None = None):
    """POST the converted 16 kHz mono WAV and return the JSON answer."""
    return service.post(path, wav_path.read_bytes(), "audio/wav", query)


class RemoteTranscriber(Transcriber):
    """Whisper on a GPU server: POST /speech/transcribe?language=en|ur|mixed with the
    WAV; the answer is {"model", "language", "segments": [{start, end, text,
    confidence}]}, the same fields as Transcript."""

    def __init__(self, service: RemoteService) -> None:
        self._service = service
        self._model = "whisper"

    def describe(self) -> str:
        return f"{self._model} (remote)"

    def transcribe(self, wav_path: Path, language: str) -> Transcript:
        answer = _send_wav(self._service, "/speech/transcribe", wav_path, {"language": language})
        try:
            self._model = str(answer.get("model") or self._model)
            return Transcript(
                language=answer["language"],
                segments=[
                    TextSegment(
                        start=float(s["start"]),
                        end=float(s["end"]),
                        text=str(s["text"]).strip(),
                        confidence=s.get("confidence"),
                    )
                    for s in answer["segments"]
                    if str(s["text"]).strip()
                ],
            )
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise RemoteServiceError(f"Unexpected answer from /speech/transcribe: {exc!r}") from exc


class RemoteDiarizer(Diarizer):
    """pyannote on a GPU server: POST /speech/diarize with the WAV; the answer is
    {"model", "turns": [{start, end, label}]}."""

    def __init__(self, service: RemoteService) -> None:
        self._service = service
        self._model = "pyannote"

    def describe(self) -> str:
        return f"{self._model} (remote)"

    def diarize(self, wav_path: Path) -> list[SpeakerTurn]:
        answer = _send_wav(self._service, "/speech/diarize", wav_path)
        try:
            self._model = str(answer.get("model") or self._model)
            return [
                SpeakerTurn(start=float(t["start"]), end=float(t["end"]), label=str(t["label"]))
                for t in answer["turns"]
            ]
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            raise RemoteServiceError(f"Unexpected answer from /speech/diarize: {exc!r}") from exc
