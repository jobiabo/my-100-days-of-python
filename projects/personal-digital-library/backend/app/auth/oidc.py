"""Google OpenID Connect (authorization code flow with PKCE).

The browser never sees a token. This module builds the authorisation URL, exchanges the code with
the client secret, and **verifies the ID token on the server** (signature against Google's JWKS,
issuer, audience, expiry, nonce, verified email). Nothing the frontend sends is trusted.
"""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urlencode, urlsplit

import jwt
import requests

from .records import GoogleProfile

HTTP_TIMEOUT_SECONDS = 10
CLOCK_LEEWAY_SECONDS = 60


@dataclass(frozen=True)
class GoogleEndpoints:
    authorization: str = "https://accounts.google.com/o/oauth2/v2/auth"
    token: str = "https://oauth2.googleapis.com/token"
    jwks: str = "https://www.googleapis.com/oauth2/v3/certs"
    issuers: tuple[str, ...] = ("https://accounts.google.com", "accounts.google.com")


class OidcError(Exception):
    """`code` is a stable machine-readable reason; it is mapped to a friendly message in the UI."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class JwkClient(Protocol):
    def get_signing_key_from_jwt(self, token: str) -> Any: ...


class GoogleOidc:
    def __init__(
        self,
        *,
        client_id: str,
        client_secret: str,
        redirect_uri: str,
        endpoints: GoogleEndpoints | None = None,
        http: Any = requests,
        jwk_client: JwkClient | None = None,
    ) -> None:
        self._client_id = client_id
        self._client_secret = client_secret
        self._redirect_uri = redirect_uri
        self._endpoints = endpoints or GoogleEndpoints()
        self._http = http
        self._jwk_client: JwkClient = jwk_client or jwt.PyJWKClient(self._endpoints.jwks, cache_keys=True, lifespan=3600)

    def authorization_url(self, *, state: str, nonce: str, code_challenge: str, force_login: bool = False) -> str:
        params = {
            "client_id": self._client_id,
            "redirect_uri": self._redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "prompt": "login" if force_login else "select_account",
        }
        return f"{self._endpoints.authorization}?{urlencode(params)}"

    def exchange_code(self, code: str, code_verifier: str) -> str:
        """Returns the raw ID token. The client secret is only ever sent server-to-Google."""
        try:
            response = self._http.post(
                self._endpoints.token,
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": self._redirect_uri,
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                    "code_verifier": code_verifier,
                },
                timeout=HTTP_TIMEOUT_SECONDS,
            )
        except requests.RequestException as exc:
            raise OidcError("provider_unreachable", type(exc).__name__) from exc
        if response.status_code != 200:
            raise OidcError("token_exchange_failed", f"status {response.status_code}")
        try:
            id_token = response.json().get("id_token")
        except ValueError as exc:
            raise OidcError("token_exchange_failed", "non-JSON response") from exc
        if not isinstance(id_token, str) or not id_token:
            raise OidcError("token_exchange_failed", "no id_token")
        return id_token

    def verify_id_token(self, id_token: str, *, expected_nonce: str) -> GoogleProfile:
        try:
            signing_key = self._jwk_client.get_signing_key_from_jwt(id_token)
            claims = jwt.decode(
                id_token,
                signing_key.key,
                algorithms=["RS256"],  # never accept "none" or a symmetric algorithm
                audience=self._client_id,
                options={"require": ["exp", "iat", "iss", "aud", "sub"]},
                leeway=CLOCK_LEEWAY_SECONDS,
            )
        except jwt.PyJWTError as exc:
            raise OidcError("invalid_token", type(exc).__name__) from exc

        if claims.get("iss") not in self._endpoints.issuers:
            raise OidcError("invalid_token", "wrong issuer")
        nonce = claims.get("nonce")
        if not isinstance(nonce, str) or not hmac.compare_digest(nonce.encode(), expected_nonce.encode()):
            raise OidcError("invalid_token", "nonce mismatch")

        subject = claims.get("sub")
        if not isinstance(subject, str) or not subject or len(subject) > 255:
            raise OidcError("invalid_token", "bad subject")
        email = claims.get("email")
        if not isinstance(email, str) or "@" not in email or len(email) > 320:
            raise OidcError("email_missing")
        verified = claims.get("email_verified")
        if verified is not True and str(verified).lower() != "true":
            raise OidcError("email_not_verified")

        name = claims.get("name")
        full_name = name.strip()[:200] if isinstance(name, str) and name.strip() else email.split("@", 1)[0][:200]
        return GoogleProfile(subject=subject, email=email.strip().lower(), full_name=full_name, avatar_url=_safe_avatar(claims.get("picture")))


def _safe_avatar(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > 2048:
        return None
    return value if urlsplit(value).scheme == "https" else None
