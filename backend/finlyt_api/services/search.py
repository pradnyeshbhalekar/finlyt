"""Searching History: one box, by whatever I remember. "119" finds amounts, "rahul" a person, "spotify"
or "food" what it was or its category, "12 dec", "yesterday", "monday" or "december" a day or month,
and they mix ("food 120 dec"). Every part has to match. Entries and money I owe are searched."""

from __future__ import annotations

import calendar
import re
from datetime import date, timedelta
from typing import Any

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..models import Account, Category, Debt, Due, Expense, ExpensePayment, Person
from ..serializers import expense_json
from ..timeutil import ist_day_bounds, to_ist_iso
from .debts import debt_json
from .expenses import expense_query

LIMIT = 100
MONTHS = {name.lower(): i for i, name in enumerate(calendar.month_name) if name} | {
    name.lower(): i for i, name in enumerate(calendar.month_abbr) if name
} | {"sept": 9}
WEEKDAYS = {name.lower(): i for i, name in enumerate(calendar.day_name)} | {
    name.lower(): i for i, name in enumerate(calendar.day_abbr)
} | {"tues": 1, "thur": 3, "thurs": 3}
AMOUNT = re.compile(r"^(?:₹|rs\.?)?(\d+(?:\.\d{1,2})?)(?:/-)?$")


class Query:
    def __init__(self) -> None:
        self.amounts: list[int] = []
        self.days: list[tuple[date, date]] = []  # each a range; any of them
        self.weekday: int | None = None
        self.words: list[str] = []

    def json(self) -> dict[str, Any]:
        return {
            "amounts_paise": self.amounts,
            "days": [[a.isoformat(), b.isoformat()] for a, b in self.days],
            "weekday": calendar.day_name[self.weekday] if self.weekday is not None else None,
            "words": self.words,
        }


def _last(month: int, day: int | None, today: date) -> tuple[date, date] | None:
    """That day (or month) the last time it came round, not in the future."""
    year = today.year
    for y in (year, year - 1):
        try:
            if day is None:
                first = date(y, month, 1)
                end = date(y, month, calendar.monthrange(y, month)[1])
                if first <= today:
                    return first, min(end, today)
            else:
                d = date(y, month, day)
                if d <= today:
                    return d, d
        except ValueError:
            return None
    return None


def parse(text: str, today: date) -> Query:
    q = Query()
    tokens = [t for t in re.split(r"[\s,]+", text.lower().strip()) if t]
    used = [False] * len(tokens)
    for i, t in enumerate(tokens):
        if used[i]:
            continue
        if t in ("today", "aaj"):
            q.days.append((today, today))
        elif t in ("yesterday", "kal"):
            d = today - timedelta(days=1)
            q.days.append((d, d))
        elif t in WEEKDAYS:
            q.weekday = WEEKDAYS[t]
        elif re.fullmatch(r"\d{4}-\d{2}-\d{2}", t):
            try:
                d = date.fromisoformat(t)
                q.days.append((d, d))
            except ValueError:
                q.words.append(t)
        elif m := re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?", t):
            day, month, year = int(m.group(1)), int(m.group(2)), m.group(3)
            try:
                if year:
                    y = int(year) + (2000 if len(year) == 2 else 0)
                    d = date(y, month, day)
                    q.days.append((d, d))
                elif (r := _last(month, day, today)) is not None:
                    q.days.append(r)
            except ValueError:
                q.words.append(t)
        elif t in MONTHS:
            month = MONTHS[t]
            # A day number next to it ("12 dec", "dec 12", "12th dec") is the day.
            day = None
            for j in (i - 1, i + 1):
                if 0 <= j < len(tokens) and not used[j]:
                    n = re.fullmatch(r"(\d{1,2})(?:st|nd|rd|th)?", tokens[j])
                    if n and 1 <= int(n.group(1)) <= 31:
                        day = int(n.group(1))
                        used[j] = True
                        break
            r = _last(month, day, today)
            if r is not None:
                q.days.append(r)
        else:
            continue
        used[i] = True
    for i, t in enumerate(tokens):
        if used[i]:
            continue
        m = AMOUNT.fullmatch(t)
        if m:
            q.amounts.append(round(float(m.group(1)) * 100))
        elif len(t) >= 2:
            q.words.append(t)
    return q


