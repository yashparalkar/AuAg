"""Echo Mail API."""
import logging
from datetime import timedelta

from flask import Flask, jsonify, request, session
from flask_cors import CORS
from google.auth.exceptions import RefreshError, TransportError
from googleapiclient.errors import HttpError
from werkzeug.exceptions import HTTPException
from werkzeug.middleware.proxy_fix import ProxyFix

import config
import scheduler
from errors import ApiError
from routes import blueprints

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("googleapiclient.discovery").setLevel(logging.WARNING)
log = logging.getLogger(__name__)


def create_app():
    if not config.SECRET_KEY:
        raise RuntimeError("FLASK_SECRET_KEY is not set. See backend/.env.example.")

    app = Flask(__name__)
    app.secret_key = config.SECRET_KEY
    app.config.update(
        # In production the frontend is on another domain, which needs SameSite=None.
        SESSION_COOKIE_SAMESITE="Lax" if config.IS_DEV else "None",
        SESSION_COOKIE_SECURE=not config.IS_DEV,
        PERMANENT_SESSION_LIFETIME=timedelta(days=30),
        MAX_CONTENT_LENGTH=config.MAX_REQUEST_BYTES,
        MAX_FORM_MEMORY_SIZE=5 * 1024 * 1024,
    )
    app.wsgi_app = ProxyFix(app.wsgi_app, x_proto=1, x_host=1)
    CORS(app, origins=config.ALLOWED_ORIGINS, supports_credentials=True)

    for blueprint in blueprints:
        app.register_blueprint(blueprint)

    @app.before_request
    def block_cross_site_writes():
        """CORS hides responses from other sites but doesn't stop their requests.

        With SameSite=None the session cookie is attached to those too, so without
        this check any web page could send email as a signed-in user.
        """
        origin = request.headers.get("Origin")
        if request.method in ("GET", "HEAD", "OPTIONS") or not origin:
            return
        if origin not in config.ALLOWED_ORIGINS and origin != request.host_url.rstrip("/"):
            raise ApiError("Request blocked.", 403)

    @app.before_request
    def keep_scheduler_running():
        scheduler.ensure_started()

    @app.get("/api/health")
    def health():
        return jsonify(status="ok")

    @app.get("/api/scheduler/health")
    def scheduler_health():
        return jsonify(thread_alive=scheduler.is_alive())

    register_error_handlers(app)
    return app


def register_error_handlers(app):
    def failure(message, status, code=None):
        return jsonify(error=message, code=code), status

    @app.errorhandler(ApiError)
    def api_error(error):
        return failure(error.message, error.status, error.code)

    @app.errorhandler(RefreshError)
    def access_revoked(error):
        log.warning("Google access expired or was revoked: %s", error)
        session.clear()
        return failure("Please sign in again.", 401, "auth_required")

    @app.errorhandler(TransportError)
    def google_unreachable(error):
        log.warning("Could not reach Google: %s", error)
        return failure("Couldn't reach Google. Please try again.", 503)

    @app.errorhandler(HttpError)
    def google_error(error):
        log.warning("Google API error: %s", error)
        messages = {
            403: "Google refused that request. Sign out and in again to restore access.",
            404: "That email no longer exists.",
            429: "Gmail is busy. Please try again in a moment.",
        }
        status = error.resp.status
        return failure(messages.get(status, "Gmail couldn't complete that request."),
                       status if status in messages else 502)

    @app.errorhandler(HTTPException)
    def http_error(error):
        message = "Attachments can't be larger than 25 MB in total." if error.code == 413 else error.description
        return failure(message, error.code)

    @app.errorhandler(Exception)
    def unexpected(error):
        log.exception("Unhandled error on %s %s", request.method, request.path)
        return failure("Something went wrong on the server.", 500)


# The scheduler starts with the first request, not here. Under gunicorn --preload this
# module is loaded before the workers fork, and a thread using Firestore at that moment
# can leave every worker deadlocked.
app = create_app()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5001, debug=config.IS_DEV)
