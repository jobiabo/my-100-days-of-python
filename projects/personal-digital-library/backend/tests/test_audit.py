import uuid

import pytest

from app.audit import ALLOWED_METADATA_KEYS, ACTION_RE, sanitise_metadata


def test_keeps_only_allow_listed_scalar_values():
    clean = sanitise_metadata(
        {
            "title": "Clean Code",
            "book_id": uuid.UUID(int=1),
            "featured": True,
            "count": 3,
            "password": "hunter2",
            "access_token": "abc",
            "email": "a@b.c",
            "unknown": "x",
        }
    )
    assert clean == {"title": "Clean Code", "book_id": str(uuid.UUID(int=1)), "featured": True, "count": 3}


def test_rejects_nested_objects_and_truncates_long_strings():
    clean = sanitise_metadata({"title": "x" * 500, "reason": {"nested": "no"}, "field_names": ["a", "b"], "status": ["ok", {"x": 1}]})
    assert len(clean["title"]) == 200
    assert "reason" not in clean
    assert clean["field_names"] == ["a", "b"]
    assert "status" not in clean  # a list containing a non-scalar is dropped entirely


def test_none_and_empty_metadata():
    assert sanitise_metadata(None) == {}
    assert sanitise_metadata({}) == {}


def test_allow_list_contains_nothing_secret_or_personal():
    for key in ALLOWED_METADATA_KEYS:
        for bad in ("token", "secret", "password", "cookie", "session", "email", "key"):
            assert bad not in key


@pytest.mark.parametrize("action", ["book.published", "user.suspended", "admin.role_changed", "setting.updated"])
def test_valid_actions(action):
    assert ACTION_RE.match(action)


@pytest.mark.parametrize("action", ["", "Book.Published", "book published", "book..x", ".x", "x;drop table"])
def test_invalid_actions(action):
    assert not ACTION_RE.match(action)
