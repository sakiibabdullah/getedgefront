"""v3 Phase 17 part 2: Pro + API (keys, usage counts, CSV download counts).

Owned by the Next.js app (no SQLAlchemy models), like `auth` and `billing`. Postgres: schema
`pro`; SQLite (local dev/tests only): the main database. A deleted account takes its rows with it.

- `billing.subscriptions.product_id`: the Stripe product of the subscribed price, so Pro + API
  is recognised by product (an old or archived Pro price still counts as Pro).
- `api_keys`: up to 3 active keys per account. Only a SHA-256 hash of the key is stored; the key
  itself is shown once. `prefix` (the first characters) lets the owner tell keys apart. Revoked
  keys are kept (revoked_at set) so their usage history stays.
- `api_usage`: requests per key per UTC day (`day` = YYYY-MM-DD). The monthly limit (50,000 per
  account) is the sum of the month's rows for the account.
- `csv_downloads`: CSV downloads per account per UTC day (limit 50).

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-07
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PRO_TABLES = ("csv_downloads", "api_usage", "api_keys")  # drop order


def _pg() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _ts() -> sa.types.TypeEngine[Any]:
    return sa.Text().with_variant(postgresql.TIMESTAMP(timezone=True), "postgresql")


def upgrade() -> None:
    pg = _pg()
    schema = "pro" if pg else None
    user_ref = "auth.user.id" if pg else "user.id"
    key_ref = "pro.api_keys.id" if pg else "api_keys.id"
    op.add_column(
        "subscriptions",
        sa.Column("product_id", sa.Text(), nullable=True),
        schema="billing" if pg else None,
    )
    if pg:
        op.execute(sa.text('CREATE SCHEMA IF NOT EXISTS "pro"'))

    def user_fk() -> sa.Column[Any]:
        return sa.Column(
            "user_id", sa.Text(), sa.ForeignKey(user_ref, ondelete="CASCADE"), nullable=False
        )

    op.create_table(
        "api_keys",
        sa.Column("id", sa.Text(), primary_key=True),
        user_fk(),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("prefix", sa.Text(), nullable=False),
        sa.Column("secret_hash", sa.Text(), nullable=False, unique=True),
        sa.Column("created_at", _ts(), nullable=False),
        sa.Column("last_used_at", _ts(), nullable=True),
        sa.Column("revoked_at", _ts(), nullable=True),
        schema=schema,
    )
    op.create_index("api_keys_user_id_idx", "api_keys", ["user_id"], schema=schema)
    op.create_table(
        "api_usage",
        sa.Column(
            "key_id",
            sa.Text(),
            sa.ForeignKey(key_ref, ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("day", sa.Text(), primary_key=True),
        user_fk(),
        sa.Column("requests", sa.Integer(), nullable=False, server_default=sa.text("0")),
        schema=schema,
    )
    op.create_index("api_usage_user_day_idx", "api_usage", ["user_id", "day"], schema=schema)
    op.create_table(
        "csv_downloads",
        sa.Column(
            "user_id",
            sa.Text(),
            sa.ForeignKey(user_ref, ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("day", sa.Text(), primary_key=True),
        sa.Column("downloads", sa.Integer(), nullable=False, server_default=sa.text("0")),
        schema=schema,
    )


def downgrade() -> None:
    pg = _pg()
    schema = "pro" if pg else None
    op.drop_index("api_usage_user_day_idx", table_name="api_usage", schema=schema)
    op.drop_index("api_keys_user_id_idx", table_name="api_keys", schema=schema)
    for t in PRO_TABLES:
        op.drop_table(t, schema=schema)
    if pg:
        op.execute(sa.text('DROP SCHEMA IF EXISTS "pro"'))
    with op.batch_alter_table("subscriptions", schema="billing" if pg else None) as b:
        b.drop_column("product_id")
