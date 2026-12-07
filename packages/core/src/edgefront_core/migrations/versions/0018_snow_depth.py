"""v3 Phase 15 UI: the CLI's snow depth (whole inches on the ground; T = trace).

CLI reports stored in the last 40 days get the value from their raw text, so this month's
snowfall table is complete right after the deploy.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-07
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_DEPTH = re.compile(r"^\s+SNOW DEPTH\s+(\d+R?|T|MM)(?:\s|$)", re.MULTILINE)


def depth(raw: str) -> tuple[int | None, bool]:
    m = _DEPTH.search(raw or "")
    if m is None:
        return None, False
    val = m.group(1).rstrip("R")
    return (int(val) if val.isdigit() else None), val == "T"


def upgrade() -> None:
    with op.batch_alter_table("cli_products") as b:
        b.add_column(sa.Column("snow_depth_in", sa.Integer(), nullable=True))
        b.add_column(
            sa.Column("snow_depth_trace", sa.Boolean(), nullable=False, server_default=sa.false())
        )
    bind = op.get_bind()
    cli = sa.table(
        "cli_products",
        sa.column("id", sa.BigInteger),
        sa.column("raw_text", sa.Text),
        sa.column("issued_at", sa.DateTime(timezone=True)),
        sa.column("snow_depth_in", sa.Integer),
        sa.column("snow_depth_trace", sa.Boolean),
    )
    since = datetime.now(UTC) - timedelta(days=40)
    for rid, raw in bind.execute(
        sa.select(cli.c.id, cli.c.raw_text).where(cli.c.issued_at >= since)
    ).all():
        val, trace = depth(raw)
        if val is not None or trace:
            bind.execute(
                cli.update()
                .where(cli.c.id == rid)
                .values(snow_depth_in=val, snow_depth_trace=trace)
            )


def downgrade() -> None:
    with op.batch_alter_table("cli_products") as b:
        b.drop_column("snow_depth_trace")
        b.drop_column("snow_depth_in")
