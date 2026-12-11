"""The week ahead: two predictions, worked out by AI once a week and kept.

1. Everyday spending for the week (the check-in week: from the check-in weekday), from the plan's
   limits for each day and how I've really been spending.
2. Extras: things I mentioned in notes and chats (Ask, memory notes, the plan's notes) that fall in
   that week. An extra I gave no amount for stays without one: the app asks, never guesses.

The user chose (2026-12-12): next week only; extras from notes and chats; a card on the Plan tab
and a "ready" notification on the check-in day; if it's over the week's limits, say by how much
and suggest, changing nothing until tapped.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import AskMessage, AskThread, Forecast
from ..money import rupees, to_paise
from ..timeutil import IST, to_ist_iso
from . import memory, planning

# From this many days into a check-in week, the forecast is for the next week instead: most of
# this one has gone.
NEXT_WEEK_FROM = 3
# How far back chats and day-by-day spending are read.
CHAT_DAYS = 45
SPEND_DAYS = 28
MAX_CHAT_LINES = 60

SYSTEM_PROMPT = """\
You predict my spending for one week, for my personal expense tracker. I live in India; amounts \
are in rupees. Everything you need is below. Answer in the JSON shape asked for.

usual: what I'll most likely spend on everyday things over the whole week (all 7 days), as one \
total in rupees. Base it on how I've really spent on each weekday over the last 4 weeks, and on \
each day's limit this week (a bigger day may run higher). Days already gone this week are given \
with what I actually spent: count those as they are. Don't just copy the limits: if I usually \
spend more or less than them, say what I'll really spend. Leave out set-aside items (they're \
budgeted separately) and the extras below.
usual_reason: one short sentence on why, in plain words ("You usually spend about ₹250 on \
weekdays and more on Saturdays").

