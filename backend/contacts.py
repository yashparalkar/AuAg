"""Finding people: autocomplete, and turning "my manager" or "Priya" into an address."""
import logging
import re
import threading

from cachetools import TTLCache
from googleapiclient.discovery import build

import store
from gmail_client import ADDRESS

log = logging.getLogger(__name__)

# The whole address book is fetched once and searched here, because doing it on
# every keystroke took seconds and burned through Google's quota.
_directory = TTLCache(maxsize=500, ttl=600)
_lock = threading.Lock()

MAX_RESULTS = 8


def _load_directory(creds):
    people = build("people", "v1", credentials=creds, cache_discovery=False)
    sources = [
        (people.people().connections(), "connections",
         {"resourceName": "people/me", "personFields": "names,emailAddresses"}),
        (people.otherContacts(), "otherContacts", {"readMask": "names,emailAddresses"}),
    ]
    found = {}
    for resource, key, params in sources:
        token = None
        while True:
            page = resource.list(pageSize=1000, pageToken=token, **params).execute()
            for person in page.get(key, []):
                name = (person.get("names") or [{}])[0].get("displayName", "")
                for entry in person.get("emailAddresses", []):
                    email = entry.get("value", "").strip()
                    if email:
                        found.setdefault(email.lower(), {"name": name, "email": email})
            token = page.get("nextPageToken")
            if not token:
                break
    return list(found.values())


def directory(creds, user_email):
    with _lock:
        cached = _directory.get(user_email)
    if cached is not None:
        return cached
    try:
        people = _load_directory(creds)
    except Exception:
        log.exception("Could not load contacts")
        return []
    with _lock:
        _directory[user_email] = people
    return people


def _score(query, contact):
    """Lower is better; None means no match."""
    name, email = contact["name"].lower(), contact["email"].lower()
    words = re.findall(r"\w+", name)
    wanted = re.findall(r"\w+", query)
    if query in (name, email):
        return 0
    if wanted and all(w in words for w in wanted):
        return 1
    if wanted and all(any(word.startswith(w) for word in words) for w in wanted):
        return 2
    if email.startswith(query):
        return 3
    if query in name or query in email:
        return 4
    return None


def _rank(query, people):
    scored = [(s, p) for p in people if (s := _score(query, p)) is not None]
    return sorted(scored, key=lambda item: (item[0], item[1]["name"].lower()))


def _related(relations, relation, people):
    """Contacts saved under a label such as 'manager'."""
    by_email = {p["email"].lower(): p for p in people}
    emails = next((v for k, v in relations.items() if k.lower() == relation.lower()), [])
    return [
        {**by_email.get(e.lower(), {"name": "", "email": e}), "relation": relation.lower()}
        for e in emails
    ]


def search(creds, user_email, query):
    query = query.strip().lower()
    people = directory(creds, user_email)
    relations = store.get_relations(user_email)
    matches = []
    for relation in relations:
        if relation.lower().startswith(query):
            matches += _related(relations, relation, people)
    matches += [p for _, p in _rank(query, people)]
    unique = {}
    for match in matches:
        unique.setdefault(match["email"].lower(), match)
    return list(unique.values())[:MAX_RESULTS]


def resolve(creds, user_email, person):
    """Find who the user meant.

    Returns {label, relation, matches}. One match is safe to use; several means
    the user must choose; none means they must type the address.
    """
    name = (person.get("name") or "").strip()
    email = (person.get("email") or "").strip()
    relation = (person.get("relation") or "").strip().lower() or None

    if ADDRESS.match(email):
        return {"label": name or email, "relation": relation, "matches": [{"name": name, "email": email}]}

    people = directory(creds, user_email)
    related = _related(store.get_relations(user_email), relation, people) if relation else []

    if name:
        ranked = _rank(name.lower(), people)
        # Keep only the best tier, so "Sam" prefers Sam Lee over Samantha Roy.
        best = [p for s, p in ranked if s == ranked[0][0]] if ranked else []
        # "My manager Priya" can settle which Priya.
        both = [p for p in best if p["email"].lower() in {r["email"].lower() for r in related}]
        matches = both or best
    else:
        matches = related
    return {"label": name or relation or "", "relation": relation, "matches": matches[:MAX_RESULTS]}
