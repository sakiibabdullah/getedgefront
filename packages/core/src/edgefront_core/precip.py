"""v3 Phase 15: precipitation today so far and month to date. Pure functions.

- Today so far: the sum of the hourly precipitation groups (RMK Pxxxx) of the routine METARs in
  the climate day. SPECIs are left out (their group repeats part of the same hour). An hourly
  report covers the hour before it, so the first one of the day also covers a few minutes of the
  day before: the official daily total is the CLI's.
- Month to date: our sum of the CLI finals of the month's days so far, next to the CLI's own
  "MONTH TO DATE" for the same last day. They should match (CONTEXT_v3 Phase 15 "Done when").
- Trace (NWS): "T" is less than 0.01 in. It counts as 0 in every total; a total of 0 with any
  trace is shown as "T".
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

TRACE_RULE = (
    "T (trace) means less than 0.01 in. It counts as 0 in totals; a total of 0 that includes a "
    "trace is shown as T (NWS practice)."
)


@dataclass(frozen=True)
class Amount:
    inches: Decimal | None  # None: missing
    trace: bool = False

    @property
    def shown(self) -> str:
        if self.inches is None:
            return "missing"
        if self.inches == 0 and self.trace:
            return "T"
        return f"{self.inches:.2f}"


def add(amounts: Iterable[Amount]) -> Amount:
    total, trace, any_value = Decimal(0), False, False
    for a in amounts:
        if a.inches is None:
            continue
        any_value = True
        total += a.inches
        trace = trace or a.trace
    return Amount(total if any_value else None, trace and total == 0)


@dataclass(frozen=True)
class HourlyGroup:
    observed_at: datetime
    report_type: str  # METAR | SPECI
    inches: Decimal | None
    trace: bool
    sensor_out: bool = False  # RMK PNO: the precipitation sensor is not operating


@dataclass
class TodaySoFar:
    amount: Amount
    reports: int  # routine METARs in the day so far
    with_group: int  # of those, how many carried a precipitation group
    last_at: datetime | None


def today_so_far(groups: Iterable[HourlyGroup], start: datetime, now: datetime) -> TodaySoFar:
    routine = sorted(
        (g for g in groups if g.report_type == "METAR" and start <= g.observed_at <= now),
        key=lambda g: g.observed_at,
    )
    with_group = [g for g in routine if g.inches is not None]
    if any(g.sensor_out for g in routine):
        amount = Amount(None)  # PNO: an unknown amount, never a 0
    elif with_group:
        amount = add(Amount(g.inches, g.trace) for g in with_group)
    else:  # no group at all: an AO2 station reports none when it has not rained
        amount = Amount(Decimal(0) if routine else None)
    return TodaySoFar(
        amount, len(routine), len(with_group), routine[-1].observed_at if routine else None
    )


@dataclass
class MonthToDate:
    ours: Amount  # sum of the CLI finals we have for day 1 .. through
    through: date | None  # the last day with a CLI final
    days_counted: int
    days_missing: list[date] = field(default_factory=list)
    cli: Amount | None = None  # the CLI's own month to date for `through`
    matches: bool | None = None  # None: nothing to compare


def month_to_date(
    finals: dict[date, Amount], cli_mtd: dict[date, Amount], today: date
) -> MonthToDate:
    """`finals`: CLI final daily amounts by date; `cli_mtd`: the CLI final's month to date."""
    days = sorted(
        d for d in finals if d.year == today.year and d.month == today.month and d < today
    )
    if not days:
        return MonthToDate(Amount(None), None, 0)
    through = days[-1]
    want = [date(today.year, today.month, k) for k in range(1, through.day + 1)]
    missing = [d for d in want if d not in finals or finals[d].inches is None]
    ours = add(finals[d] for d in want if d in finals)
    cli = cli_mtd.get(through)
    matches = None
    if cli is not None and cli.inches is not None and ours.inches is not None and not missing:
        matches = cli.inches == ours.inches and (cli.inches != 0 or cli.trace == ours.trace)
    return MonthToDate(ours, through, len(want) - len(missing), missing, cli, matches)
