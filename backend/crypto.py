"""Encryption for Google tokens.

Flask signs its session cookie but does not encrypt it, so anything stored there
is readable in the browser. Tokens are encrypted before they go into the cookie
or into Firestore.
"""
import base64
import hashlib
import json

from cryptography.fernet import Fernet, InvalidToken

import config


def _fernet():
    digest = hashlib.sha256(b"echo-mail:tokens:" + config.SECRET_KEY.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(data):
    return _fernet().encrypt(json.dumps(data).encode()).decode()


def decrypt(token):
    """Return the original data, or None if it was tampered with or the key changed."""
    try:
        return json.loads(_fernet().decrypt(token.encode()))
    except (InvalidToken, ValueError, AttributeError):
        return None
