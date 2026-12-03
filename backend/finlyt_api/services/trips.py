"""Trip budgets: limits to stay inside for a trip, not an itinerary.

The model (agreed with the user on 2026-11-21):
- A trip has parts: travel, timepass snacks on the way, the stay, each meal on each day, and
  anything else. A part is either `to_spend`, with a limit that is my share, or `sorted` (no
  money needed from me). Part of a limit can already be paid (a stay's advance).
- Nothing is assumed. The chat asks about every part I didn't mention; a limit Finlyt came up
  with is marked as an estimate until I change or confirm it; whatever is still unknown when
  the budget is shown is listed as a question, not filled in.
- Entries logged on trip days are put against a part only when their words say which one
  ("lunch 320"). Otherwise the app asks which part it was, or whether it was the trip at all.
- The month: a trip's money is set aside from the month's budget, and trip entries don't count
  against the daily limit.

Gemini only talks and proposes; the numbers are checked and worked out here.
"""

from __future__ import annotations

import logging
import re
from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..errors import ApiError
from ..models import TRIP_KINDS, Account, Category, Expense, ExpensePayment, Trip, TripItem
from ..money import rupees, to_paise
from ..timeutil import IST, ensure_aware, ist_day_bounds, to_ist_iso

log = logging.getLogger(__name__)

TRIP_SYSTEM_PROMPT = """\
You are Finlyt, a friendly money coach inside my expense tracker. I'm going on a trip and want a \
budget to stay inside: a limit for each part of it. Not an itinerary: never suggest places, \
restaurants or things to do.

The parts of a trip's budget (items):
- travel: getting there and back, and the small legs (an auto to the jetty or station, the ride \
from there to the stay). One item for the round trip (day null) or one per leg with its day.
- travel_snacks: timepass snacks while travelling, one per travel day.
- stay: my share of the stay (day null), with how much of it I have already paid.
- breakfast, brunch, lunch, snacks (evening snacks), dinner: one item per meal per day.
- activity or other: anything else I mention that costs money.
Each item is to_spend with a limit, or sorted when I told you it needs no money from me \
(included in the stay, eaten at home before leaving, someone else is paying).

The one rule above all: never assume. If I haven't told you something, ask me.
- Go through every day of the trip, from when I leave to when I'm back, and every part: travel \
each way, the stay, breakfast, lunch, evening snacks and dinner on each day. Whatever I haven't \
mentioned, ask about. Never decide by yourself that a meal is sorted, that I'll eat at home, \
that a fare is split, or that the stay is paid.
- If I haven't said when I leave or get back, ask, because that decides which meals are on the trip.
- Ask how many of us are going if I haven't said, and whether shared costs (stay, fuel, a cab) \
are split equally. A limit is always MY share, never the group's bill.
- Travel: ask how I'm getting there and from where. Then ask if I know the fare. A fare I give \
is used as it is, with estimate false. If I don't know it:
  - ferry, bus or train: say your rough idea of the usual fare, say clearly it's an estimate and \
may be out of date, and set estimate true.
  - my own car or bike: ask my mileage and the petrol price (don't guess them), then fill fuel \
with the distance, mileage, price, tolls and how many share it. The app works out the amount. \
The distance and tolls can be your estimate: say so, and set estimate true.
  - a cab: give only a rough figure with estimate true, and tell me to check the price in the \
cab app and type it in.
  Ask once about the small legs at each end.
- Stay: ask my share of the cost, how much of it I've already paid, and whether that payment is \
already logged in Finlyt (paid_logged true or false; null until I say). If nothing is paid, paid is 0.
- One question at a time, the most important first. Short.
- When I say I don't know an amount and ask you to estimate, give ONE estimate in your reply, \
say it's an estimate, and ask if it works. The options are then answers like "That works" or \
"Make it lower", never a row of other amounts.
- Labels are short and have no date in them ("Lunch", not "Lunch (29th)"): the app shows the day.

Setting the limits for meals and snacks I have to pay for:
- If I give a number, use it, estimate false.
- Otherwise suggest one from typical prices for that place and how I usually spend on food (the \
numbers below), set estimate true, and say it's a suggestion I can change.
- Keep this order on any day: snacks lowest, then breakfast, brunch above breakfast, lunch \
above breakfast, dinner at least as much as lunch. A brunch replaces breakfast and lunch that day.
- Round limits to ₹10.
- If I gave a total for the whole trip (total_cap), make the limits fit inside it and say so. If \
they can't fit, say what doesn't fit; don't shrink numbers I gave.
- Say whether the trip fits what this month's budget has left, from the numbers below.

How to talk:
- Short and warm: one to three sentences. Rupees, Indian style (₹1,200). No emojis.
- I type the way I talk: casual English, Hinglish, shorthand. Read it like a friend would.
- When you ask me something, put 2 to 4 short answers I might give in options (under 40 \
characters each, the most likely first). I can always type my own, so never add an "Other" \
option. Never make up amounts in options unless they come from what I said or the numbers \
below. Leave options empty when you're not asking anything.
- If there are no messages yet, ask where I'm going, when, and with how many people.
- items must always list every part known so far, including ones from earlier messages.
- Set ready to true only when you have asked about every part and nothing is left unknown. Then \
say the budget in one or two lines: the total, and what's still to pay. The app shows the full \
card and I can change any number. If I ask for changes after that, adjust and keep ready true.
"""

