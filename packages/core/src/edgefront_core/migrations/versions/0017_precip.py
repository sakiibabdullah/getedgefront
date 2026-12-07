"""v3 Phase 15: precipitation and snowfall fields.

cli_products: the CLI's month-to-date precipitation and its snowfall table (day and month to
date). metar_reports: the hourly precipitation group (RMK Pxxxx). A trace is 0 with the flag.
Reports already stored from the last 48 hours get the group from their raw text, so "today so
far" is complete right after the deploy (older days come from the CLI).

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-07
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CLI = [
    ("precip_mtd_in", sa.Numeric(6, 2)),
    ("snow_in", sa.Numeric(5, 1)),
    ("snow_mtd_in", sa.Numeric(6, 1)),
]
CLI_FLAGS = ["precip_mtd_trace", "snow_trace", "snow_mtd_trace"]


def upgrade() -> None:
    with op.batch_alter_table("cli_products") as b:
        for name, typ in CLI:
            b.add_column(sa.Column(name, typ, nullable=True))
        for name in CLI_FLAGS:
            b.add_column(sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false()))
    with op.batch_alter_table("metar_reports") as b:
        b.add_column(sa.Column("precip_1h_in", sa.Numeric(5, 2), nullable=True))
        b.add_column(
            sa.Column("precip_1h_trace", sa.Boolean(), nullable=False, server_default=sa.false())
        )
    _backfill_recent()


_P1H = re.compile(r"\bRMK\b.*?\sP(\d{4})(?=\s|$)")


def _backfill_recent() -> None:
    bind = op.get_bind()
    reports = sa.table(
        "metar_reports",
        sa.column("id", sa.BigInteger),
        sa.column("raw_text", sa.Text),
        sa.column("observed_at", sa.DateTime(timezone=True)),
        sa.column("precip_1h_in", sa.Numeric(5, 2)),
        sa.column("precip_1h_trace", sa.Boolean),
    )
    since = datetime.now(UTC) - timedelta(hours=48)
    rows = bind.execute(
        sa.select(reports.c.id, reports.c.raw_text).where(reports.c.observed_at >= since)
    ).all()
    for rid, raw in rows:
        m = _P1H.search(raw or "")
        if m is None:
            continue
        hundredths = int(m.group(1))
        bind.execute(
            reports.update()
            .where(reports.c.id == rid)
            .values(precip_1h_in=Decimal(hundredths) / 100, precip_1h_trace=hundredths == 0)
        )


def downgrade() -> None:
    with op.batch_alter_table("metar_reports") as b:
        b.drop_column("precip_1h_trace")
        b.drop_column("precip_1h_in")
    with op.batch_alter_table("cli_products") as b:
        for name in reversed(CLI_FLAGS):
            b.drop_column(name)
        for name, _ in reversed(CLI):
            b.drop_column(name)
