"""Monthly things: what's paid every month, like a phone recharge, Spotify or YouTube Premium.

Each month they're set aside from the budget first (`planning.MonthNumbers.monthly_left`), and an
entry whose description has one of a thing's words is that thing: it never counts against a day's
limit or the week's. Everyone's list is their own: I add them myself, and Finlyt spots entries that
repeat about a month apart and asks once ("Is Spotify ₹119 a monthly thing?"). A "no" is kept
(`status = declined`) so it isn't asked again. Nothing is added without my yes.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import Category, Expense, MonthlyThing
from ..timeutil import IST, ist_day_bounds

# Words that don't say which thing it is.
GENERIC = {
    "premium", "plan", "monthly", "month", "bill", "bills", "subscription", "sub", "the", "and", "for",
    "pack", "payment", "paid", "pay", "renewal", "auto", "debit", "upi", "to", "my", "of",
}  # fmt: skip
# Repeats: every gap between two entries this many days apart, within the last LOOKBACK days.
GAP = (24, 38)
LOOKBACK = 100


def words_for(name: str) -> list[str]:
    """The words that spot it in an entry: "YouTube Premium" → ["youtube"]."""
    tokens = [t for t in re.findall(r"[a-z]+", name.lower()) if len(t) >= 3 and t not in GENERIC]
    return tokens[:4] or [name.lower().strip()[:40]]


def matches(description: str | None, words: list[str]) -> bool:
    text = (description or "").lower()
    return any(re.search(rf"\b{re.escape(w.lower())}\b", text) for w in words if w.strip())


def match(things: list[MonthlyThing], description: str | None) -> MonthlyThing | None:
    return next((t for t in things if matches(description, t.words)), None)


def active(s: Session, user_id: int) -> list[MonthlyThing]:
    return list(
        s.scalars(select(MonthlyThing).where(MonthlyThing.user_id == user_id, MonthlyThing.status == "on").order_by(MonthlyThing.id))
    )


def _get(s: Session, user_id: int, thing_id: int) -> MonthlyThing:
    thing = s.scalar(select(MonthlyThing).where(MonthlyThing.id == thing_id, MonthlyThing.user_id == user_id))
    if thing is None or thing.status == "declined":
        raise ApiError(404, "not_found", "That monthly thing isn't there any more")
    return thing


def _check_category(s: Session, user_id: int, category_id: int | None) -> None:
    if category_id is not None and s.scalar(select(Category.id).where(Category.id == category_id, Category.user_id == user_id)) is None:
        raise ApiError(422, "unknown_category", "That category doesn't exist")


def _clean_words(words: list[str] | None, name: str) -> list[str]:
    cleaned = [" ".join(w.lower().split())[:40] for w in (words or []) if w.strip()]
    return list(dict.fromkeys(cleaned))[:8] or words_for(name)


def add(s: Session, user_id: int, data: dict[str, Any]) -> MonthlyThing:
    name = " ".join(data["name"].split())
    _check_category(s, user_id, data.get("category_id"))
    # Said "no" to it before: saying yes now turns that row on.
    thing = s.scalar(select(MonthlyThing).where(MonthlyThing.user_id == user_id, MonthlyThing.status == "declined", MonthlyThing.name.ilike(name)))
    if thing is None:
        thing = MonthlyThing(user_id=user_id, name=name)
        s.add(thing)
    thing.name = name
    thing.amount_paise = data["amount_paise"]
    thing.words = _clean_words(data.get("words"), name)
    thing.category_id = data.get("category_id")
    thing.day = data.get("day")
    thing.status = "on"
    s.flush()
    return thing


def change(s: Session, user_id: int, thing_id: int, patch: dict[str, Any]) -> MonthlyThing:
    thing = _get(s, user_id, thing_id)
    if "name" in patch and patch["name"]:
        thing.name = " ".join(patch["name"].split())
    if "amount_paise" in patch and patch["amount_paise"]:
        thing.amount_paise = patch["amount_paise"]
    if "words" in patch:
        thing.words = _clean_words(patch["words"], thing.name)
    if "category_id" in patch:
        _check_category(s, user_id, patch["category_id"])
        thing.category_id = patch["category_id"]
    if "day" in patch:
        thing.day = patch["day"]
    if "on" in patch and patch["on"] is not None:
        thing.status = "on" if patch["on"] else "off"
    s.flush()
    return thing


def remove(s: Session, user_id: int, thing_id: int) -> None:
    s.delete(_get(s, user_id, thing_id))
    s.flush()


def decline(s: Session, user_id: int, name: str, amount_paise: int, words: list[str] | None) -> None:
    """"No, it isn't a monthly thing": kept so the same repeat isn't asked about again."""
    name = " ".join(name.split())
    s.add(MonthlyThing(user_id=user_id, name=name, amount_paise=max(amount_paise, 1), words=_clean_words(words, name), status="declined"))
    s.flush()


