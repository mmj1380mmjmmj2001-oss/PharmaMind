"""Database-backed fixed-window rate limiting for sensitive endpoints.

Counters live in PostgreSQL so multiple API worker processes share the same
limits. Identifiers (IP addresses, mobile numbers, API key IDs) are hashed
before they are stored as bucket keys; raw values are never written to the
rate-limit table.
"""

import hashlib
import math
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, delete
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.rate_limit import RateLimitBucket

RATE_LIMIT_MESSAGE = "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید."

# Expired rows are removed opportunistically at most once per this interval.
_CLEANUP_INTERVAL_SECONDS = 300
_last_cleanup_monotonic = 0.0


class RateLimitExceeded(Exception):
    """Raised when a caller has used up the current fixed-window allowance."""

    def __init__(self, *, limit: int, retry_after_seconds: int, reset_at: datetime) -> None:
        super().__init__("rate limit exceeded")
        self.limit = limit
        self.retry_after_seconds = retry_after_seconds
        self.reset_at = reset_at


@dataclass(frozen=True, slots=True)
class RateLimitDecision:
    """Result of consuming one unit from a rate-limit bucket."""

    allowed: bool
    limit: int
    remaining: int
    retry_after_seconds: int
    reset_at: datetime


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _bucket_key(scope: str, identifier: str) -> str:
    digest = hashlib.sha256(identifier.encode("utf-8")).hexdigest()[:32]
    return f"{scope}:{digest}"


def _maybe_cleanup(db: Session, now: datetime) -> None:
    global _last_cleanup_monotonic
    current = time.monotonic()
    if current - _last_cleanup_monotonic < _CLEANUP_INTERVAL_SECONDS:
        return
    _last_cleanup_monotonic = current
    db.execute(delete(RateLimitBucket).where(RateLimitBucket.expires_at <= now))


def consume_limit(
    db: Session,
    *,
    scope: str,
    identifier: str,
    limit: int,
    window_seconds: int,
    enabled: bool = True,
) -> RateLimitDecision:
    """Atomically count one request and report whether it remains allowed."""

    now = _utcnow()
    if not enabled:
        return RateLimitDecision(
            allowed=True,
            limit=limit,
            remaining=limit,
            retry_after_seconds=0,
            reset_at=now,
        )

    key = _bucket_key(scope, identifier)
    window_end = now + timedelta(seconds=window_seconds)
    expired = RateLimitBucket.expires_at <= now

    _maybe_cleanup(db, now)
    statement = (
        pg_insert(RateLimitBucket)
        .values(
            key=key,
            window_started_at=now,
            expires_at=window_end,
            request_count=1,
        )
        .on_conflict_do_update(
            index_elements=[RateLimitBucket.key],
            set_={
                "request_count": case(
                    (expired, 1),
                    else_=RateLimitBucket.request_count + 1,
                ),
                "window_started_at": case(
                    (expired, now),
                    else_=RateLimitBucket.window_started_at,
                ),
                "expires_at": case(
                    (expired, window_end),
                    else_=RateLimitBucket.expires_at,
                ),
            },
        )
        .returning(RateLimitBucket.request_count, RateLimitBucket.expires_at)
    )
    count, reset_at = db.execute(statement).one()
    db.commit()

    allowed = count <= limit
    retry_after_seconds = max(1, math.ceil((reset_at - now).total_seconds()))
    return RateLimitDecision(
        allowed=allowed,
        limit=limit,
        remaining=max(0, limit - count),
        retry_after_seconds=0 if allowed else retry_after_seconds,
        reset_at=reset_at,
    )


def enforce_limit(
    db: Session,
    *,
    scope: str,
    identifier: str,
    limit: int,
    window_seconds: int,
    enabled: bool = True,
) -> RateLimitDecision:
    """Consume one request or raise RateLimitExceeded when the limit is spent."""

    decision = consume_limit(
        db,
        scope=scope,
        identifier=identifier,
        limit=limit,
        window_seconds=window_seconds,
        enabled=enabled,
    )
    if not decision.allowed:
        raise RateLimitExceeded(
            limit=decision.limit,
            retry_after_seconds=decision.retry_after_seconds,
            reset_at=decision.reset_at,
        )
    return decision


def clear_bucket(db: Session, *, scope: str, identifier: str) -> None:
    """Remove a bucket, for example after a successful login resets failures."""

    db.execute(
        delete(RateLimitBucket).where(RateLimitBucket.key == _bucket_key(scope, identifier))
    )
    db.commit()
