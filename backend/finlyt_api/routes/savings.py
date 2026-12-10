"""The money I have saved: a running count (services/savings.py)."""

from __future__ import annotations

from datetime import date

from flask import Blueprint
from pydantic import Field

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..schemas import _In
from ..services import savings
from ..timeutil import today_ist
from ..validation import parse_body

bp = Blueprint("savings", __name__)

MAX = 100_000_000_00  # ₹100 crore


class AmountIn(_In):
    amount_paise: int = Field(ge=0, le=MAX)


class MoveIn(_In):
    """Positive adds, negative takes out."""

    amount_paise: int = Field(ge=-MAX, le=MAX)
    note: str | None = Field(default=None, max_length=200)


class EntryPatch(_In):
    amount_paise: int | None = Field(default=None, ge=0, le=MAX)
    note: str | None = Field(default=None, max_length=200)


def _done(s, user_id: int, status: int = 200):
    s.commit()
    return savings.summary(s, user_id, today_ist()), status


@bp.get("/savings")
def show():
    return savings.summary(get_session(), current_user().id, today_ist())


@bp.put("/savings/start")
def start():
    """What I already have saved. Finlyt counts from there, and asks each month from then on."""
    data = parse_body(AmountIn)
    s, user_id = get_session(), current_user().id
    savings.set_start(s, user_id, data.amount_paise, today_ist())
    return _done(s, user_id)


@bp.post("/savings")
def move():
    data = parse_body(MoveIn)
    s, user_id = get_session(), current_user().id
    savings.move(s, user_id, data.amount_paise, data.note, today_ist())
    return _done(s, user_id, 201)


@bp.put("/savings/month/<month>")
def answer(month: str):
    """What went to savings from that month (YYYY-MM); 0 if nothing did."""
    data = parse_body(AmountIn)
    try:
        year, number = (int(part) for part in month[:7].split("-"))
        key = date(year, number, 1)
    except (ValueError, TypeError) as e:
        raise ApiError(422, "bad_month", f"Months look like 2026-11, not {month!r}") from e
    s, user_id = get_session(), current_user().id
    savings.answer_month(s, user_id, key, data.amount_paise, today_ist())
    return _done(s, user_id)


@bp.patch("/savings/<int:entry_id>")
def change(entry_id: int):
    data = parse_body(EntryPatch)
    s, user_id = get_session(), current_user().id
    savings.change_entry(s, user_id, savings.get_entry(s, user_id, entry_id), {f: getattr(data, f) for f in data.model_fields_set})
    return _done(s, user_id)


@bp.delete("/savings/<int:entry_id>")
def remove(entry_id: int):
    s, user_id = get_session(), current_user().id
    savings.delete_entry(s, user_id, savings.get_entry(s, user_id, entry_id))
    return _done(s, user_id)
