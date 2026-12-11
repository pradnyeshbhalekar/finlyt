"""Paybacks: money someone returns settles their open dues, oldest expense first. A treat (they
bought me something instead of paying back) settles them the same way, with no money coming in. A
payback can be changed or deleted later; see `edit_payback`."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..errors import ApiError
from ..models import BankTxn, Due, Expense, Person, Settlement
from ..money import rupees
from ..schemas import SettlementIn
from ..schemas_money import PaybackPatch
from ..timeutil import ensure_aware, now_utc, to_ist_iso
from .expenses import sync_txn_statuses
from .people import learn_alias


def find_person(s: Session, user_id: int, name: str) -> Person | None:
    """Match a name against people's names and aliases, ignoring case and extra spaces."""
    wanted = " ".join(name.split()).lower()
    for person in s.scalars(select(Person).where(Person.user_id == user_id)):
        if person.name.lower() == wanted or wanted in (a.lower() for a in person.aliases or []):
            return person
    return None


def open_dues(s: Session, user_id: int, person_id: int) -> list[Due]:
    return list(
        s.scalars(
            select(Due)
            .join(Expense)
            .where(Expense.user_id == user_id, Due.person_id == person_id, Due.status == "open")
            .order_by(Expense.occurred_at, Due.id)
            .options(selectinload(Due.settlements))
        )
    )


def outstanding(due: Due) -> int:
    return due.amount_paise - sum(st.amount_paise for st in due.settlements)


def settle(s: Session, user_id: int, data: SettlementIn) -> list[Settlement]:
    if data.person_id is not None:
        person = s.scalar(select(Person).where(Person.id == data.person_id, Person.user_id == user_id))
    else:
        person = find_person(s, user_id, data.person_name or "")
    if person is None:
        who = data.person_name or f"person {data.person_id}"
        raise ApiError(422, "unknown_person", f"Nobody called {who} owes you money")

    txn = None
    if data.bank_txn_id is not None:
        txn = s.scalar(
            select(BankTxn).where(BankTxn.id == data.bank_txn_id, BankTxn.user_id == user_id)
        )
        if txn is None:
            raise ApiError(422, "unknown_txn", f"Bank transaction {data.bank_txn_id} doesn't exist")
        if txn.direction != "credit":
            raise ApiError(422, "txn_not_credit", "A payback has to be money coming in")
        used = s.scalar(
            select(func.coalesce(func.sum(Settlement.amount_paise), 0)).where(
                Settlement.bank_txn_id == txn.id
            )
        )
        if used + data.amount_paise > txn.amount_paise:
            raise ApiError(
                422, "txn_overallocated", f"That credit was only {rupees(txn.amount_paise)}"
            )

    if data.settled_at is not None:
        settled_at = ensure_aware(data.settled_at)
    else:
        settled_at = txn.occurred_at if txn is not None else now_utc()

    dues = open_dues(s, user_id, person.id)
    owed = sum(outstanding(d) for d in dues)
    if data.amount_paise > owed:
        raise ApiError(
            422,
            "overpaid",
            f"{person.name} owes you {rupees(owed)}, less than the {rupees(data.amount_paise)} "
            + ("the treat clears" if data.treat else "payback"),
        )

    created: list[Settlement] = []
    remaining = data.amount_paise
    for due in dues:
        take = min(outstanding(due), remaining)
        if take <= 0:
            continue
        settlement = Settlement(
            amount_paise=take,
            method="treat" if data.treat else "txn" if txn is not None else "cash",
            bank_txn_id=txn.id if txn is not None else None,
            settled_at=settled_at,
        )
        due.settlements.append(settlement)
        if outstanding(due) == 0:
            due.status = "settled"
        created.append(settlement)
        remaining -= take
        if remaining == 0:
            break

    s.flush()
    if txn is not None:
        sync_txn_statuses(s, [txn.id])
        learn_alias(person, txn.counterparty)  # remember their UPI ID
    return created


# ── Changing a payback after it's saved ──────────────────────────────────────


