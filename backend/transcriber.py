"""Speech to text with AssemblyAI."""
import logging
import os

import assemblyai as aai

from errors import ApiError

log = logging.getLogger(__name__)


def transcribe(audio_path):
    if not os.getenv("ASSEMBLYAI_API_KEY"):
        raise ApiError("Voice input isn't configured on the server.", 503)
    aai.settings.api_key = os.environ["ASSEMBLYAI_API_KEY"]

    config = aai.TranscriptionConfig(speech_models=["universal"])
    transcript = aai.Transcriber(config=config).transcribe(audio_path)
    if transcript.status == aai.TranscriptStatus.error:
        log.error("Transcription failed: %s", transcript.error)
        raise ApiError("That recording couldn't be transcribed. Please try again.", 502)

    text = (transcript.text or "").strip()
    if not text:
        raise ApiError("No speech was heard in that recording. Please try again.", 422)
    return text
