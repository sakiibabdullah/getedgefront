"""v3 Phase 17: annual renewal notices (Florida Stat. 501.165(2)(b)).

`billing.renewal_notices` records, per subscription and billing period, that the renewal notice
email was claimed and sent, so each annual renewal gets exactly one notice even if the daily job
runs twice or on two machines at once. Owned by the Next.js app (no SQLAlchemy model), like the
rest of `billing`. A deleted account takes its rows with it.

- `claimed_at`: the job took this renewal (insert first, then send; a failed send deletes the row
  so the next run tries again).
- `sent_at`: the email was handed to Resend.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-07
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _pg() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _ts() -> sa.types.TypeEngine[Any]:
    return sa.Text().with_variant(postgresql.TIMESTAMP(timezone=True), "postgresql")


def upgrade() -> None:
    pg = _pg()
    op.create_table(
        "renewal_notices",
        sa.Column("stripe_subscription_id", sa.Text(), primary_key=True),
        # the end of the period that renews (ISO text on SQLite), one notice per renewal
        sa.Column("period_end", _ts(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Text(),
            sa.ForeignKey("auth.user.id" if pg else "user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("claimed_at", _ts(), nullable=False),
        sa.Column("sent_at", _ts(), nullable=True),
        schema="billing" if pg else None,
    )


def downgrade() -> None:
    op.drop_table("renewal_notices", schema="billing" if _pg() else None)
