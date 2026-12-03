"""People, after the fact: see them with what they owe and what I owe them, rename them, forget a
UPI ID or bank name they were matched by, merge two that are the same person, and delete one
nothing links to.

Merging is never automatic. Renaming to a name someone else already has is refused with that
person's id, and the app asks before calling `merge`."""

from __future__ import annotations

from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import Debt, Due, Expense, Person
from ..schemas_money import PersonPatch
from .debts import balances


def get_person(s: Session, user_id: int, person_id: int) -> Person:
    person = s.scalar(select(Person).where(Person.id == person_id, Person.user_id == user_id))
    if person is None:
        raise ApiError(404, "not_found", "That person isn't there any more")
    return person


def _counts(s: Session, user_id: int) -> tuple[dict[int, int], dict[int, int]]:
    """How many dues (entries they owe me part of) and debts (I owe them) each person is on."""
    dues = s.execute(
        select(Due.person_id, func.count()).join(Expense).where(Expense.user_id == user_id).group_by(Due.person_id)
    )
    debts = s.execute(select(Debt.person_id, func.count()).where(Debt.user_id == user_id).group_by(Debt.person_id))
    return {pid: n for pid, n in dues}, {pid: n for pid, n in debts}


def people(s: Session, user_id: int) -> list[dict[str, Any]]:
    dues, debts = _counts(s, user_id)
    money = balances(s, user_id)
    owes_me = {r["person_id"]: r["amount_paise"] for r in money["owed_to_me"]}
    i_owe = {r["person_id"]: r["amount_paise"] for r in money["i_owe"]}
    rows = s.scalars(select(Person).where(Person.user_id == user_id).order_by(func.lower(Person.name), Person.id))
    return [
        {
            "id": p.id,
            "name": p.name,
            "aliases": list(p.aliases or []),
            "owes_me_paise": owes_me.get(p.id, 0),
            "i_owe_paise": i_owe.get(p.id, 0),
            "dues_count": dues.get(p.id, 0),
            "debts_count": debts.get(p.id, 0),
        }
        for p in rows
    ]


def person_json(s: Session, user_id: int, person_id: int) -> dict[str, Any]:
    return next(p for p in people(s, user_id) if p["id"] == person_id)


def change_person(s: Session, user_id: int, person: Person, patch: PersonPatch) -> Person:
    if patch.name is not None:
        clean = " ".join(patch.name.split())
        other = s.scalar(
            select(Person).where(
                Person.user_id == user_id, func.lower(Person.name) == clean.lower(), Person.id != person.id
            )
        )
        if other is not None:
            # The app offers to merge; it never happens by itself.
            raise ApiError(
                409,
                "name_taken",
                f"You already have someone called {other.name}",
                details={"person_id": other.id, "name": other.name},
            )
        person.name = clean
    if patch.remove_aliases:
        drop = {a.strip().lower() for a in patch.remove_aliases}
        person.aliases = [a for a in person.aliases or [] if a not in drop]  # reassign so SQLAlchemy sees it
    s.flush()
    return person


def merge(s: Session, user_id: int, person: Person, into_id: int) -> Person:
    """`person` and `into_id` are the same person: their dues, debts and UPI IDs move over, this
    one's name is kept as a way to find them ("Rahul K gave 200 back" still works), and this
    one is deleted. The other keeps their name."""
    if into_id == person.id:
        raise ApiError(422, "same_person", "That's the same person")
    into = s.scalar(select(Person).where(Person.id == into_id, Person.user_id == user_id))
    if into is None:
        raise ApiError(404, "not_found", "The person to merge into isn't there any more")
    s.execute(update(Due).where(Due.person_id == person.id).values(person_id=into.id))
    s.execute(update(Debt).where(Debt.user_id == user_id, Debt.person_id == person.id).values(person_id=into.id))
    aliases = list(into.aliases or [])
    for alias in [*(person.aliases or []), person.name.strip().lower()[:128]]:
        if alias and alias != into.name.lower() and alias not in aliases:
            aliases.append(alias)
    into.aliases = aliases
    s.delete(person)
    s.flush()
    return into


def delete_person(s: Session, user_id: int, person: Person) -> None:
    dues, debts = _counts(s, user_id)
    used = dues.get(person.id, 0) + debts.get(person.id, 0)
    if used:
        raise ApiError(
            409,
            "person_in_use",
            f"{person.name} is on {used} {'entry' if used == 1 else 'entries'}, so they can't be deleted. "
            "If they're someone else you know, rename them to that name to merge the two.",
        )
    s.delete(person)
    s.flush()
