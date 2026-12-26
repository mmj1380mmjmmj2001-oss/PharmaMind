"""Database-backed fixed-window rate-limit counters."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class RateLimitBucket(Base):
    """One fixed-window counter keyed by a hashed identifier."""

    __tablename__ = "rate_limit_buckets"
    __table_args__ = (
        CheckConstraint("request_count >= 1", name="ck_rate_limit_buckets_count_positive"),
        Index("ix_rate_limit_buckets_expires_at", "expires_at"),
    )

    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    window_started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    request_count: Mapped[int] = mapped_column(Integer, nullable=False)
