"""Trip budgets: a chat that asks about every part of a trip, then limits to stay inside."""

from __future__ import annotations

from flask import Blueprint

from ..auth import current_user
from ..db import get_session
from ..gemini import get_trip_planner, tidy_reply
from ..schemas import ExpenseTripIn, TripChatIn, TripIn, TripItemIn, TripLogPaidIn
from ..schemas_setup import TripItemEdit, TripPatch
from ..services import trips
from ..timeutil import today_ist
from ..validation import parse_body

bp = Blueprint("trips", __name__)


@bp.get("/trips")
def list_trips():
    return {"trips": trips.list_trips(get_session(), current_user().id, today_ist())}


@bp.post("/trips/chat")
def trip_chat():
    """One turn of the trip chat: Finlyt's reply, and the budget to confirm once nothing is left to ask."""
    data = parse_body(TripChatIn)
    s = get_session()
    user_id = current_user().id
    today = today_ist()
    system = trips.TRIP_SYSTEM_PROMPT + "\nNumbers for this trip:\n" + trips.build_context(s, user_id, today)
    turn, model = get_trip_planner()(system=system, messages=[(m.role, m.text) for m in data.messages])
    trip = trips.resolve(s, user_id, today, turn) if turn.ready else None
    options = [o.strip()[:60] for o in turn.options if o.strip()][:4]
    return {"reply": tidy_reply(turn.reply), "options": options, "trip": trip, "model": model}


@bp.post("/trips")
def save_trip():
    data = parse_body(TripIn)
    s = get_session()
    user_id = current_user().id
    trip = trips.create(s, user_id, data)
    s.commit()
    return trips.detail(s, user_id, trip.id, today_ist()), 201


@bp.get("/trips/<int:trip_id>")
def read_trip(trip_id: int):
    return trips.detail(get_session(), current_user().id, trip_id, today_ist())


@bp.patch("/trips/<int:trip_id>")
def change_trip(trip_id: int):
    """Change the trip's name, place, dates, people or notes. See TripPatch for what new dates do."""
    data = parse_body(TripPatch)
    s = get_session()
    user_id = current_user().id
    trips.update_trip(s, trips.get_trip(s, user_id, trip_id), data)
    s.commit()
    return trips.detail(s, user_id, trip_id, today_ist())


@bp.delete("/trips/<int:trip_id>")
def delete_trip(trip_id: int):
    s = get_session()
    trips.delete_trip(s, trips.get_trip(s, current_user().id, trip_id))
    s.commit()
    return "", 204


@bp.post("/trips/<int:trip_id>/items")
def add_item(trip_id: int):
    data = parse_body(TripItemIn)
    s = get_session()
    user_id = current_user().id
    trips.add_item(s, trips.get_trip(s, user_id, trip_id), data)
    s.commit()
    return trips.detail(s, user_id, trip_id, today_ist()), 201


@bp.patch("/trips/<int:trip_id>/items/<int:item_id>")
def update_item(trip_id: int, item_id: int):
    patch = parse_body(TripItemEdit)
    s = get_session()
    user_id = current_user().id
    trips.update_item(s, trips.get_trip(s, user_id, trip_id), item_id, patch)
    s.commit()
    return trips.detail(s, user_id, trip_id, today_ist())


@bp.delete("/trips/<int:trip_id>/items/<int:item_id>")
def delete_item(trip_id: int, item_id: int):
    s = get_session()
    user_id = current_user().id
    trips.delete_item(s, trips.get_trip(s, user_id, trip_id), item_id)
    s.commit()
    return trips.detail(s, user_id, trip_id, today_ist())


@bp.post("/trips/<int:trip_id>/items/<int:item_id>/log-paid")
def log_paid(trip_id: int, item_id: int):
    """Save what was paid ahead for a part as an entry, on the day and from the account given."""
    data = parse_body(TripLogPaidIn)
    s = get_session()
    user_id = current_user().id
    trips.log_paid(s, user_id, trips.get_trip(s, user_id, trip_id), item_id, data)
    s.commit()
    return trips.detail(s, user_id, trip_id, today_ist()), 201


@bp.put("/expenses/<int:expense_id>/trip")
def set_expense_trip(expense_id: int):
    """Put an entry in a trip (and a part of it), or take it out. Returns a line for the toast."""
    data = parse_body(ExpenseTripIn)
    s = get_session()
    user_id = current_user().id
    expense = trips.tag_expense(s, user_id, expense_id, data.trip_id, data.trip_item_id)
    s.commit()
    text = None
    if expense.trip_id is not None:
        text = trips.tagged_line(s, trips.get_trip(s, user_id, expense.trip_id), expense, today_ist())
    return {"expense_id": expense.id, "trip_id": expense.trip_id, "trip_item_id": expense.trip_item_id, "text": text}
