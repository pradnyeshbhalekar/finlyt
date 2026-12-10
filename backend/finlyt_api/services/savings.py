"""The money I have saved, as a running count.

It starts from what I say I already have. After that Finlyt never assumes money was saved: when
a new month starts it asks what went to savings from the month before (showing what that month
left: income minus spending), and I can add or take out money by hand any time. The total is
the sum of the entries, and it can't go below zero.
"""

from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import Expense, SavingsEntry
from ..timeutil import ist_day_bounds
from . import memory, periods

KIND_LABEL = {"start": "Already saved", "month": "Saved", "add": "Added", "take_out": "Taken out"}


def total(s: Session, user_id: int) -> int:
    return int(s.scalar(select(func.coalesce(func.sum(SavingsEntry.amount_paise), 0)).where(SavingsEntry.user_id == user_id)) or 0)


def _entries(s: Session, user_id: int) -> list[SavingsEntry]:
    return list(
        s.scalars(
            select(SavingsEntry)
            .where(SavingsEntry.user_id == user_id)
            .order_by(SavingsEntry.happened_on.desc(), SavingsEntry.id.desc())
        )
    )


def entry_json(e: SavingsEntry) -> dict[str, Any]:
    label = KIND_LABEL[e.kind]
    if e.kind == "month" and e.month is not None:
        label = f"Saved from {e.month.strftime('%B')}" if e.amount_paise else f"Nothing saved from {e.month.strftime('%B')}"
    return {
        "id": e.id,
        "kind": e.kind,
        "label": label,
        "amount_paise": e.amount_paise,
        "month": e.month.isoformat()[:7] if e.month else None,
        "note": e.note,
        "day": e.happened_on.isoformat(),
    }


def _spent(s: Session, user_id: int, period: periods.Period) -> tuple[int, int]:
    lo, hi = ist_day_bounds(period.start, period.end)
    paise, count = s.execute(
        select(func.coalesce(func.sum(Expense.my_share_paise), 0), func.count(Expense.id)).where(
            Expense.user_id == user_id, Expense.occurred_at >= lo, Expense.occurred_at < hi
        )
    ).one()
    return int(paise), int(count)


def _ask(s: Session, user_id: int, today: date, rows: list[SavingsEntry]) -> dict[str, Any] | None:
    """The month that just ended, if I count my savings, logged something in it, and haven't yet
    said what it saved. What it left (income minus spending) is shown, never assumed."""
    if not any(e.kind == "start" for e in rows):
        return None
    known = periods.starts(s, user_id)
    last = periods.previous(s, user_id, periods.period_of(s, user_id, today, known), known)
    if any(e.kind == "month" and e.month == last.key for e in rows):
        return None
    spent, count = _spent(s, user_id, last)
    if not count:
        return None
    income = memory.income(s, user_id)
    return {
        "month": last.key.isoformat()[:7],
        "label": last.label,
        "income_paise": income,
        "spent_paise": spent,
        "left_paise": max(income - spent, 0) if income is not None else None,
    }


def summary(s: Session, user_id: int, today: date) -> dict[str, Any]:
    rows = _entries(s, user_id)
    return {
        "total_paise": sum(e.amount_paise for e in rows),
        # I've said what I already had, so Finlyt counts from there (and asks each month).
        "started": any(e.kind == "start" for e in rows),
        "ask": _ask(s, user_id, today, rows),
        "entries": [entry_json(e) for e in rows[:100]],
    }


def _check_total(s: Session, user_id: int) -> None:
    s.flush()
    if total(s, user_id) < 0:
        raise ApiError(422, "below_zero", "That would take your savings below zero.")


def set_start(s: Session, user_id: int, amount_paise: int, today: date) -> SavingsEntry:
    """What I already had saved when I told Finlyt. Saying it again changes it."""
    row = s.scalar(select(SavingsEntry).where(SavingsEntry.user_id == user_id, SavingsEntry.kind == "start"))
    if row is None:
        row = SavingsEntry(user_id=user_id, kind="start", amount_paise=amount_paise, happened_on=today)
        s.add(row)
    row.amount_paise = amount_paise
    _check_total(s, user_id)
    return row


def answer_month(s: Session, user_id: int, key: date, amount_paise: int, today: date) -> SavingsEntry:
    """What went to savings from that month (0: nothing did). Answering again changes it."""
    key = periods.month_start(key)
    if key >= periods.period_of(s, user_id, today).key:
        raise ApiError(422, "month_not_over", "That month isn't over yet.")
    row = s.scalar(select(SavingsEntry).where(SavingsEntry.user_id == user_id, SavingsEntry.month == key))
    if row is None:
        row = SavingsEntry(user_id=user_id, kind="month", month=key, amount_paise=amount_paise, happened_on=today)
        s.add(row)
    row.amount_paise = amount_paise
    _check_total(s, user_id)
    return row


def move(s: Session, user_id: int, amount_paise: int, note: str | None, today: date) -> SavingsEntry:
    """Money added (positive) or taken out (negative) by hand."""
    if amount_paise == 0:
        raise ApiError(422, "no_amount", "Say how much.")
    row = SavingsEntry(
        user_id=user_id,
        kind="add" if amount_paise > 0 else "take_out",
        amount_paise=amount_paise,
        note=(note or "").strip()[:200] or None,
        happened_on=today,
    )
    s.add(row)
    _check_total(s, user_id)
    return row


def get_entry(s: Session, user_id: int, entry_id: int) -> SavingsEntry:
    row = s.get(SavingsEntry, entry_id)
    if row is None or row.user_id != user_id:
        raise ApiError(404, "not_found", "That isn't in your savings any more.")
    return row


def change_entry(s: Session, user_id: int, row: SavingsEntry, changes: dict[str, Any]) -> None:
    """The amount (as it's shown: a take-out stays a take-out) and the note."""
    if changes.get("amount_paise") is not None:
        amount = abs(changes["amount_paise"])
        if amount == 0 and row.kind in ("add", "take_out"):
            raise ApiError(422, "no_amount", "Say how much, or remove it.")
        row.amount_paise = -amount if row.kind == "take_out" else amount
    if "note" in changes:
        row.note = (changes["note"] or "").strip()[:200] or None
    _check_total(s, user_id)


def delete_entry(s: Session, user_id: int, row: SavingsEntry) -> None:
    """Removing the month's answer means Finlyt asks about that month again."""
    s.delete(row)
    _check_total(s, user_id)


def context(s: Session, user_id: int) -> str | None:
    rows = _entries(s, user_id)
    if not rows:
        return None
    from ..money import rupees

    return f"- Money I have saved in total (I keep this count in Finlyt): {rupees(sum(e.amount_paise for e in rows))}."
