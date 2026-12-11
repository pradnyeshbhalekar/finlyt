"""Money I owe others.

A debt (they paid for me) is recorded but isn't spending yet. Paying it back creates an expense
linked to the payment, so the money is counted once, when it leaves my account. Deleting that
expense makes the money owed again (`expenses.delete_expense`).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..errors import ApiError
from ..models import Account, BankTxn, Debt, Expense, Person
from ..money import rupees
from ..schemas import DebtIn, ExpenseIn, PaymentIn, RepayIn
from ..schemas_money import DebtPatch
from ..timeutil import ensure_aware, now_utc, to_ist_iso
from .dues import outstanding
from .expenses import _check_category, create_expense
from .people import find_or_create_person, learn_alias


def open_debts(s: Session, user_id: int, person_id: int) -> list[Debt]:
    return list(
        s.scalars(
            select(Debt)
            .where(Debt.user_id == user_id, Debt.person_id == person_id, Debt.status == "open")
            .order_by(Debt.occurred_at, Debt.id)
        )
    )


def create_debt(s: Session, user_id: int, data: DebtIn) -> Debt:
    if data.person_id is not None:
        person = s.scalar(select(Person).where(Person.id == data.person_id, Person.user_id == user_id))
        if person is None:
            raise ApiError(422, "unknown_person", f"Person {data.person_id} doesn't exist")
    else:
        person = find_or_create_person(s, user_id, data.person_name or "")
    debt = Debt(
        user_id=user_id,
        person_id=person.id,
        description=data.description,
        category_id=data.category_id,
        amount_paise=data.amount_paise,
        occurred_at=ensure_aware(data.occurred_at) if data.occurred_at else now_utc(),
        note_raw=data.note_raw,
    )
    s.add(debt)
    s.flush()
    return debt


def repay(
    s: Session,
    user_id: int,
    person: Person,
    amount_paise: int,
    *,
    account_id: int,
    txn: BankTxn | None,
    when: datetime,
    note: str | None = None,
) -> Expense:
    """Settle what I owe `person` with one payment: one debt of exactly that amount, or all of them."""
    debts = open_debts(s, user_id, person.id)
    owed = sum(d.amount_paise for d in debts)
    single = next((d for d in debts if d.amount_paise == amount_paise), None)
    chosen = [single] if single else (debts if debts and owed == amount_paise else [])
    if not chosen:
        raise ApiError(
            422, "repay_mismatch", f"You owe {person.name} {rupees(owed)}, not {rupees(amount_paise)}"
        )
    what = chosen[0].description if len(chosen) == 1 else "what you owed"
    expense = create_expense(
        s,
        user_id,
        ExpenseIn(
            occurred_at=when,
            description=f"{what} · paid back {person.name}"[:200],
            category_id=chosen[0].category_id if len(chosen) == 1 else None,
            payments=[PaymentIn(account_id=account_id, amount_paise=amount_paise, bank_txn_id=txn.id if txn else None)],
            note_raw=note,
        ),
        source="log",
    )
    for debt in chosen:
        debt.status = "settled"
        debt.settled_at = when
        debt.expense_id = expense.id
    s.flush()
    return expense


def treat_back(s: Session, user_id: int, person: Person, amount_paise: int, *, when: datetime) -> list[Debt]:
    """I treated `person` instead of paying them back: it clears `amount_paise` of what I owe them,
    oldest first. No repayment expense is made (the treat, if I paid for it, is its own expense).
    A debt only partly cleared is split: the cleared part is settled, the rest stays owed."""
    debts = open_debts(s, user_id, person.id)
    owed = sum(d.amount_paise for d in debts)
    if not debts:
        raise ApiError(422, "unknown_person", f"You don't owe {person.name} anything")
    if amount_paise > owed:
        raise ApiError(
            422, "repay_mismatch", f"You owe {person.name} {rupees(owed)}, less than the {rupees(amount_paise)} the treat clears"
        )
    settled: list[Debt] = []
    remaining = amount_paise
    for debt in debts:
        if remaining == 0:
            break
        if debt.amount_paise > remaining:
            part = Debt(
                user_id=user_id,
                person_id=debt.person_id,
                description=debt.description,
                category_id=debt.category_id,
                amount_paise=remaining,
                occurred_at=debt.occurred_at,
                note_raw=debt.note_raw,
            )
            s.add(part)
            debt.amount_paise -= remaining
            debt = part
        debt.status = "settled"
        debt.settled_at = when
        debt.settled_by = "treat"
        remaining -= debt.amount_paise
        settled.append(debt)
    s.flush()
    return settled


def _person_i_owe(s: Session, user_id: int, data: RepayIn) -> Person:
    if data.person_id is not None:
        person = s.scalar(select(Person).where(Person.id == data.person_id, Person.user_id == user_id))
    else:
        from .dues import find_person

        person = find_person(s, user_id, data.person_name or "")
    if person is None:
        raise ApiError(422, "unknown_person", f"You don't owe {data.person_name or 'them'} anything")
    return person


def repay_from_request(s: Session, user_id: int, data: RepayIn, note: str | None) -> Expense | None:
    """Paying back by money makes a repayment expense; by a treat, none (returns None)."""
    person = _person_i_owe(s, user_id, data)
    if data.treat:
        treat_back(s, user_id, person, data.amount_paise, when=ensure_aware(data.paid_at) if data.paid_at else now_utc())
        return None
    txn = None
    if data.bank_txn_id is not None:
        txn = s.scalar(select(BankTxn).where(BankTxn.id == data.bank_txn_id, BankTxn.user_id == user_id))
        if txn is None or txn.direction != "debit":
            raise ApiError(422, "unknown_txn", "Paying someone back has to be money going out")
        account_id = txn.account_id
        when = txn.occurred_at
    else:
        cash = s.scalar(select(Account).where(Account.user_id == user_id, Account.kind == "cash"))
        account_id = data.account_id or (cash.id if cash else None)
        if account_id is None:
            raise ApiError(422, "no_account", "Say which account you paid from")
        when = ensure_aware(data.paid_at) if data.paid_at else now_utc()
    expense = repay(s, user_id, person, data.amount_paise, account_id=account_id, txn=txn, when=when, note=note)
    if txn is not None:
        learn_alias(person, txn.counterparty)  # remember their UPI ID
    return expense


def balances(s: Session, user_id: int) -> dict:
    """Who owes me (open dues) and whom I owe (open debts), per person."""
    from ..models import Due
    from sqlalchemy.orm import selectinload

    owed_to_me: dict[int, dict] = {}
    dues = s.scalars(
        select(Due)
        .join(Expense)
        .where(Expense.user_id == user_id, Due.status == "open")
        .options(selectinload(Due.person), selectinload(Due.settlements), selectinload(Due.expense))
        .order_by(Expense.occurred_at)
    )
    for d in dues:
        left = outstanding(d)
        if left <= 0:
            continue
        row = owed_to_me.setdefault(d.person_id, {"person_id": d.person_id, "name": d.person.name, "amount_paise": 0, "items": []})
        row["amount_paise"] += left
        row["items"].append({"expense_id": d.expense_id, "description": d.expense.description, "amount_paise": left})
    i_owe: dict[int, dict] = {}
    for debt in s.scalars(
        select(Debt).where(Debt.user_id == user_id, Debt.status == "open").order_by(Debt.occurred_at)
    ):
        row = i_owe.setdefault(debt.person_id, {"person_id": debt.person_id, "name": debt.person.name, "amount_paise": 0, "items": []})
        row["amount_paise"] += debt.amount_paise
        row["items"].append({"debt_id": debt.id, "description": debt.description, "amount_paise": debt.amount_paise})
    order = lambda rows: sorted(rows.values(), key=lambda r: -r["amount_paise"])  # noqa: E731
    return {"owed_to_me": order(owed_to_me), "i_owe": order(i_owe)}


# ── Changing money I owe after it's saved ────────────────────────────────────


def debt_json(d: Debt) -> dict[str, Any]:
    """One debt in History's shape (`at` is when they paid for me)."""
    return {
        "type": "debt",
        "id": d.id,
        "person": d.person.name,
        "person_id": d.person_id,
        "amount_paise": d.amount_paise,
        "description": d.description,
        "category_id": d.category_id,
        "status": d.status,
        "settled_at": to_ist_iso(d.settled_at),
        # "treat" when I treated them instead of paying back.
        "settled_by": d.settled_by,
        # The expense that paid it back, while it's settled.
        "expense_id": d.expense_id,
        "at": to_ist_iso(d.occurred_at),
    }


