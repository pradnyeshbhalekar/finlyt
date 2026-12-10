"""Request bodies for changing the plan and what Finlyt remembers by hand, after they were saved.

Amounts are integer paise. In the patches only the fields sent change; for the ones that can be
cleared (a planned item's day or category, a commitment's category or notes, a habit's goal),
sending null clears them, which is told apart from leaving them out by `model_fields_set`.
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import Field, model_validator

from .schemas import CommitmentPatch, _In


class BudgetIn(_In):
    """This month's budget."""

    monthly_budget_paise: int = Field(gt=0)


class SpareIn(_In):
    """What the part of the budget my limits don't use is for; null to be asked again."""

    spare_for: Literal["cushion"] | None


class LimitsIn(_In):
    """Everyday limits from today: the usual day, and optionally bigger days (0 for one flat limit)."""

    daily_limit_paise: int = Field(gt=0)
    big_day_limit_paise: int | None = Field(default=None, gt=0)
    big_days_per_week: int = Field(default=0, ge=0, le=6)

    @model_validator(mode="after")
    def _bigger_days(self) -> LimitsIn:
        if self.big_days_per_week and (self.big_day_limit_paise or 0) <= self.daily_limit_paise:
            raise ValueError("A bigger day's limit has to be more than the usual day's")
        return self


class PlanDayIn(_In):
    """One day: a bigger day (with the plan's bigger limit, or `limit_paise` of its own) or not."""

    big: bool
    limit_paise: int | None = Field(default=None, gt=0)


class PlannedItemPatch(_In):
    description: str | None = Field(default=None, min_length=1, max_length=200)
    amount_paise: int | None = Field(default=None, gt=0)
    due_on: date | None = None
    category_id: int | None = None


class CommitmentEdit(CommitmentPatch):
    """CommitmentPatch, plus the category and notes (null clears them)."""

    category_id: int | None = None
    notes: str | None = Field(default=None, max_length=1000)


class NoteIn(_In):
    text: str = Field(min_length=1, max_length=300)


class HabitPatch(_In):
    """A habit's name, and the goal what it saves goes to (null: none)."""

    label: str | None = Field(default=None, min_length=1, max_length=60)
    goal_id: int | None = None
