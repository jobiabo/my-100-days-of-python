from __future__ import annotations

import base64
import hashlib
import hmac
import secrets


def new_token(nbytes: int = 32) -> str:
    """URL-safe random secret (256 bits by default)."""
    return secrets.token_urlsafe(nbytes)


def hash_token(secret_key: str, token: str) -> str:
    """Only this keyed hash is stored; a database leak does not reveal usable session tokens."""
    return hmac.new(secret_key.encode("utf-8"), token.encode("utf-8"), hashlib.sha256).hexdigest()


def new_code_verifier() -> str:
    return secrets.token_urlsafe(64)  # 86 characters, inside the 43–128 range of RFC 7636


def pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def safe_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))