def _expense_filters(user_id: int, q: Query) -> list:
    conds: list = []
    if q.amounts:
        conds.append(
            or_(
                Expense.total_paise.in_(q.amounts),
                Expense.my_share_paise.in_(q.amounts),
                exists().where(ExpensePayment.expense_id == Expense.id, ExpensePayment.amount_paise.in_(q.amounts)),
                exists().where(Due.expense_id == Expense.id, Due.amount_paise.in_(q.amounts)),
            )
        )
    if q.days:
        conds.append(or_(*[and_(Expense.occurred_at >= lo, Expense.occurred_at < hi) for lo, hi in (ist_day_bounds(a, b) for a, b in q.days)]))
    if q.weekday is not None:
        # Postgres: 1 Monday … 7 Sunday, on the day in India.
        conds.append(func.extract("isodow", func.timezone("Asia/Kolkata", Expense.occurred_at)) == q.weekday + 1)
    for w in q.words:
        like = f"%{w}%"
        conds.append(
            or_(
                Expense.description.ilike(like),
                Expense.note_raw.ilike(like),
                exists().where(Category.id == Expense.category_id, Category.name.ilike(like)),
                exists().where(
                    ExpensePayment.expense_id == Expense.id, Account.id == ExpensePayment.account_id, Account.name.ilike(like)
                ),
                exists().where(Due.expense_id == Expense.id, Person.id == Due.person_id, Person.name.ilike(like)),
            )
        )
    return conds


def _debt_filters(q: Query) -> list:
    conds: list = []
    if q.amounts:
        conds.append(Debt.amount_paise.in_(q.amounts))
    if q.days:
        conds.append(or_(*[and_(Debt.occurred_at >= lo, Debt.occurred_at < hi) for lo, hi in (ist_day_bounds(a, b) for a, b in q.days)]))
    if q.weekday is not None:
        conds.append(func.extract("isodow", func.timezone("Asia/Kolkata", Debt.occurred_at)) == q.weekday + 1)
    for w in q.words:
        like = f"%{w}%"
        conds.append(
            or_(
                Debt.description.ilike(like),
                Debt.note_raw.ilike(like),
                exists().where(Person.id == Debt.person_id, Person.name.ilike(like)),
                exists().where(Category.id == Debt.category_id, Category.name.ilike(like)),
            )
        )
    return conds


def search(s: Session, user_id: int, text: str, today: date) -> dict[str, Any]:
    q = parse(text, today)
    if not (q.amounts or q.days or q.weekday is not None or q.words):
        return {"items": [], "query": q.json(), "total_paise": 0}
    items: list[tuple[Any, dict[str, Any]]] = []
    spent = 0
    for e in s.scalars(expense_query(user_id).where(*_expense_filters(user_id, q)).order_by(Expense.occurred_at.desc()).limit(LIMIT)):
        items.append((e.occurred_at, {"type": "expense", "expense": expense_json(e)}))
        spent += e.my_share_paise
    for d in s.scalars(
        select(Debt).where(Debt.user_id == user_id, *_debt_filters(q)).options(selectinload(Debt.person)).order_by(Debt.occurred_at.desc()).limit(LIMIT)
    ):
        row = debt_json(d)
        del row["at"]
        items.append((d.occurred_at, row))
    items.sort(key=lambda pair: pair[0], reverse=True)
    page = items[:LIMIT]
    return {
        "items": [{**item, "at": to_ist_iso(at)} for at, item in page],
        "query": q.json(),
        # My share of the entries found, so "food dec" says what food came to in December.
        "total_paise": spent,
        "more": len(items) > LIMIT,
    }