extras: things I mentioned in my notes or chats that will cost money THIS week (between the \
week's first and last day), beyond everyday spending: a party, a gift, a wedding, a bill, a \
repair, a trip. One entry each:
- what: short, like "Riya's birthday gift".
- amount: rupees only if I said an amount for it; null if I didn't. Never estimate one.
- day: "YYYY-MM-DD" if I said which day (work out "Saturday" or "next Friday" from the dates \
given), else null.
- said: my own words it comes from, short.
Leave out anything already in the set-aside items, anything that isn't in this week, anything \
already happened, and anything I only wondered about. No extras is a fine answer: [].
"""


class GExtra(BaseModel):
    what: str
    amount: float | None = Field(description="Rupees, only if I said it; else null")
    day: str | None = Field(description='"YYYY-MM-DD" if I said which day; else null')
    said: str = Field(description="My own words it comes from")


class GForecast(BaseModel):
    usual: float = Field(description="Rupees I'll likely spend on everyday things over the 7 days")
    usual_reason: str
    extras: list[GExtra]


def target_week(today: date, weekday: int) -> tuple[date, int]:
    """The week the forecast is for, and its place in `planning.weeks` (0 this week, 1 the next):
    the check-in week holding today, or the next one once most of this one has gone."""
    start = planning.week_start(today, weekday)
    if (today - start).days >= NEXT_WEEK_FROM:
        return start + timedelta(days=7), 1
    return start, 0


def _week(s: Session, user_id: int, today: date) -> tuple[date, dict[str, Any]]:
    """The forecast's week, as `planning.weeks` lays it out."""
    data = planning.weeks(s, user_id, today)
    week = data["weeks"][target_week(today, data["check_in_weekday"])[1]]
    return date.fromisoformat(week["start"]), {**week, "plan": data["plan"], "status": data["status"]}


def _everyday_by_day(s: Session, user_id: int, today: date, first: date) -> dict[date, int]:
    """Everyday spending each day from `first` to yesterday, as the limits count it: set-aside
    items and trips left out. The days before this month come from last month's numbers."""
    n = planning.load_month(s, user_id, today)
    before = planning.load_month(s, user_id, n.period.start - timedelta(days=1)) if first < n.period.start else None
    out: dict[date, int] = {}
    day = first
    while day < today:
        out[day] = (n if day >= n.period.start or before is None else before).everyday_on(day)
        day += timedelta(days=1)
    return out


def _chat_lines(s: Session, user_id: int, today: date) -> list[str]:
    since = datetime.combine(today - timedelta(days=CHAT_DAYS), datetime.min.time(), tzinfo=IST)
    rows = s.execute(
        select(AskMessage.created_at, AskMessage.text)
        .join(AskThread, AskThread.id == AskMessage.thread_id)
        .where(AskThread.user_id == user_id, AskMessage.role == "user", AskMessage.created_at >= since)
        .order_by(AskMessage.created_at.desc())
        .limit(MAX_CHAT_LINES)
    ).all()
    return [f"- {at.astimezone(IST).strftime('%a %d %b %Y')}: {text.strip()[:300]}" for at, text in reversed(rows)]


def build_context(s: Session, user_id: int, today: date) -> tuple[date, str, dict[str, Any]]:
    start, week = _week(s, user_id, today)
    end = start + timedelta(days=6)
    first = today - timedelta(days=SPEND_DAYS)
    by_day = _everyday_by_day(s, user_id, today, first)
    lines = [f"Today is {today.strftime('%A %d %B %Y')} ({today.isoformat()}).", ""]
    lines.append(f"The week: {start.strftime('%A %d %b')} to {end.strftime('%A %d %b %Y')}.")
    for d in week["days"]:
        day = date.fromisoformat(d["day"])
        limit = rupees(d["limit_paise"]) if d["limit_paise"] else "no limit set"
        big = ", a bigger day" if d["big"] else ""
        done = f", already spent {rupees(d['spent_paise'])}" if d["when"] == "past" and d["spent_paise"] is not None else ""
        lines.append(f"- {day.strftime('%a %d %b')} ({d['day']}): limit {limit}{big}{done}")
    if week["big_days_not_chosen"]:
        lines.append(f"The plan allows {week['big_days_not_chosen']} more bigger day(s) this week, not chosen yet.")

    lines += ["", f"My everyday spending each day, the last {SPEND_DAYS} days (set-aside items and trips left out; days with nothing may just not be logged):"]
    for i in range(SPEND_DAYS, 0, -1):
        day = today - timedelta(days=i)
        lines.append(f"- {day.strftime('%a %d %b')}: {rupees(by_day.get(day, 0))}")

    items = [
        i
        for i in week["status"]["planned_items"]
        if i["due_on"] and start.isoformat() <= i["due_on"] <= end.isoformat()
    ]
    lines += ["", "Set-aside items due this week (already budgeted, don't repeat them as extras):"]
    lines += [f"- {i['description']}: {rupees(i['amount_paise'])} on {i['due_on']}" for i in items] or ["- none"]
    if week["plan"] and week["plan"].get("notes"):
        lines += ["", f"Notes from my last check-in: {week['plan']['notes']}"]
    lines += ["", "What Finlyt remembers about me:", memory.context(s, user_id)]
    chats = _chat_lines(s, user_id, today)
    lines += ["", f"What I said in chats with Finlyt, the last {CHAT_DAYS} days:"]
    lines += chats or ["- nothing"]
    return start, "\n".join(lines), week


def _result(g: GForecast, start: date, week: dict[str, Any]) -> dict[str, Any]:
    end = start + timedelta(days=6)
    extras = []
    for x in g.extras:
        what = x.what.strip()[:120]
        if not what:
            continue
        day = None
        if x.day:
            try:
                day = date.fromisoformat(x.day.strip()[:10])
            except ValueError:
                day = None
            if day is not None and not (start <= day <= end):
                continue  # not this week after all
        amount = to_paise(x.amount) if x.amount and x.amount > 0 else None
        extras.append({"what": what, "amount_paise": amount, "day": day.isoformat() if day else None, "said": x.said.strip()[:300]})
    usual = max(to_paise(g.usual), 0)
    extras_paise = sum(x["amount_paise"] or 0 for x in extras)
    limits = week["limit_total_paise"]
    total = usual + extras_paise
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "usual_paise": usual,
        "usual_reason": g.usual_reason.strip()[:300],
        "extras": extras,
        "extras_paise": extras_paise,
        # Extras I never gave an amount for: the app asks how much.
        "unknown_extras": sum(1 for x in extras if x["amount_paise"] is None),
        "total_paise": total,
        # What this week's day limits add up to, and what more the bigger days not chosen yet allow.
        "limits_paise": limits,
        "up_to_paise": week["up_to_paise"],
        "over_paise": max(total - limits, 0) if limits else None,
        # Of what's over: how much is everyday spending past the limits (the rest is extras).
        "usual_over_paise": max(usual - limits, 0) if limits else None,
    }


def _json(row: Forecast) -> dict[str, Any]:
    return {**row.data, "model": row.model, "made_at": to_ist_iso(row.updated_at)}


def get(s: Session, user_id: int, today: date) -> dict[str, Any]:
    """This week's forecast if it's been worked out (`forecast` null if not yet)."""
    n = planning.load_month(s, user_id, today)
    start, _ = target_week(today, n.weekday)
    row = s.scalar(select(Forecast).where(Forecast.user_id == user_id, Forecast.week_start == start))
    return {
        "week_start": start.isoformat(),
        "check_in_weekday": n.weekday,
        "has_plan": n.plan_on(today) is not None,
        "forecast": _json(row) if row else None,
    }


def make(s: Session, user_id: int, today: date, get_forecaster) -> dict[str, Any]:
    """Work out this week's forecast (again) with AI, keep it, and return it as `get` does.
    `get_forecaster` is only called once there's a plan to work from."""
    n = planning.load_month(s, user_id, today)
    if n.plan_on(today) is None:
        raise ApiError(422, "no_plan", "Make a plan first: the forecast works from your daily limits.")
    start, context, week = build_context(s, user_id, today)
    g, model = get_forecaster()(system=SYSTEM_PROMPT + "\n" + context, messages=[("user", "Predict my week.")])
    data = _result(g, start, week)
    row = s.scalar(select(Forecast).where(Forecast.user_id == user_id, Forecast.week_start == start))
    if row is None:
        row = Forecast(user_id=user_id, week_start=start)
        s.add(row)
    row.data = data
    row.model = model
    row.updated_at = datetime.now(IST)
    s.flush()
    return get(s, user_id, today)
