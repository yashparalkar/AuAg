import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

os.environ.update(
    APP_ENV="production",
    FLASK_SECRET_KEY="test-secret",
    FRONTEND_URL="https://echo.test",
    ALLOWED_ORIGINS="",
    GOOGLE_OAUTH_CREDENTIALS='{"web": {"client_id": "cid", "client_secret": "GOCSPX-secret",'
    ' "auth_uri": "https://accounts.google.com/o/oauth2/auth", "token_uri": "https://oauth2.googleapis.com/token"}}',
    FIREBASE_CREDENTIALS="",
)

import pytest
from google.oauth2.credentials import Credentials

import app as app_module
import contacts
import gmail_client
import google_auth_web
import store
from fake_firestore import FakeFirestore
from fake_google import FakeGoogle

ORIGIN = {"Origin": "https://echo.test"}


@pytest.fixture
def google(monkeypatch):
    fake = FakeGoogle()
    monkeypatch.setattr(gmail_client, "build", fake.build)
    monkeypatch.setattr(contacts, "build", fake.build)
    contacts._directory.clear()
    return fake


@pytest.fixture
def firestore(monkeypatch):
    fake = FakeFirestore()
    monkeypatch.setattr(store, "is_configured", lambda: True)
    monkeypatch.setattr(store, "db", lambda: fake)
    monkeypatch.setattr(store.firestore, "transactional", lambda f: f)
    monkeypatch.setattr(app_module.scheduler, "ensure_started", lambda: None)
    return fake


@pytest.fixture
def anonymous():
    return app_module.app.test_client()


@pytest.fixture
def client(google, anonymous):
    """A signed-in user, me@example.com."""
    with app_module.app.test_request_context():
        packed = google_auth_web.pack_credentials(Credentials(token="t", refresh_token="1//refresh"))
    with anonymous.session_transaction(base_url="https://localhost") as session:
        session["user"] = {"email": "me@example.com", "name": "Maya Rao", "picture": ""}
        session["google"] = packed
    anonymous.environ_base.update({"wsgi.url_scheme": "https"})
    return anonymous