def suggestion(s: Session, user_id: int, today: date) -> dict[str, Any] | None:
    """An entry that repeats about a month apart and isn't a monthly thing yet (or declined)."""
    known = list(s.scalars(select(MonthlyThing).where(MonthlyThing.user_id == user_id)))
    lo, hi = ist_day_bounds(today - timedelta(days=LOOKBACK), today)
    groups: dict[str, list[tuple[date, int, str, int | None]]] = defaultdict(list)
    for at, description, share, category_id in s.execute(
        select(Expense.occurred_at, Expense.description, Expense.my_share_paise, Expense.category_id)
        .where(Expense.user_id == user_id, Expense.occurred_at >= lo, Expense.occurred_at < hi, Expense.trip_id.is_(None))
        .order_by(Expense.occurred_at)
    ):
        key = " ".join(re.findall(r"[a-z]+", (description or "").lower()))
        if key and share > 0:
            groups[key].append((at.astimezone(IST).date(), share, description, category_id))
    found = []
    for rows in groups.values():
        if len(rows) < 2:
            continue
        gaps = [(b[0] - a[0]).days for a, b in zip(rows, rows[1:])]
        if not all(GAP[0] <= g <= GAP[1] for g in gaps):
            continue
        amounts = [r[1] for r in rows]
        if max(amounts) > min(amounts) * 1.15:
            continue  # not the same amount each time
        last = rows[-1]
        if any(matches(last[2], t.words) or t.name.lower() == last[2].lower() for t in known):
            continue
        found.append((last[0], last))
    if not found:
        return None
    _, (day, share, description, category_id) = max(found, key=lambda f: f[0])
    name = description.strip()[:80]
    return {"name": name, "amount_paise": share, "words": words_for(name), "category_id": category_id, "day": day.day, "last_on": day.isoformat()}


def thing_json(t: MonthlyThing, paid: int) -> dict[str, Any]:
    return {
        "id": t.id,
        "name": t.name,
        "amount_paise": t.amount_paise,
        "words": t.words,
        "category_id": t.category_id,
        "day": t.day,
        "on": t.status == "on",
        # Paid this month (entries that matched it), and what's still set aside for it.
        "paid_paise": paid,
        "left_paise": max(t.amount_paise - paid, 0) if t.status == "on" else 0,
    }


def overview(s: Session, user_id: int, today: date) -> dict[str, Any]:
    from . import planning

    n = planning.load_month(s, user_id, today)
    rows = list(
        s.scalars(
            select(MonthlyThing).where(MonthlyThing.user_id == user_id, MonthlyThing.status != "declined").order_by(MonthlyThing.id)
        )
    )
    items = [thing_json(t, n.monthly_paid.get(t.id, 0)) for t in rows]
    return {
        "items": items,
        "total_paise": sum(i["amount_paise"] for i in items if i["on"]),
        "left_paise": sum(i["left_paise"] for i in items),
        "ask": suggestion(s, user_id, today),
    }
