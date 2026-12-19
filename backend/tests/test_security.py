import json
from unittest import mock
from urllib.parse import parse_qs, urlparse

import pytest
import requests
from google.auth.exceptions import RefreshError

import google_auth_web
from conftest import ORIGIN

PROTECTED = [
    ("get", "/api/inbox/messages"), ("get", "/api/inbox/message/x"), ("post", "/api/inbox/message/x/trash"),
    ("get", "/api/email/attachment"), ("get", "/api/contacts/search?q=an"), ("post", "/api/email/send"),
    ("get", "/api/scheduled/messages"), ("delete", "/api/scheduled/messages/x"),
    ("post", "/api/assistant/draft"), ("post", "/api/email/summarize"), ("post", "/api/audio/transcribe"),
]


@pytest.mark.parametrize("method, path", PROTECTED)
def test_everything_needs_sign_in(anonymous, method, path):
    response = getattr(anonymous, method)(path, headers=ORIGIN)
    assert response.status_code == 401
    assert response.json["code"] == "auth_required"


def test_other_websites_cannot_send_mail(client, google):
    data = {"to": "a@example.com", "subject": "S", "body": "B"}
    for origin in ("https://evil.example", "null"):
        assert client.post("/api/email/send", data=data, headers={"Origin": origin}).status_code == 403
    assert google.sent == []


def test_cookie_does_not_reveal_tokens(client):
    with client.session_transaction() as session:
        contents = str(dict(session))
    assert "refresh" not in contents.replace("refresh_token", "")
    assert "GOCSPX" not in contents


@pytest.fixture
def token_requests(monkeypatch):
    """Google's token and profile endpoints. Returns the token requests made."""
    made = []

    def request(self, method, url, data=None, **kwargs):
        made.append(data)
        response = requests.Response()
        response.status_code = 200
        response.request = requests.Request(method, url).prepare()
        response._content = json.dumps({"access_token": "at", "refresh_token": "rt", "expires_in": 3600,
                                        "token_type": "Bearer", "scope": "openid"}).encode()
        return response

    profile = mock.MagicMock()
    profile.userinfo().get().execute.return_value = {"email": "me@example.com", "name": "Maya Rao"}
    monkeypatch.setattr(requests.Session, "request", request)
    monkeypatch.setattr(google_auth_web, "build", lambda *a, **k: profile)
    return made


def start_sign_in(client):
    location = client.get("/api/auth/google/login", base_url="https://api.test").headers["Location"]
    return {k: v[0] for k, v in parse_qs(urlparse(location).query).items()}


def test_sign_in(anonymous, token_requests):
    sent = start_sign_in(anonymous)
    assert sent["redirect_uri"] == "https://api.test/auth/google/callback"
    back = anonymous.get(f"/auth/google/callback?code=x&state={sent['state']}", base_url="https://api.test")
    assert back.headers["Location"] == "https://echo.test"
    assert len(token_requests) == 1 and "code_verifier" in token_requests[0]
    status = anonymous.get("/api/auth/status", base_url="https://api.test").json
    assert (status["authenticated"], status["email"], status["canSchedule"]) == (True, "me@example.com", False)


def test_sign_in_rejects_a_callback_it_did_not_start(anonymous, token_requests):
    for prepare in (lambda: None, lambda: start_sign_in(anonymous)):
        prepare()
        back = anonymous.get("/auth/google/callback?code=x&state=forged", base_url="https://api.test")
        assert back.headers["Location"] == "https://echo.test/?signin=failed"
    assert token_requests == []


def test_revoked_access_signs_the_user_out(client, monkeypatch):
    import gmail_client

    def revoked(*args, **kwargs):
        raise RefreshError("invalid_grant")

    monkeypatch.setattr(gmail_client, "list_messages", revoked)
    assert client.get("/api/inbox/messages").status_code == 401
    assert client.get("/api/auth/status").json == {"authenticated": False}


def test_old_cookies_with_raw_tokens_are_cleared(anonymous):
    with anonymous.session_transaction(base_url="https://localhost") as session:
        session["google_creds"] = {"client_secret": "x"}
    assert anonymous.get("/api/auth/status", base_url="https://localhost").json == {"authenticated": False}
    with anonymous.session_transaction(base_url="https://localhost") as session:
        assert "google_creds" not in session


def test_unexpected_errors_do_not_leak_details(client, monkeypatch):
    import gmail_client
    monkeypatch.setattr(gmail_client, "list_messages", lambda *a, **k: 1 / 0)
    response = client.get("/api/inbox/messages")
    assert (response.status_code, response.json["error"]) == (500, "Something went wrong on the server.")
