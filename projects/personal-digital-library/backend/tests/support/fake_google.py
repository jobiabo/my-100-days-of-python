"""A pretend Google: signs ID tokens with a local RSA key and answers the token endpoint."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

CLIENT_ID = "test-client-id.apps.googleusercontent.com"
CLIENT_SECRET = "test-client-secret"


class _Key:
    def __init__(self, key):
        self.key = key


class FakeJwkClient:
    def __init__(self, public_key):
        self._public = public_key

    def get_signing_key_from_jwt(self, token):
        header = jwt.get_unverified_header(token)
        if header.get("kid") != "test-key-1":
            raise jwt.PyJWKClientError("Unable to find a signing key that matches")
        return _Key(self._public)


@dataclass
class FakeResponse:
    status_code: int = 200
    payload: dict = field(default_factory=dict)

    def json(self):
        return self.payload


class FakeGoogle:
    def __init__(self) -> None:
        self.private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.other_private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.jwk_client = FakeJwkClient(self.private_key.public_key())
        self.token_requests: list[dict] = []
        self.next_claims: dict[str, Any] = {}
        self.token_status = 200
        self.sign_with_wrong_key = False
        self.algorithm_override: str | None = None
        self.last_nonce: str | None = None

    # The "browser" side: what the authorisation URL asked for.
    @staticmethod
    def parse_authorization_url(url: str) -> dict[str, str]:
        return {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}

    def id_token(self, *, nonce: str, **overrides: Any) -> str:
        now = int(time.time())
        claims = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "sub": "google-sub-1",
            "email": "Ada@Example.com",
            "email_verified": True,
            "name": "Ada Lovelace",
            "picture": "https://lh3.googleusercontent.com/a/photo",
            "iat": now,
            "exp": now + 3600,
            "nonce": nonce,
        }
        claims.update(self.next_claims)
        claims.update(overrides)
        claims = {k: v for k, v in claims.items() if v is not None}
        key = self.other_private_key if self.sign_with_wrong_key else self.private_key
        return jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test-key-1"})

    # `requests`-compatible object handed to GoogleOidc as `http`.
    def post(self, url, data=None, timeout=None):
        self.token_requests.append(dict(data or {}))
        if self.token_status != 200:
            return FakeResponse(self.token_status, {"error": "invalid_grant"})
        return FakeResponse(200, {"id_token": self.id_token(nonce=self.last_nonce or ""), "access_token": "ignored"})
