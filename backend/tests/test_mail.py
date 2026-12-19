from datetime import datetime, timedelta, timezone

import pytest

import gmail_client
import scheduler
from conftest import ORIGIN
from fake_google import part


def send(client, **fields):
    data = {"to": "ana@example.com", "subject": "Hello", "body": "Hi Ana,\n\nSee you <soon>.", **fields}
    return client.post("/api/email/send", data=data, headers=ORIGIN)


def test_send_includes_cc_and_bcc_and_keeps_line_breaks(client, google):
    assert send(client, cc="Bo <bo@example.com>", bcc="cy@example.com").status_code == 200
    mime = google.sent[0]["mime"]
    assert mime["To"] == "ana@example.com"
    assert mime["Cc"] == "Bo <bo@example.com>"
    assert mime["Bcc"] == "cy@example.com"
    assert mime["From"] == "Maya Rao <me@example.com>"
    assert mime.get_body(["plain"]).get_content().strip() == "Hi Ana,\n\nSee you <soon>."
    assert "Hi Ana,<br><br>See you &lt;soon&gt;." in mime.get_body(["html"]).get_content()


@pytest.mark.parametrize("to, message", [
    ("", "Add at least one recipient."),
    ("John", "“John” in To isn't an email address."),
    ("ana@example.com, Priya", "“Priya” in To isn't an email address."),
])
def test_rejects_recipients_that_are_not_addresses(client, google, to, message):
    response = send(client, to=to)
    assert response.status_code == 400
    assert response.json["error"] == message
    assert google.sent == []


def test_header_injection_is_not_possible(client, google):
    assert send(client, subject="Hi\r\nBcc: thief@example.com").status_code == 200
    assert google.sent[0]["mime"]["Bcc"] is None


def test_reply_threads_even_with_a_long_message_id(client, google):
    long_id = "<" + "A1" * 60 + "@outlook.example.com>"
    google.add("m1", "ana@example.com", "Plans", text="?", References="<first@example.com>")
    google.messages["m1"]["payload"]["headers"] = [
        {"name": "Message-ID", "value": long_id}, {"name": "References", "value": "<first@example.com>"}]
    assert send(client, subject="Re: Plans", messageId="m1").status_code == 200
    sent = google.sent[0]
    assert sent["threadId"] == "t-m1"
    assert f"In-Reply-To: {long_id}".encode() in sent["raw"]
    assert f"References: <first@example.com> {long_id}".encode() in sent["raw"]


@pytest.mark.parametrize("size", [1000, 12 * 1024 * 1024])
def test_attachments_small_and_large(client, google, size):
    import io
    payload = b"\x89" * size
    response = send(client, attachments=[(io.BytesIO(payload), "résumé.pdf", "application/pdf")])
    assert response.status_code == 200
    attachment = next(google.sent[0]["mime"].iter_attachments())
    assert attachment.get_filename() == "résumé.pdf"
    assert attachment.get_content_type() == "application/pdf"
    assert attachment.get_content() == payload


def test_list_uses_one_batch_and_retries_failures(client, google):
    for i in range(20):
        google.add(f"m{i}", "Ana <ana@example.com>", f"Subject {i}", text="It&#39;s here", date=1_700_000_000 + i)
    google.fail_once = {"m3"}
    data = client.get("/api/inbox/messages?maxResults=15").json
    assert [m["subject"] for m in data["messages"]] == [f"Subject {i}" for i in range(19, 4, -1)]
    assert data["messages"][0]["snippet"] == "It's here"
    assert data["nextPageToken"] == "15"
    assert len(google.requests) == 2
    assert len(client.get("/api/inbox/messages?pageToken=15").json["messages"]) == 5


def test_message_body_is_found_at_any_depth(client, google):
    tree = {"mimeType": "multipart/mixed", "body": {}, "parts": [
        {"mimeType": "multipart/related", "body": {}, "parts": [
            {"mimeType": "multipart/alternative", "body": {}, "parts": [
                part("text/plain", "plain"), part("text/html", "<p>rich</p>")]}]},
        {"mimeType": "application/pdf", "filename": "a.pdf", "body": {"attachmentId": "att", "size": 3}},
        part("text/plain", "mailing list footer"),
    ]}
    google.add("m1", "ana@example.com", "Deep", payload=tree, labels=("INBOX", "UNREAD"))
    google.attachments["att"] = b"pdf"
    message = client.get("/api/inbox/message/m1").json["message"]
    assert (message["text"], message["html"]) == ("plain", "<p>rich</p>")
    assert message["attachments"] == [{"id": "att", "filename": "a.pdf", "mimeType": "application/pdf", "size": 3,
                                       "messageId": "m1"}]
    assert "UNREAD" not in google.messages["m1"]["labelIds"]
    download = client.get("/api/email/attachment?messageId=m1&attachmentId=att&filename=a.html")
    assert download.data == b"pdf"
    assert download.headers["Content-Disposition"].startswith("attachment")
    assert download.mimetype == "application/octet-stream"


def file_part(id, filename="", mime="application/pdf", disposition=None):
    headers = [{"name": "Content-Disposition", "value": disposition}] if disposition else []
    return {"mimeType": mime, "filename": filename, "headers": headers, "body": {"attachmentId": id, "size": 1}}


