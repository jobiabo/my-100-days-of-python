"""Administrative audit trail.

Only allow-listed metadata keys with simple values can be stored, so a careless call can never
put a token, password, document text or other personal data into the log.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:  # pragma: no cover
    from sqlalchemy.orm import Session

    from .models.audit import AdminAuditLog

ACTION_RE = re.compile(r"^[a-z0-9_]+(\.[a-z0-9_]+)*$")
MAX_STRING = 200
MAX_LIST = 20

# Extend deliberately (and review) when a new action needs a new field.
ALLOWED_METADATA_KEYS = frozenset(
    {
        "book_id",
        "title",
        "status",
        "previous_status",
        "new_status",
        "previous_role",
        "new_role",
        "reason",
        "count",
        "version",
        "field_names",
        "rights_basis",
        "access_level",
        "featured",
        "category_id",
        "collection_id",
        "setting_name",
    }
)
_FORBIDDEN_FRAGMENTS = ("token", "secret", "password", "cookie", "session", "email", "key")
assert not any(  # guard against someone adding a dangerous key to the allow-list
    fragment in key for key in ALLOWED_METADATA_KEYS for fragment in _FORBIDDEN_FRAGMENTS
), "ALLOWED_METADATA_KEYS must not contain secret-looking or personal keys"

Scalar = str | int | float | bool | None


def _clean_scalar(value: Any) -> tuple[bool, Scalar]:
    if value is None or isinstance(value, (bool, int, float)):
        return True, value
    if isinstance(value, str):
        return True, value[:MAX_STRING]
    if isinstance(value, uuid.UUID):
        return True, str(value)
    return False, None


def sanitise_metadata(metadata: Mapping[str, Any] | None) -> dict[str, Scalar | list[Scalar]]:
    """Keeps allow-listed keys whose values are scalars (or short lists of scalars); drops the rest."""
    clean: dict[str, Scalar | list[Scalar]] = {}
    for key, value in (metadata or {}).items():
        if key not in ALLOWED_METADATA_KEYS:
            continue
        ok, scalar = _clean_scalar(value)
        if ok:
            clean[key] = scalar
        elif isinstance(value, (list, tuple)):
            items = [_clean_scalar(v) for v in value[:MAX_LIST]]
            if all(good for good, _ in items):
                clean[key] = [v for _, v in items]
    return clean


def record(
    session: Session,
    *,
    actor_user_id: uuid.UUID | None,
    action: str,
    target_type: str | None = None,
    target_id: str | uuid.UUID | None = None,
    metadata: Mapping[str, Any] | None = None,
) -> AdminAuditLog:
    """Adds one audit row to the caller's transaction (committed or rolled back with the action itself)."""
    if not ACTION_RE.match(action) or len(action) > 100:
        raise ValueError(f"Invalid audit action {action!r}; use lower_snake.dotted names such as 'book.published'.")
    from .models.audit import AdminAuditLog

    row = AdminAuditLog(
        actor_user_id=actor_user_id,
        action=action,
        target_type=target_type,
        target_id=None if target_id is None else str(target_id)[:100],
        details=sanitise_metadata(metadata),
    )
    session.add(row)
    return row
