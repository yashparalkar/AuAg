"""Everything the backend reads from the environment, in one place."""
import os

from dotenv import load_dotenv

load_dotenv()


def _list(name, default):
    return [item.strip().rstrip("/") for item in os.getenv(name, default).split(",") if item.strip()]


# "production" (default) expects HTTPS and a frontend on another domain.
# "development" allows plain http://localhost.
IS_DEV = os.getenv("APP_ENV", "production").lower() == "development"

SECRET_KEY = os.getenv("FLASK_SECRET_KEY", "")

FRONTEND_URL = os.getenv(
    "FRONTEND_URL",
    "http://localhost:3000" if IS_DEV else "https://auag-assistant.vercel.app",
).rstrip("/")
ALLOWED_ORIGINS = sorted({FRONTEND_URL, *_list("ALLOWED_ORIGINS", "http://localhost:3000")})

# AICredits is a gateway that speaks the OpenAI API. It's used when its key is set;
# otherwise requests go to OpenAI directly.
if os.getenv("AICREDITS_API_KEY"):
    AI_API_KEY = os.environ["AICREDITS_API_KEY"]
    AI_BASE_URL = os.getenv("AICREDITS_BASE_URL", "https://api.aicredits.in/v1")
    AI_MODEL = os.getenv("AI_MODEL", "openai/gpt-5-nano")
else:
    AI_API_KEY = os.getenv("OPENAI_API_KEY")
    AI_BASE_URL = None
    AI_MODEL = os.getenv("AI_MODEL", "gpt-4.1-nano")

# Gmail refuses messages over 25 MB, so there is no point accepting more.
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
MAX_REQUEST_BYTES = MAX_ATTACHMENT_BYTES + 2 * 1024 * 1024
