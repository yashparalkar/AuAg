import os
import tempfile

from flask import Blueprint, g, jsonify, request

import contacts
import email_summarizer
import email_writer
import transcriber
from errors import ApiError
from google_auth_web import google_required

bp = Blueprint("assistant", __name__, url_prefix="/api")

MAX_INSTRUCTION = 4000

# Browsers record in different containers: Chrome and Firefox webm/ogg, Safari mp4.
AUDIO_SUFFIXES = {"audio/webm": ".webm", "audio/mp4": ".mp4", "audio/ogg": ".ogg"}


def _json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Expected a JSON body.")
    return data


@bp.post("/assistant/draft")
@google_required
def draft():
    """Apply one instruction to a draft and work out who it should go to."""
    data = _json()
    instruction = str(data.get("instruction") or "").strip()
    if not instruction:
        raise ApiError("Say or type what you'd like to write.")

    result = email_writer.write_email(
        instruction[:MAX_INSTRUCTION],
        draft=data.get("draft") or {},
        sender_name=g.user["name"],
        reply_to=data.get("replyTo"),
    )
    people = {
        field: [
            contacts.resolve(g.creds, g.user["email"], person)
            for person in result[field]
            if any(person.values())
        ]
        for field in ("to", "cc", "bcc")
    }
    return jsonify(subject=result["subject"], body=result["body"], people=people)


@bp.post("/email/summarize")
@google_required
def summarize():
    text = str(_json().get("text") or "").strip()
    if not text:
        raise ApiError("There's no text in this email to summarize.")
    return jsonify(email_summarizer.summarize(text))


@bp.post("/audio/transcribe")
@google_required
def transcribe():
    audio = request.files.get("audio")
    if not audio:
        raise ApiError("No recording was received.")
    suffix = AUDIO_SUFFIXES.get(audio.mimetype, ".webm")
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        audio.save(tmp)
    try:
        return jsonify(text=transcriber.transcribe(tmp.name))
    finally:
        os.remove(tmp.name)
