"""Monthly budget and the weekly check-in with Finlyt (on the day the user picked)."""

from __future__ import annotations

from flask import Blueprint

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..gemini import get_forecaster, get_planner, tidy_reply
from ..schemas import CheckInIn, PlanChatIn, PlanIn, PlannedItemIn
from ..schemas_plan import BudgetIn, LimitsIn, PlanDayIn, PlannedItemPatch, SpareIn
from ..services import forecast, habits, memory, planning
from ..timeutil import today_ist
from ..validation import parse_body

bp = Blueprint("plan", __name__)


@bp.get("/plan")
def plan_status():
    """Today's limit and what's left, the buffer, this month's budget and planned items."""
    return planning.status(get_session(), current_user().id, today_ist())


@bp.post("/plan/chat")
def plan_chat():
    """One turn of the check-in: Finlyt's reply, and a plan to confirm once it's ready."""
    data = parse_body(PlanChatIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    system = (
        planning.PLAN_SYSTEM_PROMPT
        + "\nNumbers for this check-in:\n"
        + planning.build_context(s, user_id, today)
        + "\n"
        + memory.context(s, user_id)
    )
    turn, model = get_planner()(system=system, messages=[(m.role, m.text) for m in data.messages])
    updates = remember(s, user_id, turn)
    plan = None
    if turn.ready:
        try:
            plan = planning.resolve_plan(s, user_id, today, turn)
        except ApiError:
            plan = None  # no budget yet: keep talking
    options = [o.strip()[:60] for o in turn.options if o.strip()][:4]
    s.commit()  # what it remembered
    return {
        "reply": tidy_reply(turn.reply),
        "options": options,
        "plan": plan,
        "memory_updates": [u.json() for u in updates],
        "model": model,
    }


def remember(s, user_id: int, turn) -> list[memory.Update]:
    """Save what the check-in heard that lasts. A bad value is skipped, not fatal."""
    from ..money import to_paise

    updates: list[memory.Update] = []
    try:
        if turn.remember_income:
            updates += memory.set_income(s, user_id, to_paise(turn.remember_income))
        for c in turn.remember_commitments:
            update = memory.apply_rupees_commitment(
                s,
                user_id,
                {
                    "title": c.title,
                    "monthly_rupees": c.monthly,
                    "category": c.category,
                    "total_rupees": c.total,
                    "already_paid_rupees": c.already_paid,
                    "rules": [{"when_income_at_least_rupees": r.when_income_at_least, "monthly_rupees": r.monthly} for r in c.rules],
                    "match_words": c.match_words or None,
                    "notes": c.notes,
                },
            )
            if update:
                updates.append(update)
        for note in turn.remember_notes:
            if note.strip():
                updates.append(memory.add_note(s, user_id, note))
    except ApiError:
        pass
    updates += remember_habits(s, user_id, turn)
    return updates


def remember_habits(s, user_id: int, turn) -> list[memory.Update]:
    """Decisions about small habits from the check-in. One the model got wrong is skipped."""
    from ..money import to_paise

    today = today_ist()
    updates: list[memory.Update] = []
    for rule in getattr(turn, "habit_rules", None) or []:
        decision = (rule.decision or "").strip().lower()
        key = habits.find_key(s, user_id, rule.habit or "", today)
        if key is None or decision not in ("limit", "keep", "need", "later"):
            continue
        budget = to_paise(rule.rupees_per_week) if rule.rupees_per_week and rule.rupees_per_week > 0 else None
        times = rule.times_per_week if rule.times_per_week is not None and 0 <= rule.times_per_week <= 50 else None
        if decision == "limit" and times is None and budget is None:
            continue
        try:
            _, update = habits.set_rule(
                s,
                user_id,
                key,
                today,
                status=decision,
                times_per_week=times if budget is None else None,
                paise_per_week=budget,
            )
        except ApiError:
            continue
        if update:
            updates.append(update)
    return updates


@bp.put("/plan/check-in")
def set_check_in():
    """The weekly check-in day. The phone keeps the time and sends the reminder."""
    data = parse_body(CheckInIn)
    s = get_session()
    user_id = current_user().id
    planning.set_check_in_weekday(s, user_id, data.weekday)
    s.commit()
    return planning.status(s, user_id, today_ist())


@bp.post("/plan")
def save_plan():
    """Save a confirmed plan: budget for this month, daily limit from today, planned items."""
    data = parse_body(PlanIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.commit_plan(s, user_id, today, data)
    s.commit()
    return planning.status(s, user_id, today), 201


# ── Changing the plan by hand (the Plan tab) ─────────────────────────────────
# The check-in chat is the guided way; these change one thing at a time. Each answers with the
# status, whose `fit` says whether the limits still fit: nothing else is moved to make them.


def _changed(s, user_id: int, today, created: bool = False):
    s.commit()
    status = planning.status(s, user_id, today)
    return (status, 201) if created else status


@bp.put("/plan/budget")
def set_budget():
    """This month's budget."""
    data = parse_body(BudgetIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.set_budget(s, user_id, today, data.monthly_budget_paise)
    return _changed(s, user_id, today)


@bp.put("/plan/spare")
def set_spare():
    """{"spare_for": "cushion"}: the budget's spare is kept for surprises. Null: ask me again."""
    data = parse_body(SpareIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.set_spare_for(s, user_id, today, data.spare_for)
    return _changed(s, user_id, today)


@bp.put("/plan/limits")
def set_limits():
    """The usual day's limit and the bigger days, from today. Earlier days keep theirs."""
    data = parse_body(LimitsIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.set_limits(s, user_id, today, data.daily_limit_paise, data.big_day_limit_paise, data.big_days_per_week)
    return _changed(s, user_id, today)


@bp.get("/plan/weeks")
def plan_weeks():
    """This week and the ones after it, day by day, with the bigger days I've chosen."""
    return planning.weeks(get_session(), current_user().id, today_ist())


@bp.get("/plan/forecast")
def plan_forecast():
    """This week's forecast if it's been worked out (`forecast` null until then)."""
    return forecast.get(get_session(), current_user().id, today_ist())


@bp.post("/plan/forecast")
def make_forecast():
    """Work out this week's forecast with AI (again), keep it and return it."""
    s = get_session()
    user_id = current_user().id
    out = forecast.make(s, user_id, today_ist(), get_forecaster)
    s.commit()
    return out


@bp.put("/plan/days/<day>")
def set_day(day: str):
    """{"big": true}: that day is a bigger day (`limit_paise` gives it its own limit). {"big": false}:
    it isn't; today or a past day then stays over its limit and isn't asked about again. Answers
    with the weeks (the status is in them)."""
    from datetime import date

    data = parse_body(PlanDayIn)
    try:
        when = date.fromisoformat(day)
    except ValueError:
        raise ApiError(422, "bad_day", "That isn't a day.") from None
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.set_day(s, user_id, today, when, data.big, data.limit_paise)
    s.commit()
    return planning.weeks(s, user_id, today)


@bp.post("/plan/items")
def add_item():
    """Set something aside this month."""
    data = parse_body(PlannedItemIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    planning.add_item(
        s,
        user_id,
        today,
        description=data.description,
        amount_paise=data.amount_paise,
        due_on=data.due_on,
        category_id=data.category_id,
    )
    return _changed(s, user_id, today, created=True)


@bp.patch("/plan/items/<int:item_id>")
def change_item(item_id: int):
    """Only the fields sent change; a null `due_on` or `category_id` clears it."""
    data = parse_body(PlannedItemPatch)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    item = planning.get_item(s, user_id, today, item_id)
    planning.change_item(s, user_id, today, item, {f: getattr(data, f) for f in data.model_fields_set})
    return _changed(s, user_id, today)


@bp.delete("/plan/items/<int:item_id>")
def delete_item(item_id: int):
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    s.delete(planning.get_item(s, user_id, today, item_id))
    return _changed(s, user_id, today)
