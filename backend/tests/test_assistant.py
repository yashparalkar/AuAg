import io
import json
from types import SimpleNamespace

import pytest

import ai
import contacts
import transcriber
from conftest import ORIGIN


@pytest.fixture
def model(monkeypatch):
    """Stands in for OpenAI. Set .reply; read .calls."""
    fake = SimpleNamespace(calls=[], reply={})

    def create(**kwargs):
        fake.calls.append(kwargs)
        message = SimpleNamespace(content=json.dumps(fake.reply))
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])

    openai = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    monkeypatch.setattr(ai, "_client", lambda: openai)
    return fake


def person(name=None, email=None, relation=None):
    return {"name": name, "email": email, "relation": relation}


def draft(client, instruction="write it", **extra):
    return client.post("/api/assistant/draft", json={"instruction": instruction, **extra}, headers=ORIGIN)


def test_resolves_people_and_flags_ambiguity(client, google, model):
    google.connections = [("Priya Shah", "priya.shah@example.com"), ("Samantha Roy", "samantha@example.com")]
    google.other_contacts = [("Priya Nair", "pnair@example.com"), ("Sam Lee", "sam@example.com")]
    model.reply = {"to": [person("Priya")], "cc": [person("Sam")], "bcc": [person("Zed"), person(email="q@example.com")],
                   "subject": "S", "body": "B"}
    people = draft(client).json["people"]
    assert [m["email"] for m in people["to"][0]["matches"]] == ["pnair@example.com", "priya.shah@example.com"]
    assert [m["email"] for m in people["cc"][0]["matches"]] == ["sam@example.com"]
    assert people["bcc"][0] == {"label": "Zed", "relation": None, "matches": []}
    assert people["bcc"][1]["matches"][0]["email"] == "q@example.com"


def test_relationships_are_learned_from_sent_mail(client, google, firestore, model):
    model.reply = {"to": [person(relation="Manager")], "cc": [], "bcc": [], "subject": "S", "body": "B"}
    assert draft(client).json["people"]["to"] == [{"label": "manager", "relation": "manager", "matches": []}]

    client.post("/api/email/send", headers=ORIGIN, data={
        "to": "Priya Shah <priya.shah@example.com>", "subject": "S", "body": "B",
        "relations": json.dumps({"priya.shah@example.com": "manager", "not.sent@example.com": "client"})})

    google.connections = [("Priya Shah", "priya.shah@example.com"), ("Priya Nair", "pnair@example.com")]
    contacts._directory.clear()
    matches = draft(client).json["people"]["to"][0]["matches"]
    assert [(m["name"], m["email"]) for m in matches] == [("Priya Shah", "priya.shah@example.com")]
    assert firestore.collections["users"]["me@example.com"]["relations"] == {"manager": ["priya.shah@example.com"]}

    # "My manager Priya" settles which Priya.
    model.reply["to"] = [person("Priya", relation="manager")]
    assert len(draft(client).json["people"]["to"][0]["matches"]) == 1


def test_each_request_stands_alone(client, google, model):
    model.reply = {"to": [], "cc": [], "bcc": [], "subject": "S", "body": "B"}
    draft(client, "my salary is confidential")
    draft(client, "make it shorter", draft={"subject": "Lunch", "body": "Long text"},
          replyTo={"from": "ana@example.com", "subject": "Lunch?", "text": "Are you free?"})
    sent = json.dumps(model.calls[1]["messages"])
    assert "salary" not in sent
    assert "Long text" in sent and "Are you free?" in sent and "Maya Rao" in sent


def test_contacts_are_fetched_once_then_searched_locally(client, google):
    google.connections = [("Ana Li", "ana@example.com"), ("Bo", "banana@example.com")]
    google.other_contacts = [("", "ana@example.com")]
    emails = [c["email"] for c in client.get("/api/contacts/search?q=ana").json["contacts"]]
    assert emails == ["ana@example.com", "banana@example.com"]
    before = len(google.requests)
    client.get("/api/contacts/search?q=anab")
    assert len(google.requests) == before


def test_assistant_failure_is_an_error_not_a_summary(client, monkeypatch):
    def broken(**kwargs):
        raise ai.OpenAIError("down")

    openai = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=broken)))
    monkeypatch.setattr(ai, "_client", lambda: openai)
    response = client.post("/api/email/summarize", json={"text": "Hello"}, headers=ORIGIN)
    assert (response.status_code, response.json["error"]) == (502, "The assistant didn't respond. Please try again.")


def test_falls_back_when_the_model_lacks_strict_schemas(client, google, monkeypatch):
    import httpx
    formats = []

    def create(**kwargs):
        assert "temperature" not in kwargs
        formats.append(kwargs["response_format"]["type"])
        if formats[-1] == "json_schema":
            response = httpx.Response(400, request=httpx.Request("POST", "https://api.test"))
            raise ai.BadRequestError("response_format is not supported", response=response, body=None)
        content = json.dumps({"to": ["Ana", "bo@example.com"], "cc": None, "bcc": [], "subject": "S", "body": "B"})
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])

    monkeypatch.setattr(ai, "_client", lambda: SimpleNamespace(
        chat=SimpleNamespace(completions=SimpleNamespace(create=create))))
    google.connections = [("Ana Li", "ana@example.com")]
    people = draft(client).json["people"]
    assert formats == ["json_schema", "json_object"]
    assert [p["matches"][0]["email"] for p in people["to"]] == ["ana@example.com", "bo@example.com"]
    assert people["cc"] == []


@pytest.mark.parametrize("env, expected", [
    ({"AICREDITS_API_KEY": "a", "OPENAI_API_KEY": "o"}, ("a", "https://api.aicredits.in/v1", "openai/gpt-5-nano")),
    ({"OPENAI_API_KEY": "o"}, ("o", None, "gpt-4.1-nano")),
])
def test_chooses_the_ai_provider_from_the_keys(monkeypatch, env, expected):
    import runpy

    import config
    for name in ("AICREDITS_API_KEY", "AICREDITS_BASE_URL", "OPENAI_API_KEY", "AI_MODEL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("dotenv.load_dotenv", lambda: None)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    loaded = runpy.run_path(config.__file__)
    assert (loaded["AI_API_KEY"], loaded["AI_BASE_URL"], loaded["AI_MODEL"]) == expected


def test_transcribe_keeps_the_container_format(client, monkeypatch):
    seen = []
    monkeypatch.setattr(transcriber, "transcribe", lambda path: seen.append(path) or "hello")
    for mimetype, suffix in [("audio/mp4", ".mp4"), ("audio/webm;codecs=opus", ".webm")]:
        response = client.post("/api/audio/transcribe", headers=ORIGIN,
                               data={"audio": (io.BytesIO(b"x"), "r", mimetype)})
        assert response.json == {"text": "hello"}
        assert seen[-1].endswith(suffix)
