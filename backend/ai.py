"""Shared access to the language model, through AICredits or OpenAI."""
import functools
import json
import logging

from openai import BadRequestError, NotFoundError, OpenAI, OpenAIError, UnprocessableEntityError

import config
from errors import ApiError

log = logging.getLogger(__name__)


@functools.lru_cache(maxsize=1)
def _client():
    if not config.AI_API_KEY:
        raise ApiError("The AI assistant isn't configured on the server.", 503)
    return OpenAI(api_key=config.AI_API_KEY, base_url=config.AI_BASE_URL, timeout=45, max_retries=1)


def ask(system, user, name, schema):
    """Ask for JSON that matches `schema`. Keeps no history between calls."""
    strict = {"type": "json_schema", "json_schema": {"name": name, "strict": True, "schema": schema}}
    try:
        try:
            return _request(system, user, schema, strict)
        except (BadRequestError, NotFoundError, UnprocessableEntityError, ValueError) as error:
            # Not every model behind a gateway supports strict schemas; plain JSON mode is common.
            log.warning("Strict JSON failed for %s, using plain JSON: %s", name, error)
            described = f"{system}\n\nReply with one JSON object matching this JSON Schema:\n{json.dumps(schema)}"
            return _request(described, user, schema, {"type": "json_object"})
    except (OpenAIError, ValueError, TypeError, IndexError):
        log.exception("AI request %s failed", name)
        raise ApiError("The assistant didn't respond. Please try again.", 502)


def _request(system, user, schema, response_format):
    # No temperature: reasoning models such as gpt-5-nano reject it.
    response = _client().chat.completions.create(
        model=config.AI_MODEL,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        response_format=response_format,
    )
    data = json.loads(response.choices[0].message.content)
    if not isinstance(data, dict) or any(key not in data for key in schema["required"]):
        raise ValueError("The reply is missing required fields")
    return data


def obj(**properties):
    """A strict JSON schema object: every key required, nothing extra."""
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }
