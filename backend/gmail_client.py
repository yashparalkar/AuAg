"""Reading and sending mail through the Gmail API."""
import base64
import html
import io
import logging
import mimetypes
import re
from email import policy
from email.message import EmailMessage, Message
from email.utils import formataddr, getaddresses

from googleapiclient.discovery import build
from googleapiclient.http import MediaIoBaseUpload

from errors import ApiError

log = logging.getLogger(__name__)

FOLDERS = {"INBOX", "SENT", "SPAM"}

# action -> labels to add, labels to remove
LABEL_ACTIONS = {
    "read": ([], ["UNREAD"]),
    "unread": (["UNREAD"], []),
    "archive": ([], ["INBOX"]),
    "unarchive": (["INBOX"], []),
    "not_spam": (["INBOX"], ["SPAM"]),
    "spam": (["SPAM"], ["INBOX"]),
}

# Above this size Gmail wants the message uploaded rather than inlined in JSON.
INLINE_LIMIT_BYTES = 4 * 1024 * 1024

# The default 78-character limit makes Python mangle long Message-IDs, which breaks threading.
MESSAGE_POLICY = policy.default.clone(max_line_length=998)

ADDRESS = re.compile(r"^[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\".]+$")


def _service(creds):
    return build("gmail", "v1", credentials=creds, cache_discovery=False)


# --- Reading ------------------------------------------------------------------

def list_messages(creds, folder="INBOX", query=None, page_token=None, limit=25):
    messages = _service(creds).users().messages()
    where = {"q": query} if query else {"labelIds": [folder]}
    page = messages.list(userId="me", maxResults=limit, pageToken=page_token, **where).execute()

    ids = [m["id"] for m in page.get("messages", [])]
    found = _fetch_headers(creds, ids)
    missing = [i for i in ids if i not in found]
    if missing:  # Gmail rate-limits parts of a batch; one retry is usually enough.
        found.update(_fetch_headers(creds, missing))

    return {
        "messages": [_summary(found[i]) for i in ids if i in found],
        "nextPageToken": page.get("nextPageToken"),
    }


def _fetch_headers(creds, ids):
    """Fetch many messages in one round trip instead of one request each."""
    if not ids:
        return {}
    service = _service(creds)
    found = {}

    def collect(request_id, response, error):
        if error:
            log.warning("Could not fetch message %s: %s", request_id, error)
        else:
            found[request_id] = response

    batch = service.new_batch_http_request(callback=collect)
    for message_id in ids:
        batch.add(
            service.users().messages().get(
                userId="me",
                id=message_id,
                format="metadata",
                metadataHeaders=["From", "To", "Subject", "Date"],
            ),
            request_id=message_id,
        )
    batch.execute()
    return found


def _headers(message):
    return {h["name"].lower(): h["value"] for h in message.get("payload", {}).get("headers", [])}


def _summary(message):
    headers = _headers(message)
    return {
        "id": message["id"],
        "threadId": message["threadId"],
        "subject": headers.get("subject", ""),
        "from": headers.get("from", ""),
        "to": headers.get("to", ""),
        # When Gmail received it. The Date header is whatever the sender claims.
        "date": int(message.get("internalDate", 0)),
        "snippet": html.unescape(message.get("snippet", "")),
        "isUnread": "UNREAD" in message.get("labelIds", []),
    }


def get_message(creds, message_id):
    service = _service(creds)
    message = service.users().messages().get(userId="me", id=message_id, format="full").execute()
    headers = _headers(message)
    content = _content(message)

    if "UNREAD" in message.get("labelIds", []):
        try:
            apply_action(creds, message_id, "read")
        except Exception:
            log.exception("Could not mark message as read")

    return {
        **_summary(message),
        **content,
        "conversationAttachments": _conversation_attachments(service, message),
        "cc": headers.get("cc", ""),
        "replyTo": headers.get("reply-to", ""),
        "labels": message.get("labelIds", []),
        "isUnread": False,
    }


def _conversation_attachments(service, message):
    """Files from the other emails in this conversation."""
    try:
        thread = service.users().threads().get(
            userId="me", id=message["threadId"], format="full", fields="messages(id,labelIds,payload)"
        ).execute()
    except Exception:
        log.exception("Could not load the rest of the conversation")
        return []
    return [
        attachment
        for other in thread.get("messages", [])
        if other["id"] != message["id"] and not {"TRASH", "DRAFT"} & set(other.get("labelIds", []))
        for attachment in _content(other)["attachments"]
    ]


def _content(message):
    content = {"text": "", "html": "", "attachments": []}
    _walk(message.get("payload", {}), content)
    for attachment in content["attachments"]:
        attachment["messageId"] = message["id"]
    return content


def _filename(part):
    if part.get("filename"):
        return part["filename"]
    header = Message()
    header["Content-Disposition"] = _headers({"payload": part}).get("content-disposition", "")
    return header.get_filename() or f"attachment{mimetypes.guess_extension(part.get('mimeType', '')) or ''}"


