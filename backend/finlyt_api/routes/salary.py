"""Salary month: the day my salary came in starts the month it pays for (services/periods.py)."""

from __future__ import annotations

from datetime import date

from flask import Blueprint
from pydantic import BaseModel, ConfigDict

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..services import periods
from ..timeutil import today_ist
from ..validation import parse_body

bp = Blueprint("salary", __name__)


class PayDayIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day: date


@bp.get("/salary-month")
def show():
    return periods.summary(get_session(), current_user().id, today_ist())


@bp.put("/salary-month")
def came_in():
    """{"day": "2026-11-30"}: my salary came in that day. The month it pays for starts then
    (a day from the 16th on starts the next month). Saying it again moves that month's start."""
    data = parse_body(PayDayIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    periods.set_pay_day(s, user_id, data.day, today)
    s.commit()
    return periods.summary(s, user_id, today)


@bp.delete("/salary-month/<month>")
def forget(month: str):
    """That month (YYYY-MM) goes back to starting on its 1st."""
    try:
        year, number = (int(part) for part in month[:7].split("-"))
        key = date(year, number, 1)
    except (ValueError, TypeError) as e:
        raise ApiError(422, "bad_month", f"Months look like 2026-11, not {month!r}") from e
    s = get_session()
    user_id = current_user().id
    periods.clear_pay_day(s, user_id, key)
    s.commit()
    return periods.summary(s, user_id, today_ist())