def test_shows_files_from_the_whole_conversation(client, google):
    def mail(id, *parts, **kwargs):
        google.add(id, "ana@example.com", "Plans", thread="t1",
                   payload={"mimeType": "multipart/mixed", "body": {}, "parts": [part("text/plain", "x"), *parts]}, **kwargs)

    mail("m1", file_part("a1", "budget.xlsx"))
    mail("m2", file_part("a2", "photo.jpg", "image/jpeg"))
    mail("m3", file_part("a3", "deleted.pdf"), labels=("TRASH",))
    google.add("other", "bo@example.com", "Else", payload=file_part("a4", "unrelated.pdf"))
    message = client.get("/api/inbox/message/m2").json["message"]
    names = lambda key: [(a["filename"], a["messageId"]) for a in message[key]]
    assert names("attachments") == [("photo.jpg", "m2")]
    assert names("conversationAttachments") == [("budget.xlsx", "m1")]


def test_names_unnamed_files(client, google):
    google.add("m1", "ana@example.com", "Files", payload={"mimeType": "multipart/mixed", "body": {}, "parts": [
        file_part("a1", disposition='attachment; filename="plan v2.pdf"'), file_part("a2", mime="image/png"),
    ]})
    message = client.get("/api/inbox/message/m1").json["message"]
    assert [a["filename"] for a in message["attachments"]] == ["plan v2.pdf", "attachment.png"]


def test_decodes_legacy_charsets():
    legacy = part("text/plain", "café".encode("latin-1"),
                  [{"name": "Content-Type", "value": "text/plain; charset=iso-8859-1"}])
    assert gmail_client._decode(legacy["body"]["data"], legacy) == "café"


def test_trash_archive_and_undo(client, google):
    google.add("m1", "ana@example.com", "Hi")
    labels = lambda: google.messages["m1"]["labelIds"]
    for action, expected in [("archive", []), ("unarchive", ["INBOX"]), ("trash", ["TRASH"]), ("unread", ["TRASH", "UNREAD"])]:
        assert client.post(f"/api/inbox/message/m1/{action}", headers=ORIGIN).status_code == 200
        assert labels() == expected
    assert client.post("/api/inbox/message/m1/explode", headers=ORIGIN).status_code == 400
    assert client.post("/api/inbox/message/nope/trash", headers=ORIGIN).status_code == 404


# --- Scheduling ---

def schedule(client, when=None, **fields):
    when = when or datetime.now(timezone.utc) + timedelta(hours=1)
    return send(client, scheduledTime=when.isoformat(), **fields)


def make_due(firestore):
    for row in firestore.collections["scheduled_emails"].values():
        row["scheduled_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)


def test_scheduled_email_is_sent_once_when_due(client, google, firestore):
    google.add("m1", "ana@example.com", "Plans", text="?")
    assert schedule(client, messageId="m1", cc="bo@example.com").json["scheduled"] is True
    row = next(iter(firestore.collections["scheduled_emails"].values()))
    assert "refresh" not in str(row["google"])

    scheduler.send_due()
    assert google.sent == []
    make_due(firestore)
    scheduler.send_due()
    scheduler.send_due()
    assert len(google.sent) == 1
    assert google.sent[0]["threadId"] == "t-m1"
    assert google.sent[0]["mime"]["Cc"] == "bo@example.com"
    row = next(iter(firestore.collections["scheduled_emails"].values()))
    assert row["status"] == "sent" and "google" not in row
    assert client.get("/api/scheduled/messages").json["messages"] == []


def test_cancelled_email_is_not_sent(client, google, firestore):
    scheduled_id = schedule(client).json["id"]
    assert client.delete(f"/api/scheduled/messages/{scheduled_id}", headers=ORIGIN).status_code == 200
    make_due(firestore)
    scheduler.send_due()
    assert google.sent == []
    assert client.delete(f"/api/scheduled/messages/{scheduled_id}", headers=ORIGIN).status_code == 409


def test_cannot_cancel_someone_elses_email(client, google, firestore):
    scheduled_id = schedule(client).json["id"]
    firestore.collections["scheduled_emails"][scheduled_id]["user_email"] = "other@example.com"
    assert client.delete(f"/api/scheduled/messages/{scheduled_id}", headers=ORIGIN).status_code == 409


def test_failed_email_is_reported_not_hidden(client, google, firestore):
    schedule(client)
    google.drafts.clear()
    make_due(firestore)
    scheduler.send_due()
    row = client.get("/api/scheduled/messages").json["messages"][0]
    assert row["status"] == "failed"
    assert "Gmail didn't accept" in row["error"]


def test_leaves_mail_scheduled_by_another_server_alone(client, google, firestore, monkeypatch):
    schedule(client)
    make_due(firestore)
    monkeypatch.setattr("config.SECRET_KEY", "a-developers-laptop")
    scheduler.send_due()
    assert next(iter(firestore.collections["scheduled_emails"].values()))["status"] == "pending"
    monkeypatch.undo()


def test_email_scheduled_by_the_old_version_still_sends(google, firestore):
    google.drafts["d1"] = {"mime": None, "threadId": None}
    firestore.collection("scheduled_emails").document("old").set({
        "draft_id": "d1", "user_email": "me@example.com", "status": "pending",
        "scheduled_at": datetime.now(timezone.utc) - timedelta(minutes=1),
        "credentials": {"token": "t", "refresh_token": "r", "token_uri": "u", "client_id": "c",
                        "client_secret": "s", "scopes": []},
    })
    scheduler.send_due()
    assert len(google.sent) == 1
    assert "credentials" not in firestore.collections["scheduled_emails"]["old"]


def test_past_times_and_missing_firebase_are_refused(client, google):
    past = schedule(client, when=datetime.now(timezone.utc) - timedelta(minutes=1))
    assert (past.status_code, past.json["error"]) == (400, "Choose a send time in the future.")
    assert schedule(client).status_code == 503
    assert google.drafts == {}