def _walk(part, content):
    """Collect the body and attachments from a MIME tree of any depth."""
    body = part.get("body", {})
    mime = part.get("mimeType", "")

    if body.get("attachmentId") and (part.get("filename") or not mime.startswith("text/")):
        content["attachments"].append({
            "id": body["attachmentId"],
            "filename": _filename(part),
            "mimeType": mime,
            "size": int(body.get("size", 0)),
        })
    elif body.get("data") and mime in ("text/plain", "text/html"):
        key = "html" if mime == "text/html" else "text"
        content[key] = content[key] or _decode(body["data"], part)

    for child in part.get("parts", []):
        _walk(child, content)


def _decode(data, part):
    raw = base64.urlsafe_b64decode(data + "==")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        content_type = _headers({"payload": part}).get("content-type", "")
        charset = re.search(r"charset=\"?([\w.:-]+)", content_type, re.I)
        try:
            return raw.decode(charset.group(1) if charset else "latin-1", errors="replace")
        except LookupError:
            return raw.decode("latin-1")


def get_attachment(creds, message_id, attachment_id):
    attachment = _service(creds).users().messages().attachments().get(
        userId="me", messageId=message_id, id=attachment_id
    ).execute()
    return base64.urlsafe_b64decode(attachment["data"] + "==")


def apply_action(creds, message_id, action):
    messages = _service(creds).users().messages()
    if action == "trash":
        messages.trash(userId="me", id=message_id).execute()
    elif action == "untrash":
        messages.untrash(userId="me", id=message_id).execute()
    elif action in LABEL_ACTIONS:
        add, remove = LABEL_ACTIONS[action]
        messages.modify(
            userId="me", id=message_id, body={"addLabelIds": add, "removeLabelIds": remove}
        ).execute()
    else:
        raise ApiError("Unknown action.")


# --- Sending ------------------------------------------------------------------

def parse_recipients(value, field):
    """Turn 'Ana <ana@x.com>, bo@x.com' into a clean header, or say what's wrong."""
    result = []
    for name, address in getaddresses([value or ""]):
        if not name and not address:
            continue
        if not ADDRESS.match(address):
            raise ApiError(f"“{address or name}” in {field} isn't an email address.")
        result.append((name, address))
    return result


def build_message(sender, to, cc, bcc, subject, body, files=()):
    """Build the email. `files` is (filename, mime type, bytes)."""
    message = EmailMessage(policy=MESSAGE_POLICY)
    message["From"] = formataddr(sender)
    message["To"] = ", ".join(map(formataddr, to))
    if cc:
        message["Cc"] = ", ".join(map(formataddr, cc))
    if bcc:
        message["Bcc"] = ", ".join(map(formataddr, bcc))
    message["Subject"] = " ".join(subject.split())

    message.set_content(body)
    message.add_alternative(text_to_html(body), subtype="html")

    for filename, mime_type, data in files:
        mime_type = mime_type or mimetypes.guess_type(filename)[0] or ""
        main, _, sub = mime_type.partition("/")
        if not sub or main in ("multipart", "message"):
            main, sub = "application", "octet-stream"
        message.add_attachment(data, maintype=main, subtype=sub, filename=filename)
    return message


def text_to_html(text):
    """Keep the line breaks the person typed; escape everything else."""
    lines = html.escape(text.replace("\r\n", "\n")).split("\n")
    return f'<div style="font-family:sans-serif;font-size:14px">{"<br>".join(lines)}</div>'


def add_reply_headers(creds, message, reply_to_id):
    """Make the reply thread correctly in every mail client, not just Gmail."""
    original = _service(creds).users().messages().get(
        userId="me", id=reply_to_id, format="metadata", metadataHeaders=["Message-ID", "References"]
    ).execute()
    headers = _headers(original)
    if headers.get("message-id"):
        message["In-Reply-To"] = headers["message-id"]
        message["References"] = " ".join(
            f"{headers.get('references', '')} {headers['message-id']}".split()
        )
    return original.get("threadId")


def _payload(message, thread_id):
    raw = message.as_bytes()
    body = {"threadId": thread_id} if thread_id else {}
    if len(raw) <= INLINE_LIMIT_BYTES:
        return {**body, "raw": base64.urlsafe_b64encode(raw).decode()}, {}
    media = MediaIoBaseUpload(io.BytesIO(raw), mimetype="message/rfc822", resumable=True)
    return body, {"media_body": media}


def send(creds, message, thread_id=None):
    body, extra = _payload(message, thread_id)
    return _service(creds).users().messages().send(userId="me", body=body, **extra).execute()["id"]


def create_draft(creds, message, thread_id=None):
    body, extra = _payload(message, thread_id)
    return _service(creds).users().drafts().create(
        userId="me", body={"message": body}, **extra
    ).execute()["id"]


def send_draft(creds, draft_id):
    return _service(creds).users().drafts().send(userId="me", body={"id": draft_id}).execute()["id"]
