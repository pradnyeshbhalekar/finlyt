"""What Finlyt remembers about my money (income, commitments, notes), to see and correct."""

from __future__ import annotations

from flask import Blueprint, request

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..schemas import CommitmentIn, IncomeIn
from ..schemas_plan import CommitmentEdit, NoteIn
from ..services import memory
from ..validation import parse_body

bp = Blueprint("memory", __name__)


def _done(s, user_id: int, updates=()):
    s.commit()
    return {**memory.profile_json(s, user_id), "updates": [u.json() for u in updates if u]}


@bp.get("/memory")
def show():
    s = get_session()
    return memory.profile_json(s, current_user().id)


@bp.put("/memory/income")
def set_income():
    data = parse_body(IncomeIn)
    s = get_session()
    user_id = current_user().id
    return _done(s, user_id, memory.set_income(s, user_id, data.monthly_income_paise, data.note))


@bp.delete("/memory/income")
def forget_income():
    s = get_session()
    user_id = current_user().id
    profile = memory.get_profile(s, user_id)
    if profile is not None:
        profile.monthly_income_paise = None
        profile.income_note = None
    return _done(s, user_id)


@bp.post("/memory/commitments")
def add_commitment():
    """Remember a commitment. One with the same name is changed instead, unless `?only_new=1`
    (added by hand), which answers 409 `commitment_exists` so the app can ask which I meant."""
    data = parse_body(CommitmentIn)
    s = get_session()
    user_id = current_user().id
    if request.args.get("only_new"):
        same = memory.find_commitment(s, user_id, data.title)
        if same is not None:
            raise ApiError(409, "commitment_exists", f"You already have “{same.title}”.", {"id": same.id})
    _, update = memory.save_commitment(
        s,
        user_id,
        title=data.title,
        monthly_paise=data.monthly_paise,
        category_id=data.category_id,
        total_paise=data.total_paise,
        paid_before_paise=data.paid_before_paise,
        rules=[r.model_dump() for r in data.rules] if data.rules is not None else None,
        match_words=data.match_words,
        notes=data.notes,
    )
    return _done(s, user_id, [update]), 201


@bp.patch("/memory/commitments/<int:commitment_id>")
def change_commitment(commitment_id: int):
    """Only the fields sent change. A null category_id or notes clears it; total_paise 0 clears the total."""
    data = parse_body(CommitmentEdit)
    s = get_session()
    user_id = current_user().id
    c = memory.get_commitment(s, user_id, commitment_id)
    changes = {f: getattr(data, f) for f in data.model_fields_set}
    if data.rules is not None:
        changes["rules"] = [r.model_dump() for r in data.rules]
    memory.change_commitment(s, user_id, c, changes)
    return _done(s, user_id)


@bp.delete("/memory/commitments/<int:commitment_id>")
def delete_commitment(commitment_id: int):
    s = get_session()
    user_id = current_user().id
    s.delete(memory.get_commitment(s, user_id, commitment_id))
    return _done(s, user_id)


@bp.delete("/memory/notes/<int:note_id>")
def delete_note(note_id: int):
    s = get_session()
    user_id = current_user().id
    s.delete(memory.get_note(s, user_id, note_id))
    return _done(s, user_id)


@bp.post("/memory/notes")
def add_note():
    data = parse_body(NoteIn)
    s = get_session()
    user_id = current_user().id
    return _done(s, user_id, [memory.add_note(s, user_id, data.text)]), 201


@bp.patch("/memory/notes/<int:note_id>")
def change_note(note_id: int):
    data = parse_body(NoteIn)
    s = get_session()
    user_id = current_user().id
    memory.change_note(s, user_id, note_id, data.text)
    return _done(s, user_id)
