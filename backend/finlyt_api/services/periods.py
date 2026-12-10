"""Salary months: my month runs from the day my salary comes in, not from the 1st.

My salary lands on the last or second-last day of a month and pays for the next one, so what I
buy that evening belongs to the new month. When I log the day it came in (a `PayDay`), the month
it pays for starts that day and the one before ends the day before. A month with no salary day
logged starts on its 1st, as it always did, so nothing changes for someone who never logs one,
and a month is never left without a start.

A month keeps its calendar name and key (the 1st of it): December is the month the salary of
30 November pays for. Budgets and planned items are stored under that key.

A salary day on or after the 16th starts the next calendar month; one before that starts the
month it is in (a late salary, on the 2nd).
"""

from __future__ import annotations

import calendar
import re
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import PayDay

SWITCH_DAY = 16
# Finlyt asks whether the salary has come on the last days of a month and the first of the next.
ASK_LAST_DAYS = 2
ASK_FIRST_DAYS = 5


def month_start(day: date) -> date:
    return day.replace(day=1)


def month_end(day: date) -> date:
    return day.replace(day=calendar.monthrange(day.year, day.month)[1])


def next_month(key: date) -> date:
    return month_start(month_end(key) + timedelta(days=1))


def previous_month(key: date) -> date:
    return month_start(month_start(key) - timedelta(days=1))


def month_for(day: date) -> date:
    """The month a salary that came in on `day` pays for."""
    return next_month(day) if day.day >= SWITCH_DAY else month_start(day)


@dataclass(frozen=True)
class Period:
    key: date  # the 1st of the month it's named after
    start: date
    end: date
    salary: bool  # it starts on a salary day I logged, not on the 1st

    @property
    def label(self) -> str:
        return self.key.strftime("%B")

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1

    def json(self) -> dict[str, Any]:
        return {
            "month": self.key.isoformat()[:7],
            "label": self.label,
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "salary": self.salary,
        }


Starts = dict[date, date]


def starts(s: Session, user_id: int) -> Starts:
    """Each month's salary day, for the months that have one."""
    return dict(s.execute(select(PayDay.month, PayDay.day).where(PayDay.user_id == user_id)).all())


def _start(known: Starts, key: date) -> date:
    return known.get(key, key)


def period_for(s: Session, user_id: int, key: date, known: Starts | None = None) -> Period:
    """The month named after `key`'s calendar month."""
    known = starts(s, user_id) if known is None else known
    key = month_start(key)
    return Period(key=key, start=_start(known, key), end=_start(known, next_month(key)) - timedelta(days=1), salary=key in known)


def period_of(s: Session, user_id: int, day: date, known: Starts | None = None) -> Period:
    """The month `day` is in."""
    known = starts(s, user_id) if known is None else known
    key = month_start(day)
    # A month starts between the 16th before it and its 15th, so the day is in its own calendar
    # month, the one after (the salary has come) or the one before (it's late).
    for candidate in (next_month(key), key, previous_month(key)):
        if _start(known, candidate) <= day:
            return period_for(s, user_id, candidate, known)
    raise AssertionError("a day is always in a month")  # the month before starts by its 15th


def previous(s: Session, user_id: int, period: Period, known: Starts | None = None) -> Period:
    return period_for(s, user_id, previous_month(period.key), known)


# ── Logging the salary day ───────────────────────────────────────────────────


def set_pay_day(s: Session, user_id: int, day: date, today: date) -> PayDay:
    """My salary came in on `day`: the month it pays for starts then. Saying it again for the
    same month moves that month's start."""
    if day > today:
        raise ApiError(422, "future_day", "That day hasn't come yet. Tell Finlyt once the salary is in.")
    key = month_for(day)
    row = s.scalar(select(PayDay).where(PayDay.user_id == user_id, PayDay.month == key))
    if row is None:
        row = PayDay(user_id=user_id, month=key, day=day)
        s.add(row)
    row.day = day
    s.flush()
    return row


def clear_pay_day(s: Session, user_id: int, key: date) -> None:
    """That month goes back to starting on its 1st."""
    s.execute(delete(PayDay).where(PayDay.user_id == user_id, PayDay.month == month_start(key)))
    s.flush()


def _ask(known: Starts, today: date) -> dict[str, Any] | None:
    """Whether to ask if the salary has come: only for someone who logs salary days, around the
    turn of the month, while the coming (or just started) month has no salary day yet."""
    if not known:
        return None
    last = month_end(today).day
    if today.day > last - ASK_LAST_DAYS:
        key = next_month(today)
    elif today.day <= ASK_FIRST_DAYS:
        key = month_start(today)
    else:
        return None
    if key in known:
        return None
    return {"month": key.isoformat()[:7], "label": key.strftime("%B")}


def summary(s: Session, user_id: int, today: date) -> dict[str, Any]:
    known = starts(s, user_id)
    current = period_of(s, user_id, today, known)
    return {
        "on": bool(known),
        "today": today.isoformat(),
        "current": current.json(),
        "ask": _ask(known, today),
        # Newest first: the months I've logged a salary day for.
        "pay_days": [
            {**period_for(s, user_id, key, known).json(), "day": day.isoformat()}
            for key, day in sorted(known.items(), reverse=True)[:24]
        ],
    }


# ── "got my salary" typed in the box ─────────────────────────────────────────

_SALARY = re.compile(r"\b(salary|sallary|salery|pay ?check|paycheque)\b", re.I)
_CAME = re.compile(
    r"\b(got|get|gets|received|recieved|recived|credited|came|come|arrived|landed|deposited|aa gayi|aa gaya|aayi|aaya|mil gayi|mil gaya|mili|mila)\b",
    re.I,
)
_SPENDING = re.compile(r"\b(spent|paid|bought|from|emi|owe|owes|lent|gave|give)\b", re.I)


def salary_note(text: str, today: date) -> dict[str, Any] | None:
    """A short note that only says the salary came in ("got my salary", "salary credited
    yesterday"). Nothing is saved from it: the app asks which day before starting the month.
    Anything that also talks about spending is left to the usual reader."""
    words = " ".join(text.split())
    if not words or len(words) > 60 or not _SALARY.search(words) or not _CAME.search(words):
        return None
    if _SPENDING.search(words):
        return None
    day = today - timedelta(days=1) if re.search(r"\b(yesterday|kal)\b", words, re.I) else today
    key = month_for(day)
    return {"day": day.isoformat(), "month": key.isoformat()[:7], "label": key.strftime("%B")}