KIND_ORDER = {kind: i for i, kind in enumerate(TRIP_KINDS)}
MEALS = ("breakfast", "brunch", "lunch", "dinner")
KIND_LABELS = {
    "travel": "Travel",
    "travel_snacks": "Snacks on the way",
    "stay": "Stay",
    "breakfast": "Breakfast",
    "brunch": "Brunch",
    "lunch": "Lunch",
    "snacks": "Evening snacks",
    "dinner": "Dinner",
    "activity": "Activity",
    "other": "Other",
}

# Words in an entry that say which part of a trip it is. Only these decide it: the time an entry
# was logged doesn't (lunch is often logged at night), so anything else is asked.
KIND_WORDS: dict[str, tuple[str, ...]] = {
    "breakfast": ("breakfast", "nashta", "nasta"),
    "brunch": ("brunch",),
    "lunch": ("lunch",),
    "dinner": ("dinner",),
    "snacks": (
        "snack", "snacks", "chai", "tea", "coffee", "vada pav", "bhel", "samosa", "pakoda", "bhajiya",
        "chips", "biscuit", "biscuits", "cold drink", "ice cream", "juice",
    ),
    "stay": ("stay", "hotel", "room", "villa", "resort", "homestay", "airbnb", "hostel", "cottage", "bungalow"),
    "travel": (
        "ferry", "bus", "train", "cab", "taxi", "auto", "rickshaw", "petrol", "diesel", "fuel", "toll",
        "ticket", "tickets", "uber", "ola", "rapido", "ropax", "boat", "parking", "flight",
    ),
}  # fmt: skip
SNACK_KINDS = {"snacks", "travel_snacks"}


