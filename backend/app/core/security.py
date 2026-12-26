"""Password hashing and session-token helpers.

Passwords are hashed with Argon2id. Session tokens are random values sent to
the browser; only their SHA-256 hash is stored in the database.
"""

import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

# Explicit Argon2id parameters. Tune only with a clear security/performance reason.
_password_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)


def validate_password_policy(password: str) -> str:
    """Enforce the shared password rule and return the password unchanged."""

    if not any(character.isalpha() for character in password) or not any(
        character.isdigit() for character in password
    ):
        raise ValueError("رمز عبور باید شامل حرف و رقم باشد.")
    return password


def hash_password(password: str) -> str:
    """Return an Argon2id hash suitable for storing in the database."""

    return _password_hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """Return True only when the password matches the stored hash."""

    try:
        return _password_hasher.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, VerificationError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    """Return True when an existing hash uses outdated parameters."""

    try:
        return _password_hasher.check_needs_rehash(password_hash)
    except (InvalidHashError, VerificationError):
        return False


def generate_session_token() -> str:
    """Return a high-entropy random token for the session cookie."""

    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    """Return the SHA-256 hex digest stored in the database for a session token."""

    return hashlib.sha256(token.encode("utf-8")).hexdigest()
