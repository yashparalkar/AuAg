"""Google sign-in, and the signed-in user's credentials."""
import functools
import json
import os
import secrets
from datetime import datetime

from flask import g, session, url_for
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import Flow
from googleapiclient.discovery import build

import config
import crypto
from errors import ApiError

SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.compose",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/contacts.readonly",
    "https://www.googleapis.com/auth/contacts.other.readonly",
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
]

CLIENT_SECRETS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "credentials.json")

# Google returns the granted scopes in a different order and spelling.
os.environ.setdefault("OAUTHLIB_RELAX_TOKEN_SCOPE", "1")
if config.IS_DEV:
    os.environ.setdefault("OAUTHLIB_INSECURE_TRANSPORT", "1")


def _client_config():
    """OAuth client config, from GOOGLE_OAUTH_CREDENTIALS or backend/credentials.json."""
    raw = os.getenv("GOOGLE_OAUTH_CREDENTIALS")
    if raw:
        return json.loads(raw)
    if os.path.exists(CLIENT_SECRETS_FILE):
        with open(CLIENT_SECRETS_FILE) as f:
            return json.load(f)
    raise ApiError("Google sign-in isn't configured on the server.", 503)


def _client():
    client = _client_config()
    return client.get("web") or client["installed"]


# --- Sign-in flow -----------------------------------------------------------

def _build_flow(**kwargs):
    return Flow.from_client_config(
        _client_config(),
        scopes=SCOPES,
        redirect_uri=url_for(
            "auth.google_callback", _external=True, _scheme="http" if config.IS_DEV else "https"
        ),
        **kwargs,
    )


def start_sign_in():
    """Return Google's consent URL, remembering what the callback must match."""
    verifier = secrets.token_urlsafe(64)
    flow = _build_flow(code_verifier=verifier)
    url, state = flow.authorization_url(
        access_type="offline", include_granted_scopes="true", prompt="consent"
    )
    session["oauth"] = crypto.encrypt({"state": state, "verifier": verifier})
    return url


def finish_sign_in(callback_url):
    pending = crypto.decrypt(session.pop("oauth", None))
    if not pending:
        raise ApiError("That sign-in link has expired. Please try again.")

    # Passing the state makes the library reject a callback we did not start.
    flow = _build_flow(state=pending["state"], code_verifier=pending["verifier"])
    if not config.IS_DEV:
        callback_url = callback_url.replace("http://", "https://", 1)
    flow.fetch_token(authorization_response=callback_url)
    creds = flow.credentials

    info = build("oauth2", "v2", credentials=creds).userinfo().get().execute()
    session.clear()
    session.permanent = True
    session["user"] = {
        "email": info["email"],
        "name": info.get("name") or info["email"].split("@")[0],
        "picture": info.get("picture", ""),
    }
    _save_to_session(creds)
    return session["user"]


# --- Credentials ------------------------------------------------------------

def pack_credentials(creds):
    """Encrypt the user's tokens. The client secret is never stored with them."""
    return crypto.encrypt({
        "token": creds.token,
        "refresh_token": creds.refresh_token,
        "expiry": creds.expiry.isoformat() if creds.expiry else None,
    })


def unpack_credentials(packed):
    data = crypto.decrypt(packed)
    if not data:
        return None
    client = _client()
    return Credentials(
        token=data["token"],
        refresh_token=data["refresh_token"],
        token_uri=client["token_uri"],
        client_id=client["client_id"],
        client_secret=client["client_secret"],
        expiry=datetime.fromisoformat(data["expiry"]) if data["expiry"] else None,
    )


def _save_to_session(creds):
    session["google"] = pack_credentials(creds)


def is_signed_in():
    return "google" in session and "user" in session


def google_required(view):
    """Require a signed-in user. Sets g.creds (fresh) and g.user."""

    @functools.wraps(view)
    def wrapper(*args, **kwargs):
        creds = unpack_credentials(session.get("google")) if is_signed_in() else None
        if not creds:
            session.clear()
            raise ApiError("Please sign in again.", 401, "auth_required")
        if creds.expired and creds.refresh_token:
            creds.refresh(Request())
            # Keep the new token, or every later request would refresh again.
            _save_to_session(creds)
        g.creds = creds
        g.user = session["user"]
        return view(*args, **kwargs)

    return wrapper
