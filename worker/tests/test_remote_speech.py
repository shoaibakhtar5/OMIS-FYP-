"""Speech models on a GPU server (SPEECH_PROVIDER=remote, docs/ISSUES.md #28).

No server is needed: urllib's urlopen is replaced by a fake that records the request
and gives a prepared answer.
"""

import base64
import io
import json
import urllib.error
import urllib.parse
from types import SimpleNamespace

import pytest
from sqlalchemy import text

from worker.adapters import remote
from worker.adapters.remote import RemoteService, RemoteServiceError
from worker.adapters.speech import RemoteDiarizer, RemoteTranscriber, SpeakerTurn
from worker.pipeline import speech
from worker.pipeline.speech import SPEECH_SERVICE_DOWN, SpeechModels
from worker.pipeline.tasks import make_speech_models
from worker.tests.test_speech import SEGMENTS, FakeTranscriber, _recording, _run, _upload_job


class _Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


@pytest.fixture
def server(monkeypatch):
    """Requests sent, and the answers to give (a dict, or an exception to raise)."""
    state = SimpleNamespace(requests=[], answers=[])

    def fake_urlopen(request, timeout):
        state.requests.append(request)
        answer = state.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return _Answer(json.dumps(answer).encode())

    monkeypatch.setattr(remote.urllib.request, "urlopen", fake_urlopen)
    return state


SERVICE = RemoteService("https://colab.example.org/", auth_user="omis", auth_password="secret1")


def test_the_transcriber_sends_the_wav_with_the_language_and_the_password(server, tmp_path):
    wav = tmp_path / "audio.wav"
    wav.write_bytes(b"RIFF-fake-wav")
    server.answers.append(
        {
            "model": "faster-whisper large-v3-turbo (float16, cuda)",
            "language": "ur",
            "segments": [
                {"start": 0, "end": 2.5, "text": " Assalam o alaikum ", "confidence": 0.9},
                {"start": 2.5, "end": 3.0, "text": "  ", "confidence": 0.1},  # no words
            ],
        }
    )
    transcriber = RemoteTranscriber(SERVICE)
    transcript = transcriber.transcribe(wav, "mixed")

    request = server.requests[0]
    url = urllib.parse.urlsplit(request.full_url)
    assert (url.netloc, url.path, url.query) == (
        "colab.example.org",
        "/speech/transcribe",
        "language=mixed",
    )
    assert request.data == b"RIFF-fake-wav"
    assert request.get_header("Content-type") == "audio/wav"
    expected = "Basic " + base64.b64encode(b"omis:secret1").decode()
    assert request.get_header("Authorization") == expected
    assert transcript.language == "ur"
    assert [(s.start, s.end, s.text, s.confidence) for s in transcript.segments] == [
        (0.0, 2.5, "Assalam o alaikum", 0.9)
    ]
    assert transcriber.describe() == "faster-whisper large-v3-turbo (float16, cuda) (remote)"


def test_the_diarizer_reads_the_speaker_turns(server, tmp_path):
    wav = tmp_path / "audio.wav"
    wav.write_bytes(b"wav")
    server.answers.append(
        {
            "model": "pyannote/speaker-diarization-3.1 (cuda)",
            "turns": [
                {"start": 0.0, "end": 2.6, "label": "SPEAKER_00"},
                {"start": 2.6, "end": 6.0, "label": "SPEAKER_01"},
            ],
        }
    )
    turns = RemoteDiarizer(SERVICE).diarize(wav)
    assert urllib.parse.urlsplit(server.requests[0].full_url).path == "/speech/diarize"
    assert turns == [SpeakerTurn(0.0, 2.6, "SPEAKER_00"), SpeakerTurn(2.6, 6.0, "SPEAKER_01")]


def test_a_wrong_password_or_a_strange_answer_is_a_service_error(server, tmp_path):
    wav = tmp_path / "audio.wav"
    wav.write_bytes(b"wav")
    server.answers.append(urllib.error.HTTPError("u", 401, "Unauthorized", {}, None))
    with pytest.raises(RemoteServiceError, match="HTTP 401"):
        RemoteDiarizer(SERVICE).diarize(wav)

    server.answers.append({"segments": "not a list"})
    with pytest.raises(RemoteServiceError, match="Unexpected answer"):
        RemoteTranscriber(SERVICE).transcribe(wav, "en")


class _DownDiarizer(RemoteDiarizer):
    def diarize(self, wav_path):
        raise RemoteServiceError("The service could not be reached on /speech/diarize")


def test_a_speech_server_that_is_down_fails_the_job_with_a_clear_message(conn, monkeypatch):
    monkeypatch.setattr(speech, "to_wav", lambda src, dst: None)  # no FFmpeg in tests
    _, job_id = _upload_job(conn)
    models = SpeechModels(FakeTranscriber(SEGMENTS), _DownDiarizer(SERVICE))
    assert _run(conn, job_id, models) == "failed"
    assert tuple(_recording(conn)) == ("FAILED", "transcribe", SPEECH_SERVICE_DOWN)
    assert (
        "could not be reached" in conn.execute(text("SELECT error FROM processing_jobs")).scalar()
    )
    assert conn.execute(text("SELECT count(*) FROM transcript_segments")).scalar() == 0


def _settings(**changes):
    values = {
        "speech_provider": "local",
        "speech_base_url": "",
        "speech_timeout_seconds": 3600,
        "llm_base_url": "https://colab.example.org",
        "llm_auth_user": "omis",
        "llm_auth_password": "secret1",
        "whisper_model": "small",
        "whisper_compute_type": "int8",
        "whisper_model_dir": "/models",
        "hf_token": "",
    }
    return SimpleNamespace(**{**values, **changes})


def test_the_setting_chooses_local_or_remote_models():
    local = make_speech_models(_settings())
    assert local.transcriber.describe().startswith("faster-whisper small")

    remote_models = make_speech_models(_settings(speech_provider="remote"))
    assert isinstance(remote_models.transcriber, RemoteTranscriber)
    assert isinstance(remote_models.diarizer, RemoteDiarizer)

    with pytest.raises(ValueError, match="SPEECH_PROVIDER"):
        make_speech_models(_settings(speech_provider="cloud"))