def get_debt(s: Session, user_id: int, debt_id: int) -> Debt:
    debt = s.scalar(
        select(Debt).where(Debt.id == debt_id, Debt.user_id == user_id).options(selectinload(Debt.person))
    )
    if debt is None:
        raise ApiError(404, "not_found", "That isn't there any more")
    return debt


def update_debt(s: Session, user_id: int, debt: Debt, patch: DebtPatch) -> Debt:
    """Only the fields sent change. Once it's paid back, who and how much stay as they are: the
    repayment expense was made for exactly that, so changing them would leave the two disagreeing."""
    fields = patch.model_fields_set
    if debt.status == "settled":
        new_person = (patch.person_id is not None and patch.person_id != debt.person_id) or (
            patch.person_name is not None and " ".join(patch.person_name.split()).lower() != debt.person.name.lower()
        )
        new_amount = patch.amount_paise is not None and patch.amount_paise != debt.amount_paise
        if (new_person or new_amount) and debt.settled_by == "treat":
            raise ApiError(
                409,
                "debt_settled",
                f"You treated {debt.person.name} for this, so who and how much stay as they are. "
                "To change them, delete it and add it again.",
            )
        if new_person or new_amount:
            raise ApiError(
                409,
                "debt_settled",
                f"You've paid {debt.person.name} back for this, so who and how much stay as they are. "
                "To change them, delete the repayment entry first; then it's owed again.",
            )
    if patch.person_id is not None:
        person = s.scalar(select(Person).where(Person.id == patch.person_id, Person.user_id == user_id))
        if person is None:
            raise ApiError(422, "unknown_person", f"Person {patch.person_id} doesn't exist")
        debt.person = person
    elif patch.person_name is not None:
        debt.person = find_or_create_person(s, user_id, patch.person_name)
    if patch.amount_paise is not None:
        debt.amount_paise = patch.amount_paise
    if patch.description is not None:
        debt.description = patch.description
    if "category_id" in fields:
        _check_category(s, user_id, patch.category_id)
        debt.category_id = patch.category_id
    if patch.occurred_at is not None:
        debt.occurred_at = ensure_aware(patch.occurred_at)
    if "note_raw" in fields:
        debt.note_raw = patch.note_raw
    s.flush()
    return debt


def delete_debt(s: Session, debt: Debt) -> None:
    """Forget it. If it was paid back, that repayment stays: the money did leave the account."""
    s.delete(debt)
    s.flush()
