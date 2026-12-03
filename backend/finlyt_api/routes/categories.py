"""Your categories: add one, rename it, hide it (and bring it back), and put them in order.

Everyone starts with the defaults (defaults.py). A category is never deleted: hiding one takes it
out of /meta, so out of the lists you pick from and of what the AI is offered, while the entries,
planned items and debts that use it keep it. Names are yours alone, whatever the capitals (the
table's own unique constraint is case-sensitive, so that's checked here).

Renaming a default is fine: the quick parser (services/quick_parse.py) maps words like "chai" to
default names only when that name is still one of yours, and otherwise leaves the note to Gemini.
"""

from __future__ import annotations

from flask import Blueprint
from sqlalchemy import func, select

from ..auth import current_user
from ..db import get_session
from ..errors import ApiError
from ..models import Category, Expense
from ..schemas_setup import CategoryIn, CategoryOrderIn, CategoryPatch
from ..serializers import category_json
from ..validation import parse_body

bp = Blueprint("categories", __name__)


def _all(s, user_id: int) -> list[Category]:
    """Visible ones in their order, then hidden ones."""
    return list(
        s.scalars(
            select(Category)
            .where(Category.user_id == user_id)
            .order_by(Category.is_active.desc(), Category.sort_order, Category.id)
        )
    )


def _get(s, user_id: int, category_id: int) -> Category:
    category = s.get(Category, category_id)
    if category is None or category.user_id != user_id:
        raise ApiError(404, "not_found", "That category doesn't exist")
    return category


def _tidy(name: str) -> str:
    return " ".join(name.split())


def _check_name(s, user_id: int, name: str, *, except_id: int | None = None) -> None:
    clash = s.scalar(
        select(Category).where(
            Category.user_id == user_id,
            func.lower(Category.name) == name.lower(),
            Category.id != (except_id or 0),
        )
    )
    if clash is None:
        return
    if not clash.is_active:
        # Offered back rather than made twice: the app shows "Show it again".
        raise ApiError(
            409,
            "name_hidden",
            f"{clash.name} is one of your hidden categories. Show it again instead.",
            {"id": clash.id},
        )
    raise ApiError(409, "name_taken", f"You already have a category called {clash.name}")


def _next_order(s, user_id: int) -> int:
    top = s.scalar(select(func.max(Category.sort_order)).where(Category.user_id == user_id, Category.is_active))
    return (top if top is not None else -1) + 1


def _json(c: Category, entries: int) -> dict:
    return {**category_json(c), "hidden": not c.is_active, "entry_count": entries}


def _entry_counts(s, user_id: int) -> dict[int, int]:
    rows = s.execute(
        select(Expense.category_id, func.count())
        .where(Expense.user_id == user_id, Expense.category_id.is_not(None))
        .group_by(Expense.category_id)
    ).all()
    return {cid: n for cid, n in rows}


def _listing(s, user_id: int) -> dict:
    counts = _entry_counts(s, user_id)
    return {"items": [_json(c, counts.get(c.id, 0)) for c in _all(s, user_id)]}


@bp.get("/categories")
def list_categories():
    """Every category, hidden ones too (after the visible ones), with how many entries use each."""
    return _listing(get_session(), current_user().id)


@bp.post("/categories")
def add_category():
    data = parse_body(CategoryIn)
    user = current_user()
    s = get_session()
    name = _tidy(data.name)
    _check_name(s, user.id, name)
    # The app shows icons by name (category-icon.tsx), not these; set so the reply has them.
    category = Category(user_id=user.id, name=name, emoji="", color="#64748b", sort_order=_next_order(s, user.id))
    s.add(category)
    s.commit()
    return _json(category, 0), 201


@bp.patch("/categories/<int:category_id>")
def change_category(category_id: int):
    data = parse_body(CategoryPatch)
    user = current_user()
    s = get_session()
    category = _get(s, user.id, category_id)
    if data.name is not None and _tidy(data.name) != category.name:
        name = _tidy(data.name)
        _check_name(s, user.id, name, except_id=category.id)
        category.name = name
    if data.hidden is True and category.is_active:
        visible = s.scalar(
            select(func.count()).select_from(Category).where(Category.user_id == user.id, Category.is_active)
        )
        if visible <= 1:
            raise ApiError(409, "last_category", "Keep at least one category. You can rename this one instead.")
        category.is_active = False
    elif data.hidden is False and not category.is_active:
        category.sort_order = _next_order(s, user.id)  # back at the end of the list, where you'll see it
        category.is_active = True
    s.commit()
    return _json(category, _entry_counts(s, user.id).get(category.id, 0))


@bp.put("/categories/order")
def order_categories():
    """Show the visible categories in this order. Ones not listed (added on another phone since)
    keep their order after these; hidden ones can't be ordered."""
    data = parse_body(CategoryOrderIn)
    user = current_user()
    s = get_session()
    if len(set(data.ids)) != len(data.ids):
        raise ApiError(422, "repeated_category", "A category is in the list twice")
    visible = [c for c in _all(s, user.id) if c.is_active]
    by_id = {c.id: c for c in visible}
    if unknown := [i for i in data.ids if i not in by_id]:
        raise ApiError(422, "unknown_category", f"Category {unknown[0]} isn't one of your visible categories")
    rest = [c for c in visible if c.id not in set(data.ids)]
    for order, category in enumerate([by_id[i] for i in data.ids] + rest):
        category.sort_order = order
    s.commit()
    return _listing(s, user.id)
