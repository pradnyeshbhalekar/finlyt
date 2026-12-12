"""Monthly things: recharges and subscriptions, kept off the day limits (services/monthly.py)."""

from __future__ import annotations

from flask import Blueprint
from pydantic import Field

from ..auth import current_user
from ..db import get_session
from ..schemas import _In
from ..services import monthly
from ..timeutil import today_ist
from ..validation import parse_body

bp = Blueprint("monthly", __name__)

MAX = 10_000_000_00  # ₹1 crore


class ThingIn(_In):
    name: str = Field(min_length=1, max_length=80)
    amount_paise: int = Field(gt=0, le=MAX)
    words: list[str] | None = Field(default=None, max_length=8)
    category_id: int | None = None
    day: int | None = Field(default=None, ge=1, le=31)


class ThingPatch(_In):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    amount_paise: int | None = Field(default=None, gt=0, le=MAX)
    words: list[str] | None = Field(default=None, max_length=8)
    category_id: int | None = None
    day: int | None = Field(default=None, ge=1, le=31)
    on: bool | None = None


class AnswerIn(ThingIn):
    """The answer to "Is this a monthly thing?": yes adds it, no stops Finlyt asking."""

    yes: bool


def _done(s, user_id: int, status: int = 200):
    s.commit()
    return monthly.overview(s, user_id, today_ist()), status


@bp.get("/monthly")
def list_things():
    return monthly.overview(get_session(), current_user().id, today_ist())


@bp.post("/monthly")
def add_thing():
    data = parse_body(ThingIn)
    s, user_id = get_session(), current_user().id
    monthly.add(s, user_id, data.model_dump())
    return _done(s, user_id, 201)


@bp.patch("/monthly/<int:thing_id>")
def change_thing(thing_id: int):
    data = parse_body(ThingPatch)
    s, user_id = get_session(), current_user().id
    monthly.change(s, user_id, thing_id, data.model_dump(exclude_unset=True))
    return _done(s, user_id)


@bp.delete("/monthly/<int:thing_id>")
def delete_thing(thing_id: int):
    s, user_id = get_session(), current_user().id
    monthly.remove(s, user_id, thing_id)
    return _done(s, user_id)


@bp.post("/monthly/answer")
def answer():
    data = parse_body(AnswerIn)
    s, user_id = get_session(), current_user().id
    if data.yes:
        monthly.add(s, user_id, data.model_dump(exclude={"yes"}))
    else:
        monthly.decline(s, user_id, data.name, data.amount_paise, data.words)
    return _done(s, user_id)
