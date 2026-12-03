"""Routes for fixing things after they're saved: paybacks, money I owe, bank payments set aside
(transfer, income, ignored), and people."""

from __future__ import annotations

from datetime import timedelta

from flask import Blueprint
from sqlalchemy import select

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..models import BankTxn
from ..schemas_money import (
    DebtPatch,
    PaybackPatch,
    PaybackRef,
    PersonMergeIn,
    PersonPatch,
    SetAsideIn,
)
from ..services import debts, dues, people_edits, txns
from ..timeutil import now_utc
from ..validation import parse_body

bp = Blueprint("money_edits", __name__)

# How far back To log looks (services/txns.py pending, and RECENT_TXN_DAYS in proposals.py).
TO_LOG_DAYS = 14


# ── Paybacks (someone paid me back) ──────────────────────────────────────────


@bp.patch("/paybacks")
def edit_payback():
    """A new amount and/or time for one payback; it's spread over their dues again, oldest first."""
    data = parse_body(PaybackPatch)
    s = get_session()
    user_id = current_user().id
    created = dues.edit_payback(s, user_id, data)
    s.commit()
    return dues.payback_json(created)


@bp.delete("/paybacks")
def delete_payback():
    """The dues it paid are owed again; its bank credit, if any, goes back to To log."""
    data = parse_body(PaybackRef)
    s = get_session()
    dues.delete_payback(s, current_user().id, data.settlement_ids)
    s.commit()
    return "", 204


# ── Money I owe ──────────────────────────────────────────────────────────────


@bp.patch("/debts/<int:debt_id>")
def edit_debt(debt_id: int):
    patch = parse_body(DebtPatch)
    s = get_session()
    user_id = current_user().id
    debt = debts.update_debt(s, user_id, debts.get_debt(s, user_id, debt_id), patch)
    s.commit()
    return debts.debt_json(debt)


@bp.delete("/debts/<int:debt_id>")
def delete_debt(debt_id: int):
    """If it was paid back, the repayment entry stays."""
    s = get_session()
    debts.delete_debt(s, debts.get_debt(s, current_user().id, debt_id))
    s.commit()
    return "", 204


# ── Bank payments set aside ──────────────────────────────────────────────────


@bp.patch("/txns/<int:txn_id>")
def set_aside_txn(txn_id: int):
    """Switch a set-aside bank payment between transfer, income and ignored, or put it back in
    To log ("pending"), in one step. One linked to an entry or payback is refused (409)."""
    data = parse_body(SetAsideIn)
    s = get_session()
    user_id = current_user().id
    txn = s.scalar(select(BankTxn).where(BankTxn.id == txn_id, BankTxn.user_id == user_id))
    if txn is None:
        raise ApiError(404, "not_found", "That bank payment isn't there any more")
    if data.status == "pending" and txn.occurred_at < now_utc() - timedelta(days=TO_LOG_DAYS):
        # To log (and the composer) only look at the last two weeks: it would vanish from both.
        raise ApiError(
            409,
            "too_old_for_to_log",
            f"To log only shows the last {TO_LOG_DAYS} days, so this would disappear from there. "
            "Log what it was from Home instead, and leave this one as it is.",
        )
    if txn.status != "pending":
        txns.resolve(s, user_id, txn_id, "pending")
    if data.status != "pending":
        txns.resolve(s, user_id, txn_id, data.status)
    s.commit()
    return txns.txn_json(txn)


# ── People ───────────────────────────────────────────────────────────────────


@bp.get("/people")
def list_people():
    """Everyone, with what they owe me and what I owe them, and how many entries they're on."""
    return {"items": people_edits.people(get_session(), current_user().id)}


@bp.patch("/people/<int:person_id>")
def change_person(person_id: int):
    """Rename, or forget UPI IDs / bank names. A name someone else has is a 409 `name_taken`
    with that person in `details`, so the app can offer to merge."""
    patch = parse_body(PersonPatch)
    s = get_session()
    user_id = current_user().id
    person = people_edits.change_person(s, user_id, people_edits.get_person(s, user_id, person_id), patch)
    s.commit()
    return people_edits.person_json(s, user_id, person.id)


@bp.post("/people/<int:person_id>/merge")
def merge_person(person_id: int):
    """Move this person's dues, debts and UPI IDs to `into_person_id`, then delete this one."""
    data = parse_body(PersonMergeIn)
    s = get_session()
    user_id = current_user().id
    into = people_edits.merge(s, user_id, people_edits.get_person(s, user_id, person_id), data.into_person_id)
    s.commit()
    return people_edits.person_json(s, user_id, into.id)


@bp.delete("/people/<int:person_id>")
def delete_person(person_id: int):
    """Only someone no entry or debt links to."""
    s = get_session()
    user_id = current_user().id
    people_edits.delete_person(s, user_id, people_edits.get_person(s, user_id, person_id))
    s.commit()
    return "", 204
