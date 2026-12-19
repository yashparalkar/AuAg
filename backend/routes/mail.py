import io
import json
import logging
from datetime import datetime, timezone

from dateutil import parser
from flask import Blueprint, g, jsonify, request, send_file

import config
import contacts
import gmail_client
import store
from errors import ApiError
from google_auth_web import google_required, pack_credentials

log = logging.getLogger(__name__)
bp = Blueprint("mail", __name__, url_prefix="/api")


# --- Reading ------------------------------------------------------------------

@bp.get("/inbox/messages")
@google_required
def list_messages():
    folder = request.args.get("label", "INBOX").upper()
    if folder not in gmail_client.FOLDERS:
        raise ApiError("Unknown folder.")
    return jsonify(gmail_client.list_messages(
        g.creds,
        folder=folder,
        query=request.args.get("q", "").strip() or None,
        page_token=request.args.get("pageToken"),
        limit=min(request.args.get("maxResults", 25, type=int), 50),
    ))


@bp.get("/inbox/message/<message_id>")
@google_required
def get_message(message_id):
    return jsonify(message=gmail_client.get_message(g.creds, message_id))


@bp.post("/inbox/message/<message_id>/<action>")
@google_required
def message_action(message_id, action):
    gmail_client.apply_action(g.creds, message_id, action)
    return jsonify(success=True)


@bp.get("/email/attachment")
@google_required
def download_attachment():
    message_id = request.args.get("messageId")
    attachment_id = request.args.get("attachmentId")
    if not message_id or not attachment_id:
        raise ApiError("Missing attachment details.")
    data = gmail_client.get_attachment(g.creds, message_id, attachment_id)
    # Always a download: an HTML attachment must never render on our own origin.
    return send_file(
        io.BytesIO(data),
        mimetype="application/octet-stream",
        as_attachment=True,
        download_name=request.args.get("filename") or "attachment",
    )


@bp.get("/contacts/search")
@google_required
def search_contacts():
    query = request.args.get("q", "").strip()
    if len(query) < 2:
        return jsonify(contacts=[])
    return jsonify(contacts=contacts.search(g.creds, g.user["email"], query))


# --- Sending ------------------------------------------------------------------

def _send_time(value):
    if not value:
        return None
    try:
        when = parser.isoparse(value)
    except ValueError:
        raise ApiError("That send time isn't valid.")
    when = when.replace(tzinfo=when.tzinfo or timezone.utc).astimezone(timezone.utc)
    if when <= datetime.now(timezone.utc):
        raise ApiError("Choose a send time in the future.")
    return when


def _uploaded_files():
    files = [(f.filename, f.mimetype, f.read()) for f in request.files.getlist("attachments") if f.filename]
    if sum(len(data) for _, _, data in files) > config.MAX_ATTACHMENT_BYTES:
        raise ApiError("Attachments can't be larger than 25 MB in total.", 413)
    return files


def _remember_relations(recipients):
    """Save labels such as 'manager' for people this email really went to."""
    try:
        relations = json.loads(request.form.get("relations") or "{}")
        sent_to = {address.lower() for _, address in recipients}
        for email, relation in relations.items():
            if email.lower() in sent_to and relation:
                store.add_relation(g.user["email"], email, relation)
    except Exception:
        log.exception("Could not save relationships")  # The email itself has gone out.


@bp.post("/email/send")
@google_required
def send_email():
    form = request.form
    to = gmail_client.parse_recipients(form.get("to"), "To")
    cc = gmail_client.parse_recipients(form.get("cc"), "Cc")
    bcc = gmail_client.parse_recipients(form.get("bcc"), "Bcc")
    if not to:
        raise ApiError("Add at least one recipient.")
    send_at = _send_time(form.get("scheduledTime"))
    if send_at:
        store.db()  # Fail now if scheduling is unavailable, before creating a draft.

    message = gmail_client.build_message(
        sender=(g.user["name"], g.user["email"]),
        to=to, cc=cc, bcc=bcc,
        subject=form.get("subject", ""),
        body=form.get("body", ""),
        files=_uploaded_files(),
    )
    thread_id = None
    if form.get("messageId"):
        thread_id = gmail_client.add_reply_headers(g.creds, message, form["messageId"])

    if send_at:
        draft_id = gmail_client.create_draft(g.creds, message, thread_id)
        try:
            scheduled_id = store.create_scheduled(
                draft_id=draft_id,
                user_email=g.user["email"],
                recipient=str(message["To"]),
                subject=form.get("subject", ""),
                scheduled_at=send_at,
                google=pack_credentials(g.creds),
            )
        except Exception:
            log.exception("Could not schedule email")
            raise ApiError("This couldn't be scheduled. It's saved in your Gmail drafts.", 502)
        result = {"scheduled": True, "id": scheduled_id}
    else:
        result = {"scheduled": False, "id": gmail_client.send(g.creds, message, thread_id)}

    if store.is_configured():
        _remember_relations(to + cc + bcc)
    return jsonify(success=True, **result)


@bp.get("/scheduled/messages")
@google_required
def list_scheduled():
    if not store.is_configured():
        return jsonify(messages=[], nextPageToken=None)
    return jsonify(nextPageToken=None, messages=[
        {
            "id": row["id"],
            "subject": row.get("subject", ""),
            "to": row.get("recipient", ""),
            "date": int(row["scheduled_at"].timestamp() * 1000),
            "status": row["status"],
            "error": row.get("error") if row["status"] == "failed" else None,
        }
        for row in store.list_scheduled(g.user["email"])
    ])


@bp.delete("/scheduled/messages/<scheduled_id>")
@google_required
def cancel_scheduled(scheduled_id):
    if store.cancel_scheduled(scheduled_id, g.user["email"]) is None:
        raise ApiError("This email has already been sent or cancelled.", 409)
    return jsonify(success=True)
