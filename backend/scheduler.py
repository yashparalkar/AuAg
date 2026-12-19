"""Background thread that sends scheduled emails when they're due."""
import logging
import threading
import time

from google.oauth2.credentials import Credentials

import crypto
import gmail_client
import google_auth_web
import store

log = logging.getLogger(__name__)

INTERVAL_SECONDS = 60

_thread = None
_lock = threading.Lock()


def ensure_started():
    """Start the worker if it isn't running, including after a gunicorn fork."""
    global _thread
    if is_alive() or not store.is_configured():
        return
    with _lock:
        if not is_alive():
            _thread = threading.Thread(target=_loop, daemon=True, name="scheduled-mail")
            _thread.start()


def is_alive():
    return _thread is not None and _thread.is_alive()


def _loop():
    while True:
        try:
            send_due()
        except Exception:
            log.exception("Scheduled mail check failed; retrying in %ss", INTERVAL_SECONDS)
        time.sleep(INTERVAL_SECONDS)


def send_due():
    store.fail_interrupted()
    for doc_id, data in store.due_scheduled():
        if data.get("google") and crypto.decrypt(data["google"]) is None:
            # Encrypted with another FLASK_SECRET_KEY: most likely a development copy
            # sharing the live database. Leave it for the server it belongs to.
            log.warning("Scheduled email %s belongs to another server; skipping", doc_id)
            continue
        data = store.claim_scheduled(doc_id)
        if data is None:
            continue  # Cancelled, or another worker has it.
        try:
            message_id = gmail_client.send_draft(_credentials(data), data["draft_id"])
        except Exception:
            log.exception("Scheduled email %s failed", doc_id)
            store.finish_scheduled(
                doc_id,
                status="failed",
                error="Gmail didn't accept this email. It may still be in your Gmail drafts.",
            )
        else:
            log.info("Scheduled email %s sent", doc_id)
            store.finish_scheduled(doc_id, status="sent", message_id=message_id)


def _credentials(data):
    if data.get("google"):
        creds = google_auth_web.unpack_credentials(data["google"])
        if creds is None:
            raise RuntimeError("Stored tokens can't be decrypted; was FLASK_SECRET_KEY changed?")
        return creds
    # Scheduled by an earlier version, before tokens were encrypted.
    return Credentials(**data["credentials"])
