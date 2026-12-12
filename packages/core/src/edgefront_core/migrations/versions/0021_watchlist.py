"""v4 Part A: the Premium watchlist (owner 2026-12-12, design design/v4/Watchlist.dc.html).

Owned by the Next.js app (no SQLAlchemy model), like `auth`, `billing` and `pro`. Postgres: schema
`watch`; SQLite (local dev/tests only): the main database. A deleted account takes its rows with
it; a station removed from the registry takes its rows too.

- `watchlist_items`: one row per station on a user's list, `position` 0..n-1 (the order shown).
  At most WATCHLIST_MAX (12) per user, enforced by the web app's routes; one row per
  (user, station).

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-12
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _pg() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _ts() -> sa.types.TypeEngine[Any]:
    return sa.Text().with_variant(postgresql.TIMESTAMP(timezone=True), "postgresql")


def upgrade() -> None:
    pg = _pg()
    schema = "watch" if pg else None
    if pg:
        op.execute(sa.text('CREATE SCHEMA IF NOT EXISTS "watch"'))
    op.create_table(
        "watchlist_items",
        sa.Column("id", sa.Text(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Text(),
            sa.ForeignKey("auth.user.id" if pg else "user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "station_id",
            sa.String(8),
            sa.ForeignKey("public.stations.id" if pg else "stations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", _ts(), nullable=False),
        sa.UniqueConstraint("user_id", "station_id", name="watchlist_items_user_station_key"),
        schema=schema,
    )
    op.create_index("watchlist_items_user_idx", "watchlist_items", ["user_id"], schema=schema)


def downgrade() -> None:
    pg = _pg()
    schema = "watch" if pg else None
    op.drop_index("watchlist_items_user_idx", table_name="watchlist_items", schema=schema)
    op.drop_table("watchlist_items", schema=schema)
    if pg:
        op.execute(sa.text('DROP SCHEMA IF EXISTS "watch"'))
