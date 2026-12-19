"""An in-memory Gmail and People API, served to the real Google client library.

Requests are built and validated by googleapiclient exactly as in production;
only the network is replaced.
"""
import base64
import email
import email.policy
import json
import re
import time
from urllib.parse import parse_qs, urlparse

import httplib2
from googleapiclient.discovery import build as real_build


def b64(data):
    return base64.urlsafe_b64encode(data if isinstance(data, bytes) else data.encode()).decode().rstrip("=")


def part(mime, data, headers=()):
    return {"mimeType": mime, "headers": list(headers), "body": {"data": b64(data), "size": len(data)}}


class FakeGoogle:
    def __init__(self):
        self.messages = {}      # id -> Gmail message resource
        self.attachments = {}   # id -> bytes
        self.drafts = {}        # id -> {"mime": EmailMessage, "threadId": ...}
        self.sent = []          # [{"mime": EmailMessage, "threadId": ...}]
        self.connections = []
        self.other_contacts = []
        self.requests = []      # (method, path), batches counted once
        self.fail_once = set()  # message ids that fail the first time in a batch

    def build(self, name, version, credentials=None, cache_discovery=None):
        return real_build(name, version, http=self, static_discovery=True)

    def add(self, id, sender, subject, payload=None, text="", to="me@example.com", labels=("INBOX",),
            date=None, thread=None, **headers):
        payload = payload or part("text/plain", text)
        named = {"From": sender, "To": to, "Subject": subject,
                 "Message-ID": f"<{id}@mail.example.com>", **{k.replace("_", "-"): v for k, v in headers.items()}}
        payload["headers"] = [*payload.get("headers", []), *({"name": k, "value": v} for k, v in named.items())]
        self.messages[id] = {
            "id": id, "threadId": thread or f"t-{id}", "labelIds": list(labels), "payload": payload,
            "snippet": " ".join(text.split())[:140], "internalDate": str(int((date or time.time()) * 1000)),
        }

    # --- httplib2 interface ---

    def request(self, uri, method="GET", body=None, headers=None, **_):
        url = urlparse(uri)
        self.requests.append((method, url.path))
        if url.path.startswith("/batch"):
            return self._batch(body, headers)
        status, data, extra = self._route(method, url, body, headers or {})
        return httplib2.Response({"status": str(status), "content-type": "application/json", **extra}), json.dumps(data).encode()

    def _batch(self, body, headers):
        source = email.message_from_string(f"Content-Type: {headers['content-type']}\n\n{body}")
        out = []
        for sub in source.get_payload():
            method, uri, _ = sub.get_payload().split("\n", 1)[0].split(" ")
            message_id = uri.split("/")[-1].split("?")[0]
            if message_id in self.fail_once:
                self.fail_once.discard(message_id)
                status, data = 429, {"error": {"code": 429, "message": "rate limited"}}
            else:
                status, data, _ = self._route(method, urlparse(uri), None, {})
            content_id = sub["Content-ID"].replace("<", "<response-", 1)
            out.append(f"--B\r\nContent-Type: application/http\r\nContent-ID: {content_id}\r\n\r\n"
                       f"HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\n\r\n{json.dumps(data)}\r\n")
        return (httplib2.Response({"status": "200", "content-type": "multipart/mixed; boundary=B"}),
                ("".join(out) + "--B--").encode())

    def _route(self, method, url, body, headers):
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        path = url.path

        if "people" in url.netloc or "/people/me/connections" in path or "otherContacts" in path:
            key = "otherContacts" if "otherContacts" in path else "connections"
            people = self.other_contacts if key == "otherContacts" else self.connections
            return 200, {key: [{"names": [{"displayName": n}], "emailAddresses": [{"value": e}]} for n, e in people]}, {}

        # Resumable upload: first the metadata, then the bytes.
        if path.startswith("/resumable/"):
            kind, thread = path.split("/")[2:4]
            return 200, self._store(kind, body, thread if thread != "-" else None), {}
        if path.startswith("/upload/") or "/upload/" in path:
            meta = json.loads(body or "{}")
            kind = "drafts" if "drafts" in path else "send"
            thread = (meta.get("message") or meta).get("threadId") or "-"
            return 200, {}, {"location": f"https://gmail.googleapis.com/resumable/{kind}/{thread}"}

        if body and len(body) > 8 * 1024 * 1024:  # Gmail's limit on JSON requests
            return 413, {"error": {"code": 413, "message": "Request entity too large"}}, {}

        resource = path.split("/users/me/")[1]
        data = json.loads(body) if body else {}
        if resource == "messages":
            rows = sorted(self.messages.values(), key=lambda m: -int(m["internalDate"]))
            if "q" in query:
                rows = [m for m in rows if query["q"].lower() in json.dumps(m).lower()]
            else:
                rows = [m for m in rows if query["labelIds"] in m["labelIds"]]
            start, size = int(query.get("pageToken", 0)), int(query["maxResults"])
            result = {"messages": [{"id": m["id"], "threadId": m["threadId"]} for m in rows[start:start + size]]}
            if start + size < len(rows):
                result["nextPageToken"] = str(start + size)
            return 200, result, {}
        if resource == "messages/send":
            return 200, self._store("send", base64.urlsafe_b64decode(data["raw"]), data.get("threadId")), {}
        if resource == "drafts":
            return 200, self._store("drafts", base64.urlsafe_b64decode(data["message"]["raw"]),
                                    data["message"].get("threadId")), {}
        if resource == "drafts/send":
            if data["id"] not in self.drafts:
                return 404, {"error": {"code": 404, "message": "Not found"}}, {}
            self.sent.append(self.drafts.pop(data["id"]))
            return 200, {"id": f"sent-{len(self.sent)}"}, {}

        if resource.startswith("threads/"):
            rows = [m for m in self.messages.values() if m["threadId"] == resource.split("/")[1]]
            return 200, {"messages": sorted(rows, key=lambda m: int(m["internalDate"]))}, {}

        match = re.fullmatch(r"messages/([^/]+)(?:/(\w+)(?:/(.+))?)?", resource)
        message = self.messages.get(match.group(1))
        if not message:
            return 404, {"error": {"code": 404, "message": "Not found"}}, {}
        action = match.group(2)
        if action == "attachments":
            return 200, {"data": b64(self.attachments[match.group(3)])}, {}
        labels = set(message["labelIds"])
        if action == "modify":
            labels = (labels | set(data.get("addLabelIds", []))) - set(data.get("removeLabelIds", []))
        elif action == "trash":
            labels = (labels | {"TRASH"}) - {"INBOX"}
        elif action == "untrash":
            labels -= {"TRASH"}
        message["labelIds"] = sorted(labels)
        return 200, message, {}

    def _store(self, kind, raw, thread):
        raw = raw if isinstance(raw, bytes) else raw.read() if hasattr(raw, "read") else str(raw).encode()
        item = {"mime": email.message_from_bytes(raw, policy=email.policy.default), "threadId": thread, "raw": raw}
        if kind == "drafts":
            draft_id = f"draft-{len(self.drafts) + 1}"
            self.drafts[draft_id] = item
            return {"id": draft_id}
        self.sent.append(item)
        return {"id": f"sent-{len(self.sent)}"}
