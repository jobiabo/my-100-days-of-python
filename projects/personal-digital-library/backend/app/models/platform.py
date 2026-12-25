"""Platform catalogue, presence and durable reading operation receipts."""
import uuid
from datetime import datetime
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, BigInteger, Identity, String, Text, Index, func
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column
from .base import Base

class Category(Base):
    __tablename__ = "categories"
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(100), unique=True)

class Book(Base):
    __tablename__ = "books"
    __table_args__ = (
        CheckConstraint("status IN ('DRAFT','PUBLISHED','WITHDRAWN','TAKEDOWN')", name="status_valid"),
        CheckConstraint("file_size > 0 AND file_version > 0", name="file_valid"),
        CheckConstraint("status <> 'PUBLISHED' OR (length(rights_basis) > 0 AND rights_confirmed_at IS NOT NULL)", name="published_rights"),
        Index("ix_books_status_published_at", "status", "published_at"),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(500))
    author: Mapped[str] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(40))
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("categories.id"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="DRAFT")
    featured: Mapped[bool] = mapped_column(Boolean, default=False)
    rights_basis: Mapped[str] = mapped_column(Text, default="")
    rights_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    file_key: Mapped[str] = mapped_column(String(100))
    cover_key: Mapped[str] = mapped_column(String(100))
    content_hash: Mapped[str] = mapped_column(String(64))
    file_size: Mapped[int] = mapped_column(BigInteger)
    file_version: Mapped[int] = mapped_column(Integer, default=1)
    page_count: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

class DailyActivity(Base):
    __tablename__ = "daily_activity"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True, index=True)

class SavedBook(Base):
    __tablename__ = "saved_books"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id"), primary_key=True)
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class ReadingOperation(Base):
    """Append-only idempotency journal; retains conflicting revisions instead of dropping edits."""
    __tablename__ = "reading_operations"
    __table_args__ = (
        Index("ix_reading_operations_user_book", "user_id", "book_id"),
        Index("ix_reading_operations_user_sequence", "user_id", "sequence"),
        Index("ix_reading_operations_book_received", "book_id", "received_at"),
    )
    sequence: Mapped[int] = mapped_column(BigInteger, Identity(), unique=True)
    device_id: Mapped[uuid.UUID] = mapped_column(UUID)
    base_version: Mapped[int | None] = mapped_column(Integer)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    operation_id: Mapped[uuid.UUID] = mapped_column(UUID, primary_key=True)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id"))
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID)
    entity_type: Mapped[str] = mapped_column(String(20))
    operation: Mapped[str] = mapped_column(String(10))
    payload: Mapped[dict] = mapped_column(JSONB)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

class BookEngagement(Base):
    """One observed reader per book per UTC day, separate from private reading records."""
    __tablename__ = "book_engagement"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id"), primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True, index=True)


class DailyActivityTotal(Base):
    __tablename__ = "daily_activity_totals"
    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    readers: Mapped[int] = mapped_column(Integer)


class BookEngagementTotal(Base):
    __tablename__ = "book_engagement_totals"
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id"), primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    readers: Mapped[int] = mapped_column(Integer)
