"""Firestore: users, the people they've labelled, and scheduled emails.

Firebase is optional. Without it, reading and sending mail still work; saved
relationships are skipped and scheduling reports that it is unavailable.
"""
import json
import logging
import os
import threading
from datetime import datetime, timedelta, timezone

import firebase_admin
from firebase_admin import credentials, firestore
from google.cloud.firestore_v1.base_query import FieldFilter

from errors import ApiError

log = logging.getLogger(__name__)

CREDENTIALS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firebase_credentials.json")

_db = None
_lock = threading.Lock()


def is_configured():
    return bool(os.getenv("FIREBASE_CREDENTIALS")) or os.path.exists(CREDENTIALS_FILE)


def db():
    """Create the client on first use: gRPC clients don't survive gunicorn's fork."""
    global _db
    with _lock:
        if _db is None:
            if not is_configured():
                raise ApiError("Scheduling isn't set up on this server.", 503)
            raw = os.getenv("FIREBASE_CREDENTIALS")
            if not firebase_admin._apps:
                firebase_admin.initialize_app(
                    credentials.Certificate(json.loads(raw) if raw else CREDENTIALS_FILE)
                )
            _db = firestore.client()
    return _db


def _now():
    return datetime.now(timezone.utc)


# --- Users and relationships --------------------------------------------------

def save_user(user):
    db().collection("users").document(user["email"]).set(
        {**user, "last_seen": firestore.SERVER_TIMESTAMP}, merge=True
    )


def get_relations(user_email):
    """{'manager': ['a@x.com'], ...}. Never fails a request: it's only a hint."""
    if not is_configured():
        return {}
    try:
        doc = db().collection("users").document(user_email).get()
        return (doc.to_dict() or {}).get("relations") or {}
    except Exception:
        log.exception("Could not read saved relationships")
        return {}


def add_relation(user_email, contact_email, relation):
    db().collection("users").document(user_email).set(
        {"relations": {relation.lower(): firestore.ArrayUnion([contact_email])}}, merge=True
    )


# --- Scheduled emails ---------------------------------------------------------
# pending -> sending -> sent | failed, or pending -> cancelled

def _scheduled():
    return db().collection("scheduled_emails")


def create_scheduled(**fields):
    ref = _scheduled().document()
    ref.set({**fields, "status": "pending", "created_at": _now()})
    return ref.id


def list_scheduled(user_email):
    """Emails still to go out, plus any that failed so they aren't lost silently."""
    docs = (
        _scheduled()
        .where(filter=FieldFilter("user_email", "==", user_email))
        .where(filter=FieldFilter("status", "in", ["pending", "sending", "failed"]))
        .stream()
    )
    rows = [{"id": doc.id, **doc.to_dict()} for doc in docs]
    return sorted((r for r in rows if r.get("scheduled_at")), key=lambda r: r["scheduled_at"])


def due_scheduled():
    """(id, data) for each email whose time has come.

    Filters by time here rather than in the query, which would need a composite
    index to be created by hand in the Firebase console.
    """
    docs = _scheduled().where(filter=FieldFilter("status", "==", "pending")).stream()
    now = _now()
    rows = [(doc.id, doc.to_dict()) for doc in docs]
    return [(id, data) for id, data in rows if data.get("scheduled_at") and data["scheduled_at"] <= now]


def _transition(doc_id, source, updates, user_email=None):
    """Move a document out of `source` atomically. Returns its data, or None."""
    ref = _scheduled().document(doc_id)

    @firestore.transactional
    def run(transaction):
        data = ref.get(transaction=transaction).to_dict()
        if not data or data.get("status") not in source:
            return None
        if user_email and data.get("user_email") != user_email:
            return None
        transaction.update(ref, updates)
        return data

    return run(db().transaction())


def claim_scheduled(doc_id):
    """Take an email for sending, so two server workers can't both send it."""
    return _transition(doc_id, {"pending"}, {"status": "sending", "claimed_at": _now()})


def cancel_scheduled(doc_id, user_email):
    """Cancel a pending email, or dismiss a failed one."""
    return _transition(
        doc_id,
        {"pending", "failed"},
        {"status": "cancelled", "cancelled_at": _now(), **_FORGET_TOKENS},
        user_email,
    )


def finish_scheduled(doc_id, **fields):
    _scheduled().document(doc_id).update({**fields, "finished_at": _now(), **_FORGET_TOKENS})


def fail_interrupted():
    """Flag emails left mid-send by a restart. Resending could deliver them twice."""
    cutoff = _now() - timedelta(minutes=10)
    for doc in _scheduled().where(filter=FieldFilter("status", "==", "sending")).stream():
        if (doc.to_dict().get("claimed_at") or cutoff) <= cutoff:
            finish_scheduled(
                doc.id,
                status="failed",
                error="The server restarted while sending this. Check your Sent folder before resending.",
            )


# Tokens are only needed until the email is dealt with. "credentials" is the
# unencrypted field written by earlier versions.
_FORGET_TOKENS = {"google": firestore.DELETE_FIELD, "credentials": firestore.DELETE_FIELD}
