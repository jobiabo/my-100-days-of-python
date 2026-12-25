"""Add the catalogue, saved books, presence and reading journal (no existing data changes)."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

def upgrade():
    op.create_table("categories",
        sa.Column("id", pg.UUID(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False, unique=True))
    op.create_table("books",
        sa.Column("id", pg.UUID(), primary_key=True),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("author", sa.String(300), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("language", sa.String(40), nullable=False),
        sa.Column("category_id", pg.UUID(), sa.ForeignKey("categories.id"), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("featured", sa.Boolean(), nullable=False),
        sa.Column("rights_basis", sa.Text(), nullable=False),
        sa.Column("rights_confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("file_key", sa.String(100), nullable=False),
        sa.Column("cover_key", sa.String(100), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("file_size", sa.BigInteger(), nullable=False),
        sa.Column("file_version", sa.Integer(), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("published_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("status IN ('DRAFT','PUBLISHED','WITHDRAWN','TAKEDOWN')", name=op.f("ck_books_status_valid")),
        sa.CheckConstraint("file_size > 0 AND file_version > 0", name=op.f("ck_books_file_valid")),
        sa.CheckConstraint("status <> 'PUBLISHED' OR (length(rights_basis) > 0 AND rights_confirmed_at IS NOT NULL)", name=op.f("ck_books_published_rights")))
    op.create_index("ix_books_category_id", "books", ["category_id"])
    op.create_index("ix_books_status_published_at", "books", ["status", "published_at"])
    op.create_table("daily_activity",
        sa.Column("user_id", pg.UUID(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("day", sa.String(10), primary_key=True))
    op.create_index("ix_daily_activity_day", "daily_activity", ["day"])
    op.create_table("book_engagement",
        sa.Column("user_id", pg.UUID(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("book_id", pg.UUID(), sa.ForeignKey("books.id"), primary_key=True),
        sa.Column("day", sa.String(10), primary_key=True))
    op.create_index("ix_book_engagement_day", "book_engagement", ["day"])
    op.create_table("daily_activity_totals",
        sa.Column("day", sa.String(10), primary_key=True),
        sa.Column("readers", sa.Integer(), nullable=False))
    op.create_table("book_engagement_totals",
        sa.Column("book_id", pg.UUID(), sa.ForeignKey("books.id"), primary_key=True),
        sa.Column("day", sa.String(10), primary_key=True),
        sa.Column("readers", sa.Integer(), nullable=False))
    op.create_table("saved_books",
        sa.Column("user_id", pg.UUID(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("book_id", pg.UUID(), sa.ForeignKey("books.id"), primary_key=True),
        sa.Column("saved_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.create_table("reading_operations",
        sa.Column("sequence", sa.BigInteger(), sa.Identity(), nullable=False, unique=True),
        sa.Column("device_id", pg.UUID(), nullable=False),
        sa.Column("base_version", sa.Integer()),
        sa.Column("user_id", pg.UUID(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("operation_id", pg.UUID(), primary_key=True),
        sa.Column("book_id", pg.UUID(), sa.ForeignKey("books.id"), nullable=False),
        sa.Column("entity_id", pg.UUID(), nullable=False),
        sa.Column("entity_type", sa.String(20), nullable=False),
        sa.Column("operation", sa.String(10), nullable=False),
        sa.Column("payload", pg.JSONB(), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.create_index("ix_reading_operations_user_sequence", "reading_operations", ["user_id", "sequence"])
    op.create_index("ix_reading_operations_user_book", "reading_operations", ["user_id", "book_id"])
    op.create_index("ix_reading_operations_book_received", "reading_operations", ["book_id", "received_at"])
    op.execute("""DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pdl_app') THEN
            REVOKE UPDATE, DELETE, TRUNCATE ON reading_operations FROM pdl_app;
        END IF;
    END $$;""")

def downgrade():
    for table in ("reading_operations", "saved_books", "book_engagement_totals", "daily_activity_totals", "book_engagement", "daily_activity", "books", "categories"):
        op.drop_table(table)