def payback_group(s: Session, user_id: int, settlement_ids: list[int]) -> list[Settlement]:
    """Every settlement row of one payback, as History groups them: the same person, time, method
    and bank payment. Any of its ids finds all of it, so a group cut in two by History's paging
    is still changed as a whole."""
    wanted = set(settlement_ids)
    rows = list(
        s.scalars(
            select(Settlement)
            .join(Due, Settlement.due_id == Due.id)
            .join(Expense, Due.expense_id == Expense.id)
            .where(Settlement.id.in_(wanted), Expense.user_id == user_id)
            .options(selectinload(Settlement.due))
        )
    )
    if len(rows) != len(wanted):
        raise ApiError(404, "not_found", "That payback isn't there any more")
    keys = {(st.due.person_id, st.settled_at, st.method, st.bank_txn_id) for st in rows}
    if len(keys) > 1:
        raise ApiError(422, "not_one_payback", "Those are parts of different paybacks")
    person_id, settled_at, method, txn_id = keys.pop()
    same_txn = Settlement.bank_txn_id.is_(None) if txn_id is None else Settlement.bank_txn_id == txn_id
    return list(
        s.scalars(
            select(Settlement)
            .join(Due, Settlement.due_id == Due.id)
            .join(Expense, Due.expense_id == Expense.id)
            .where(
                Expense.user_id == user_id,
                Due.person_id == person_id,
                Settlement.settled_at == settled_at,
                Settlement.method == method,
                same_txn,
            )
            .order_by(Settlement.id)
            # The due's own list is loaded so removing from it keeps `outstanding` right.
            .options(selectinload(Settlement.due).selectinload(Due.settlements))
        )
    )


def _remove(s: Session, rows: list[Settlement]) -> set[int | None]:
    """Take the rows off their dues. A due that has something left to pay again is open again."""
    txn_ids: set[int | None] = set()
    for st in rows:
        due = st.due
        txn_ids.add(st.bank_txn_id)
        due.settlements.remove(st)  # delete-orphan deletes the row
        if due.status == "settled" and outstanding(due) > 0:
            due.status = "open"
    s.flush()
    return txn_ids


def payback_json(rows: list[Settlement]) -> dict[str, Any]:
    """One payback in History's shape."""
    first = rows[0]
    what: list[str] = []
    for st in rows:
        if st.due.expense.description not in what:
            what.append(st.due.expense.description)
    return {
        "type": "payback",
        "person": first.due.person.name,
        "person_id": first.due.person_id,
        "amount_paise": sum(st.amount_paise for st in rows),
        "method": first.method,
        "bank_txn_id": first.bank_txn_id,
        "for": what,
        "settlement_ids": [st.id for st in rows],
        "at": to_ist_iso(first.settled_at),
    }


def edit_payback(s: Session, user_id: int, data: PaybackPatch) -> list[Settlement]:
    """A new amount or time: the old rows go, and the payback is spread over the person's open
    dues again, oldest first, exactly as if it had been logged that way. Same person, same bank
    payment, same kind (cash, UPI or from an import)."""
    rows = payback_group(s, user_id, data.settlement_ids)
    first = rows[0]
    person_id, method, txn_id, batch_id = first.due.person_id, first.method, first.bank_txn_id, first.import_batch_id
    amount = data.amount_paise if data.amount_paise is not None else sum(st.amount_paise for st in rows)
    settled_at = ensure_aware(data.settled_at) if data.settled_at is not None else first.settled_at
    _remove(s, rows)
    created = settle(
        s, user_id, SettlementIn(person_id=person_id, amount_paise=amount, bank_txn_id=txn_id, settled_at=settled_at)
    )
    for st in created:
        # settle() calls it cash or UPI; one from an import stays part of that import (undo takes it).
        st.method = method
        st.import_batch_id = batch_id
    s.flush()
    return created


def delete_payback(s: Session, user_id: int, settlement_ids: list[int]) -> None:
    """The dues it paid are owed again, and its bank credit, if any, goes back to To log."""
    txn_ids = _remove(s, payback_group(s, user_id, settlement_ids))
    sync_txn_statuses(s, txn_ids)