def ceil10(paise: int) -> int:
    """Round up to whole tens of rupees."""
    return -(-max(paise, 0) // 1000) * 1000


def _day_label(day: date) -> str:
    return day.strftime("%-d %b")


# ── Reading a trip ───────────────────────────────────────────────────────────


def get_trip(s: Session, user_id: int, trip_id: int) -> Trip:
    trip = s.scalar(
        select(Trip).where(Trip.id == trip_id, Trip.user_id == user_id).options(selectinload(Trip.items))
    )
    if trip is None:
        raise ApiError(404, "not_found", f"Trip {trip_id} not found")
    return trip


def _item(trip: Trip, item_id: int) -> TripItem:
    item = next((i for i in trip.items if i.id == item_id), None)
    if item is None:
        raise ApiError(404, "not_found", f"That part of the trip (id {item_id}) wasn't found")
    return item


def _entries(s: Session, trip_ids: list[int]) -> dict[int, list[Expense]]:
    out: dict[int, list[Expense]] = defaultdict(list)
    if not trip_ids:
        return out
    for e in s.scalars(
        select(Expense).where(Expense.trip_id.in_(trip_ids)).order_by(Expense.occurred_at, Expense.id)
    ):
        out[e.trip_id].append(e)
    return out


def _spent_by_item(entries: list[Expense]) -> tuple[dict[int, int], int]:
    """What's been spent against each part, and on the trip outside any part. An entry that is
    a part's payment ahead isn't spending: the part already counts it as paid."""
    by_item: dict[int, int] = defaultdict(int)
    loose = 0
    for e in entries:
        if e.trip_prepaid:
            continue
        if e.trip_item_id is not None:
            by_item[e.trip_item_id] += e.my_share_paise
        else:
            loose += e.my_share_paise
    return by_item, loose


def state(trip: Trip, today: date) -> str:
    if today < trip.starts_on:
        return "upcoming"
    return "active" if today <= trip.ends_on else "done"


def item_json(item: TripItem, spent: int) -> dict[str, Any]:
    to_spend = item.status == "to_spend"
    return {
        "id": item.id,
        "kind": item.kind,
        "day": item.day.isoformat() if item.day else None,
        "label": item.label,
        "status": item.status,
        "limit_paise": item.limit_paise,
        "paid_paise": item.paid_paise,
        "paid_logged": item.paid_logged,
        "estimate": item.estimate,
        "spent_paise": spent,
        # What's still to pay inside the limit; negative when over.
        "left_paise": item.limit_paise - item.paid_paise - spent if to_spend else -spent,
    }


def _questions(trip: Trip) -> list[dict[str, Any]]:
    """What nobody has said yet, for the app to ask (no AI): never filled in by a guess."""
    out = []
    for item in trip.items:
        if item.status != "to_spend":
            continue
        if item.paid_paise > 0 and item.paid_logged is None:
            out.append(
                {
                    "item_id": item.id,
                    "kind": "paid_logged",
                    "text": f"You've paid {rupees(item.paid_paise)} for {item.label.lower()}. Is that already in your entries?",
                }
            )
        if item.limit_paise == 0:
            out.append({"item_id": item.id, "kind": "no_limit", "text": f"{item.label} has no limit yet. How much should it be?"})
        elif item.estimate:
            out.append(
                {
                    "item_id": item.id,
                    "kind": "estimate",
                    "text": f"{item.label}: {rupees(item.limit_paise)} is Finlyt's estimate. Is it right?",
                }
            )
    return out


def trip_json(trip: Trip, entries: list[Expense], today: date, *, full: bool = False) -> dict[str, Any]:
    by_item, loose = _spent_by_item(entries)
    items = [item_json(i, by_item.get(i.id, 0)) for i in trip.items]
    limit = sum(i.limit_paise for i in trip.items if i.status == "to_spend")
    paid = sum(i.paid_paise for i in trip.items if i.status == "to_spend")
    spent = sum(by_item.values()) + loose
    out = {
        "id": trip.id,
        "name": trip.name,
        "place": trip.place,
        "starts_on": trip.starts_on.isoformat(),
        "ends_on": trip.ends_on.isoformat(),
        "people": trip.people,
        "notes": trip.notes,
        "state": state(trip, today),
        "limit_paise": limit,
        "paid_paise": paid,
        "spent_paise": spent,
        "other_spent_paise": loose,
        "left_paise": limit - paid - spent,
        "question_count": len(_questions(trip)),
    }
    if full:
        out["items"] = items
        out["questions"] = _questions(trip)
        out["entries"] = [_entry_json(e) for e in entries]
    return out


def _entry_json(e: Expense) -> dict[str, Any]:
    return {
        "id": e.id,
        "description": e.description,
        "my_share_paise": e.my_share_paise,
        "total_paise": e.total_paise,
        "occurred_at": to_ist_iso(e.occurred_at),
        "category_id": e.category_id,
        "trip_item_id": e.trip_item_id,
        "trip_prepaid": e.trip_prepaid,
    }


def list_trips(s: Session, user_id: int, today: date) -> list[dict[str, Any]]:
    trips = list(
        s.scalars(
            select(Trip).where(Trip.user_id == user_id).options(selectinload(Trip.items)).order_by(Trip.starts_on.desc(), Trip.id.desc())
        )
    )
    entries = _entries(s, [t.id for t in trips])
    return [trip_json(t, entries.get(t.id, []), today) for t in trips]


def detail(s: Session, user_id: int, trip_id: int, today: date) -> dict[str, Any]:
    trip = get_trip(s, user_id, trip_id)
    out = trip_json(trip, _entries(s, [trip.id]).get(trip.id, []), today, full=True)
    # Entries on the trip's days that aren't in any trip: shown so I can put them in, never
    # added by themselves.
    start, end = ist_day_bounds(trip.starts_on, trip.ends_on)
    others = s.scalars(
        select(Expense)
        .where(
            Expense.user_id == user_id,
            Expense.trip_id.is_(None),
            Expense.occurred_at >= start,
            Expense.occurred_at < end,
            Expense.my_share_paise > 0,
        )
        .order_by(Expense.occurred_at, Expense.id)
    )
    out["other_entries"] = [_entry_json(e) for e in others]
    return out


# ── Saving and changing a trip ───────────────────────────────────────────────


def _sorted_items(items: list[Any]) -> list[Any]:
    return sorted(items, key=lambda i: (i.day is not None, i.day or date.min, KIND_ORDER.get(i.kind, 99)))


def create(s: Session, user_id: int, data) -> Trip:
    trip = Trip(
        user_id=user_id,
        name=data.name,
        place=data.place,
        starts_on=data.starts_on,
        ends_on=data.ends_on,
        people=data.people,
        notes=data.notes,
    )
    for order, item in enumerate(_sorted_items(list(data.items))):
        sorted_out = item.status == "sorted"
        trip.items.append(
            TripItem(
                kind=item.kind,
                day=item.day,
                label=item.label,
                status=item.status,
                limit_paise=0 if sorted_out else item.limit_paise,
                paid_paise=0 if sorted_out else item.paid_paise,
                paid_logged=None if sorted_out or item.paid_paise == 0 else item.paid_logged,
                estimate=False if sorted_out else item.estimate,
                sort_order=order,
            )
        )
    s.add(trip)
    s.flush()
    return trip


def add_item(s: Session, trip: Trip, data) -> TripItem:
    if data.day is not None and not (trip.starts_on <= data.day <= trip.ends_on):
        raise ApiError(422, "bad_date", f"{data.label} is dated outside the trip")
    sorted_out = data.status == "sorted"
    item = TripItem(
        kind=data.kind,
        day=data.day,
        label=data.label,
        status=data.status,
        limit_paise=0 if sorted_out else data.limit_paise,
        paid_paise=0 if sorted_out else data.paid_paise,
        paid_logged=None if sorted_out or data.paid_paise == 0 else data.paid_logged,
        estimate=False,
    )
    trip.items.append(item)
    s.flush()
    _resort(s, trip)
    return item


def _resort(s: Session, trip: Trip) -> None:
    for order, existing in enumerate(_sorted_items(list(trip.items))):
        existing.sort_order = order
    s.flush()
    # The loaded list keeps its old order otherwise, and the reply is built from it.
    trip.items.sort(key=lambda i: (i.sort_order, i.id))


def update_trip(s: Session, trip: Trip, patch) -> Trip:
    """Change a trip's own details: name, place, dates, people, notes. Limits are my share, so a
    different number of people leaves them as they are. Entries stay in the trip whatever its dates
    (they were put in it); only the list of other entries on its days follows the new dates."""
    fields = patch.model_fields_set
    starts_on = patch.starts_on or trip.starts_on
    ends_on = patch.ends_on or trip.ends_on
    if ends_on < starts_on:
        raise ApiError(422, "bad_dates", "The trip would end before it starts")
    if (ends_on - starts_on).days > 60:
        raise ApiError(422, "bad_dates", "A trip can be at most 60 days")
    shift = starts_on - trip.starts_on if patch.move_days else timedelta(0)
    outside = [
        i for i in trip.items if i.day is not None and not (starts_on <= i.day + shift <= ends_on)
    ]
    if outside:
        # Never dropped or moved on a guess: the app shows these and asks what to do.
        names = ", ".join(f"{i.label} ({_day_label(i.day + shift)})" for i in outside[:4])
        raise ApiError(
            409,
            "parts_outside",
            f"{names} would be outside the new dates. Change {'its' if len(outside) == 1 else 'their'} day or remove "
            f"{'it' if len(outside) == 1 else 'them'} first.",
            {"item_ids": [i.id for i in outside]},
        )
    if patch.name is not None:
        trip.name = patch.name
    if "place" in fields:
        trip.place = patch.place or None
    if "notes" in fields:
        trip.notes = patch.notes or None
    if patch.people is not None:
        trip.people = patch.people
    for item in trip.items:
        if item.day is not None:
            item.day = item.day + shift
    trip.starts_on, trip.ends_on = starts_on, ends_on
    s.flush()
    return trip


def update_item(s: Session, trip: Trip, item_id: int, patch) -> TripItem:
    item = _item(trip, item_id)
    fields = patch.model_fields_set
    if "day" in fields and patch.day is not None and not (trip.starts_on <= patch.day <= trip.ends_on):
        raise ApiError(422, "bad_date", f"{_day_label(patch.day)} is outside the trip")
    regroup = False
    if patch.kind is not None and patch.kind != item.kind:
        item.kind = patch.kind
        regroup = True
    if "day" in fields and patch.day != item.day:
        item.day = patch.day  # null: the whole trip
        regroup = True
    if patch.label is not None:
        item.label = patch.label
    if patch.status is not None:
        item.status = patch.status
    if patch.limit_paise is not None:
        item.limit_paise = patch.limit_paise
        item.estimate = False  # a number I set myself is no longer an estimate
    if patch.paid_paise is not None:
        if patch.paid_paise != item.paid_paise and "paid_logged" not in fields:
            item.paid_logged = None  # a different amount: whether it's logged has to be asked again
        item.paid_paise = patch.paid_paise
    if "paid_logged" in fields:
        item.paid_logged = patch.paid_logged
    if patch.estimate is not None:
        item.estimate = patch.estimate
    if item.status == "sorted":
        item.limit_paise, item.paid_paise, item.paid_logged, item.estimate = 0, 0, None, False
    if item.paid_paise == 0:
        item.paid_logged = None
    s.flush()
    if regroup:
        _resort(s, trip)  # shown under its new day, in the usual order
    return item


def delete_item(s: Session, trip: Trip, item_id: int) -> None:
    item = _item(trip, item_id)
    if len(trip.items) <= 1:
        raise ApiError(409, "last_item", "A trip needs at least one part. Delete the trip instead.")
    trip.items.remove(item)  # its entries stay in the trip, outside any part (SET NULL)
    s.flush()


def delete_trip(s: Session, trip: Trip) -> None:
    for e in s.scalars(select(Expense).where(Expense.trip_id == trip.id)):
        e.trip_prepaid = False
    s.delete(trip)  # entries are kept; they go back to being ordinary entries
    s.flush()


def log_paid(s: Session, user_id: int, trip: Trip, item_id: int, data) -> Expense:
    """What was paid ahead for a part (a stay's advance), saved as an entry on the day and from
    the account I say."""
    item = _item(trip, item_id)
    if item.paid_paise <= 0:
        raise ApiError(422, "nothing_paid", f"Nothing is marked as paid for {item.label.lower()}")
    if item.paid_logged:
        raise ApiError(409, "already_logged", "That payment is already marked as logged")
    account = s.scalar(select(Account.id).where(Account.id == data.account_id, Account.user_id == user_id))
    if account is None:
        raise ApiError(422, "unknown_account", f"Unknown account id {data.account_id}")
    names = {
        name.lower(): cid
        for cid, name in s.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all()
    }
    expense = Expense(
        user_id=user_id,
        occurred_at=ensure_aware(data.occurred_at),
        description=f"{trip.name}: {item.label}"[:200],
        category_id=names.get("travel") or names.get("other"),
        total_paise=item.paid_paise,
        my_share_paise=item.paid_paise,
        note_raw="Paid ahead for the trip",
        source="manual",
        trip_id=trip.id,
        trip_item_id=item.id,
        trip_prepaid=True,
    )
    expense.payments = [ExpensePayment(account_id=data.account_id, amount_paise=item.paid_paise)]
    s.add(expense)
    item.paid_logged = True
    s.flush()
    return expense


def tag_expense(s: Session, user_id: int, expense_id: int, trip_id: int | None, item_id: int | None) -> Expense:
    """Put an entry in a trip (and a part of it), or take it out."""
    expense = s.scalar(select(Expense).where(Expense.id == expense_id, Expense.user_id == user_id))
    if expense is None:
        raise ApiError(404, "not_found", f"Expense {expense_id} not found")
    if trip_id is None:
        if item_id is not None:
            raise ApiError(422, "no_trip", "A part of a trip needs the trip too")
        expense.trip_id, expense.trip_item_id, expense.trip_prepaid = None, None, False
    else:
        trip = get_trip(s, user_id, trip_id)
        if item_id is not None:
            _item(trip, item_id)
        expense.trip_id, expense.trip_item_id = trip.id, item_id
        if item_id is None:
            expense.trip_prepaid = False
    s.flush()
    return expense


# ── After an entry is saved: which part of the trip was it? ─────────────────


def _kinds_in(description: str) -> set[str]:
    text = " " + re.sub(r"[^a-z0-9]+", " ", description.lower()) + " "
    return {kind for kind, words in KIND_WORDS.items() if any(f" {w} " in text for w in words)}


def _on_day(trip: Trip, day: date) -> list[TripItem]:
    return [i for i in trip.items if i.day is None or i.day == day]


def _line(item: TripItem, spent: int, trip_left: int) -> str:
    left = f"{rupees(trip_left)} left for the trip." if trip_left >= 0 else f"The trip is {rupees(-trip_left)} over."
    if item.status == "sorted":
        return f"{item.label} was marked sorted: {rupees(spent)} spent. {left}"
    used = item.paid_paise + spent
    if used > item.limit_paise:
        return f"{item.label}: {rupees(used - item.limit_paise)} over its {rupees(item.limit_paise)}. {left}"
    return f"{item.label}: {rupees(used)} of {rupees(item.limit_paise)}. {left}"


def _option(item: TripItem, trip: Trip) -> dict[str, Any]:
    label = item.label if item.day is None or trip.starts_on == trip.ends_on else f"{item.label}, {_day_label(item.day)}"
    return {"trip_id": trip.id, "trip_item_id": item.id, "label": label}


def tagged_line(s: Session, trip: Trip, expense: Expense, today: date) -> str:
    numbers = trip_json(trip, _entries(s, [trip.id]).get(trip.id, []), today, full=True)
    if expense.trip_item_id is None:
        left = numbers["left_paise"]
        return f"Added to {trip.name}. " + (
            f"{rupees(left)} left for the trip." if left >= 0 else f"The trip is {rupees(-left)} over."
        )
    item = _item(trip, expense.trip_item_id)
    spent = next(i["spent_paise"] for i in numbers["items"] if i["id"] == item.id)
    return _line(item, spent, numbers["left_paise"])


def after_save(s: Session, user_id: int, expense_ids: list[int], today: date) -> list[dict[str, Any]]:
    """For entries just saved on a trip's days: put each against the part its words name, or
    return a question with the parts to tap. One whose words fit no part, or several, is asked
    about, never guessed. Returns one dict per entry on a trip day: `tagged` with a line for the
    toast, or `ask` with `options`."""
    if not expense_ids:
        return []
    expenses = list(
        s.scalars(
            select(Expense)
            .where(Expense.user_id == user_id, Expense.id.in_(expense_ids), Expense.my_share_paise > 0, Expense.trip_id.is_(None))
            .order_by(Expense.id)
        )
    )
    if not expenses:
        return []
    days = [e.occurred_at.astimezone(IST).date() for e in expenses]
    trips = list(
        s.scalars(
            select(Trip)
            .where(Trip.user_id == user_id, Trip.starts_on <= max(days), Trip.ends_on >= min(days))
            .options(selectinload(Trip.items))
            .order_by(Trip.starts_on, Trip.id)
        )
    )
    out: list[dict[str, Any]] = []
    for expense, day in zip(expenses, days, strict=True):
        trip = next((t for t in trips if t.starts_on <= day <= t.ends_on), None)
        if trip is None:
            continue
        kinds = _kinds_in(expense.description)
        if "snacks" in kinds:
            kinds |= SNACK_KINDS
        candidates = [i for i in _on_day(trip, day) if i.kind in kinds]
        base = {"expense_id": expense.id, "trip_id": trip.id, "trip_name": trip.name, "description": expense.description}
        if len(candidates) == 1:
            expense.trip_id, expense.trip_item_id = trip.id, candidates[0].id
            s.flush()
            out.append({**base, "kind": "tagged", "text": tagged_line(s, trip, expense, today), "options": []})
            continue
        # Several parts fit, or none: ask. The parts that fit come first, then that day's others.
        rest = [i for i in _on_day(trip, day) if i not in candidates and i.status == "to_spend"]
        options = [_option(i, trip) for i in [*candidates, *rest]][:8]
        options.append({"trip_id": trip.id, "trip_item_id": None, "label": "Something else on the trip"})
        options.append({"trip_id": None, "trip_item_id": None, "label": "Not the trip"})
        out.append(
            {
                **base,
                "kind": "ask",
                "text": f"{expense.description} ({rupees(expense.my_share_paise)}): which part of {trip.name} was it?",
                "options": options,
            }
        )
    return out


def after_save_safely(s: Session, user_id: int, expense_ids: list[int], today: date) -> list[dict[str, Any]]:
    """`after_save`, run once the save is committed. A failure here never fails the save."""
    try:
        out = after_save(s, user_id, expense_ids, today)
        s.commit()
        return out
    except Exception:  # noqa: BLE001 - nothing here is worth losing a save over
        log.exception("trip tagging failed")
        s.rollback()
        return []


# ── The month's plan: what trips hold back, and their days ──────────────────


def month_hold(
    s: Session, user_id: int, first: date, last: date, today: date
) -> tuple[int, set[date], list[dict[str, Any]]]:
    """What trips still need from this month's budget (limits not yet paid or spent, for parts
    dated in the month, of trips that aren't over), the trip days in the month, and each trip's
    share of that hold (to show where the money goes)."""
    trips = list(
        s.scalars(
            select(Trip)
            .where(Trip.user_id == user_id, Trip.starts_on <= last, Trip.ends_on >= first)
            .options(selectinload(Trip.items))
        )
    )
    entries = _entries(s, [t.id for t in trips])
    hold = 0
    days: set[date] = set()
    holds: list[dict[str, Any]] = []
    for trip in trips:
        day = max(trip.starts_on, first)
        while day <= min(trip.ends_on, last):
            days.add(day)
            day += timedelta(days=1)
        if trip.ends_on < today:
            continue
        by_item, _ = _spent_by_item(entries.get(trip.id, []))
        this_trip = 0
        for item in trip.items:
            if item.status != "to_spend" or not (first <= (item.day or trip.starts_on) <= last):
                continue
            this_trip += max(item.limit_paise - item.paid_paise - by_item.get(item.id, 0), 0)
        hold += this_trip
        if this_trip > 0:
            holds.append(
                {
                    "id": trip.id,
                    "name": trip.name,
                    "starts_on": trip.starts_on.isoformat(),
                    "ends_on": trip.ends_on.isoformat(),
                    "left_paise": this_trip,
                }
            )
    return hold, days, holds


# ── The chat: context for the AI, and checking what it proposes ─────────────


def _food_pattern(s: Session, user_id: int, today: date) -> str | None:
    start, end = ist_day_bounds(today - timedelta(days=56), today)
    food = s.scalar(select(Category.id).where(Category.user_id == user_id, Category.name == "Food"))
    if food is None:
        return None
    shares = sorted(
        s.scalars(
            select(Expense.my_share_paise).where(
                Expense.user_id == user_id,
                Expense.category_id == food,
                Expense.occurred_at >= start,
                Expense.occurred_at < end,
                Expense.my_share_paise > 0,
            )
        )
    )
    if len(shares) < 5:
        return None

    def at(fraction: float) -> int:
        return shares[min(int(len(shares) * fraction), len(shares) - 1)]

    return (
        f"My Food entries over the last 8 weeks ({len(shares)}): a typical one {rupees(at(0.5))}, "
        f"most (8 in 10) under {rupees(at(0.8))}, the biggest {rupees(shares[-1])}."
    )


def build_context(s: Session, user_id: int, today: date) -> str:
    from . import planning

    n = planning.load_month(s, user_id, today)
    lines = [f"Today: {today.strftime('%A %d %B %Y')}."]
    if n.budget is not None:
        available = n.available() or 0
        lines.append(
            f"Budget for {today.strftime('%B')}: {rupees(n.budget.amount_paise)}; spent so far {rupees(n.spent)}; "
            f"left for everyday spending after what's already set aside: {rupees(max(available, 0))} over {n.days_left} days."
        )
        plan = n.plan_on(today)
        if plan is not None:
            lines.append(f"My usual-day limit: {rupees(plan.daily_limit_paise)}. Buffer kept for unplanned things: {rupees(n.buffer)}.")
    else:
        lines.append(f"No budget is set for {today.strftime('%B')}, so whether the trip fits the month can't be said.")
    pattern = _food_pattern(s, user_id, today)
    lines.append(pattern or "Too few Food entries to say how I usually spend on food.")
    past = [
        t
        for t in s.scalars(
            select(Trip).where(Trip.user_id == user_id, Trip.ends_on < today).options(selectinload(Trip.items)).order_by(Trip.ends_on.desc()).limit(5)
        )
    ]
    entries = _entries(s, [t.id for t in past])
    for trip in past:
        by_item, _ = _spent_by_item(entries.get(trip.id, []))
        parts = [
            f"{i.label} {rupees(i.paid_paise + by_item.get(i.id, 0))} (limit {rupees(i.limit_paise)})"
            for i in trip.items
            if i.status == "to_spend" and (i.paid_paise + by_item.get(i.id, 0)) > 0
        ]
        if parts:
            where = f" to {trip.place}" if trip.place else ""
            lines.append(
                f"An earlier trip{where} ({trip.starts_on.strftime('%d %b %Y')}, {trip.people} people), what I actually paid: "
                + "; ".join(parts)
                + "."
            )
    return "\n".join(lines)


def _date(value: str | None) -> date | None:
    try:
        return date.fromisoformat((value or "").strip())
    except ValueError:
        return None


def _fuel_paise(fuel) -> int | None:
    """My share of driving: distance ÷ mileage × price, plus tolls, split between those sharing."""
    try:
        if fuel.distance_km <= 0 or fuel.mileage_kmpl <= 0 or fuel.fuel_price <= 0:
            return None
        cost = fuel.distance_km / fuel.mileage_kmpl * fuel.fuel_price + max(fuel.tolls or 0, 0)
        return ceil10(to_paise(round(cost / max(int(fuel.sharing or 1), 1), 2)))
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def resolve(s: Session, user_id: int, today: date, g) -> dict[str, Any] | None:
    """The AI's proposed trip → paise and checked parts, with everything still unknown or odd
    listed in `issues` (nothing is filled in to make it look complete). None while the name or
    dates aren't known: keep talking."""
    from . import planning

    starts, ends = _date(g.starts_on), _date(g.ends_on)
    name = (g.name or "").strip()[:80]
    if starts is None or ends is None or ends < starts or (ends - starts).days > 60 or not name:
        return None
    issues: list[str] = []
    people = g.people if g.people and 1 <= g.people <= 50 else None
    if people is None:
        issues.append("How many of you are going isn't known yet, so shared costs can't be checked")
    items: list[dict[str, Any]] = []
    for raw in g.items:
        label = (raw.label or "").strip()[:80]
        kind = (raw.kind or "").strip().lower()
        if kind not in KIND_ORDER:
            kind = "other"
        label = label or KIND_LABELS[kind]
        day = _date(raw.day)
        if day is not None and not (starts <= day <= ends):
            issues.append(f"{label} was dated outside the trip, so it has no day")
            day = None
        status = "sorted" if (raw.status or "").strip().lower() == "sorted" else "to_spend"
        estimate = bool(raw.estimate)
        limit = max(to_paise(raw.limit or 0), 0)
        if status == "to_spend" and raw.fuel is not None:
            fuel = _fuel_paise(raw.fuel)
            if fuel is not None:
                limit = fuel
        if estimate:
            limit = ceil10(limit)
        paid = max(to_paise(raw.paid or 0), 0)
        if status == "sorted":
            limit, paid, estimate = 0, 0, False
        if status == "to_spend" and limit == 0:
            issues.append(f"{label} has no limit yet")
        if paid > limit > 0:
            issues.append(f"{label}: {rupees(paid)} paid is more than its {rupees(limit)}")
        items.append(
            {
                "kind": kind,
                "day": day.isoformat() if day else None,
                "label": label,
                "status": status,
                "limit_paise": limit,
                "paid_paise": paid,
                "paid_logged": raw.paid_logged if paid > 0 else None,
                "estimate": estimate,
            }
        )
    if not items:
        return None
    items.sort(key=lambda i: (i["day"] is not None, i["day"] or "", KIND_ORDER[i["kind"]]))

    # What a trip always has: if a part isn't there at all, nobody has said what happens for it.
    kinds = {i["kind"] for i in items}
    if "travel" not in kinds:
        issues.append("Travel isn't in the budget yet")
    if ends > starts and "stay" not in kinds:
        issues.append("The stay isn't in the budget yet")
    day = starts
    while day <= ends:
        on_day = {i["kind"] for i in items if i["day"] == day.isoformat()}
        missing = []
        if not on_day & {"breakfast", "brunch"}:
            missing.append("breakfast")
        if not on_day & {"lunch", "brunch"}:
            missing.append("lunch")
        if "dinner" not in on_day:
            missing.append("dinner")
        if missing:
            issues.append(f"{_day_label(day)}: nothing is said about {', '.join(missing)}")
        # The order of a day's limits, for the ones Finlyt estimated (numbers I gave are mine).
        limits = {i["kind"]: i for i in items if i["day"] == day.isoformat() and i["status"] == "to_spend" and i["limit_paise"] > 0}
        for low, high in (("snacks", "breakfast"), ("breakfast", "brunch"), ("breakfast", "lunch"), ("lunch", "dinner")):
            a, b = limits.get(low), limits.get(high)
            if a and b and (a["estimate"] or b["estimate"]) and a["limit_paise"] > b["limit_paise"]:
                issues.append(f"{_day_label(day)}: {a['label'].lower()} ({rupees(a['limit_paise'])}) is set higher than {b['label'].lower()} ({rupees(b['limit_paise'])})")
        day += timedelta(days=1)

    total = sum(i["limit_paise"] for i in items)
    paid = sum(i["paid_paise"] for i in items)
    cap = to_paise(g.total_cap) if g.total_cap and g.total_cap > 0 else None
    if cap is not None and total > cap:
        issues.append(f"This adds up to {rupees(total)}, {rupees(total - cap)} more than the {rupees(cap)} you wanted")
    n = planning.load_month(s, user_id, today)
    available = n.available()
    month = None
    if available is not None and planning.month_start(starts) == planning.month_start(today):
        month = {"available_paise": available, "left_after_paise": available - (total - paid)}
        if total - paid > available:
            issues.append(
                f"This month's budget has {rupees(max(available, 0))} left; the trip needs {rupees(total - paid)} more"
            )
    return {
        "name": name,
        "place": (g.place or "").strip()[:80] or None,
        "starts_on": starts.isoformat(),
        "ends_on": ends.isoformat(),
        "people": people or 1,
        "people_known": people is not None,
        "items": items,
        "total_paise": total,
        "paid_paise": paid,
        "to_pay_paise": total - paid,
        "cap_paise": cap,
        "month": month,
        "issues": issues,
    }
