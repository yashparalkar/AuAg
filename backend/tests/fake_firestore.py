"""Just enough of a Firestore client to run store.py in memory."""
import itertools

from firebase_admin import firestore


class Doc:
    def __init__(self, data, id):
        self.data, self.id = data, id

    @property
    def exists(self):
        return self.id in self.data

    def to_dict(self):
        return dict(self.data[self.id]) if self.exists else None

    def get(self, transaction=None):
        return self

    def set(self, fields, merge=False):
        current = self.data.get(self.id, {}) if merge else {}
        self.data[self.id] = _merge(current, fields)

    def update(self, fields):
        self.data[self.id] = _merge(self.data[self.id], fields)


def _merge(current, fields):
    result = dict(current)
    for key, value in fields.items():
        if value is firestore.DELETE_FIELD:
            result.pop(key, None)
        elif isinstance(value, firestore.ArrayUnion):
            result[key] = [*result.get(key, []), *(v for v in value.values if v not in result.get(key, []))]
        elif isinstance(value, dict):
            result[key] = _merge(result.get(key, {}), value)
        else:
            result[key] = value
    return result


class Query:
    def __init__(self, data, filters=()):
        self.data, self.filters = data, filters

    def where(self, filter):
        return Query(self.data, (*self.filters, filter))

    def stream(self):
        for id in list(self.data):
            row = self.data[id]
            if all(row.get(f.field_path) in (f.value if f.op_string == "in" else [f.value]) for f in self.filters):
                yield Doc(self.data, id)


class Collection(Query):
    ids = itertools.count(1)

    def document(self, id=None):
        return Doc(self.data, id or f"doc{next(self.ids)}")


class Transaction:
    def update(self, ref, fields):
        ref.update(fields)


class FakeFirestore:
    def __init__(self):
        self.collections = {}

    def collection(self, name):
        return Collection(self.collections.setdefault(name, {}))

    def transaction(self):
        return Transaction()
