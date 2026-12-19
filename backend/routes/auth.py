import logging

from flask import Blueprint, jsonify, redirect, request, session

import config
import google_auth_web
import store

log = logging.getLogger(__name__)
bp = Blueprint("auth", __name__)


@bp.get("/api/auth/status")
def status():
    if not google_auth_web.is_signed_in():
        session.clear()  # Also drops cookies from versions that stored raw tokens.
        return jsonify(authenticated=False)
    return jsonify(authenticated=True, **session["user"], canSchedule=store.is_configured())


@bp.get("/api/auth/google/login")
def google_login():
    return redirect(google_auth_web.start_sign_in())


@bp.get("/auth/google/callback")
def google_callback():
    try:
        user = google_auth_web.finish_sign_in(request.url)
    except Exception:
        log.exception("Sign-in failed")
        return redirect(f"{config.FRONTEND_URL}/?signin=failed")

    if store.is_configured():
        try:
            store.save_user(user)
        except Exception:
            log.exception("Could not save user")
    return redirect(config.FRONTEND_URL)


@bp.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify(success=True)
