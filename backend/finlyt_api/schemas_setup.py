"""Request bodies for changing the setup things after they're saved: categories, trips, savings goals
and accounts. Amounts are integer paise."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from .schemas import AccountPatch, TripItemPatch, TripKind, _In

# ── Categories ───────────────────────────────────────────────────────────────


class CategoryIn(_In):
    name: str = Field(min_length=1, max_length=48)


class CategoryPatch(_In):
    """Only the fields sent change. `hidden: true` takes it out of the lists you pick from; entries
    that use it keep it. `hidden: false` brings it back."""

    name: str | None = Field(default=None, min_length=1, max_length=48)
    hidden: bool | None = None


class CategoryOrderIn(_In):
    """Visible categories' ids, in the order to show them. Any left out keep their order after these."""

    ids: list[int] = Field(min_length=1, max_length=200)


# ── Trips ────────────────────────────────────────────────────────────────────


class TripPatch(_In):
    """Only the fields sent change; send place or notes as null to clear them.

    New dates leave each part's day where it is unless `move_days` is true: then every dated part
    moves by as many days as the start did (the trip was put off a week). Either way, a part that
    would end up outside the trip is refused, never dropped or moved on a guess."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    place: str | None = Field(default=None, max_length=80)
    starts_on: date | None = None
    ends_on: date | None = None
    people: int | None = Field(default=None, ge=1, le=50)
    notes: str | None = Field(default=None, max_length=500)
    move_days: bool = False


class TripItemEdit(TripItemPatch):
    """TripItemPatch, plus what the part is and its day. Send day: null for the whole trip."""

    kind: TripKind | None = None
    day: date | None = None


# ── Savings goals ────────────────────────────────────────────────────────────


class DepositPatch(_In):
    """Only the fields sent change. Positive is money put in, negative is money taken back out;
    send note: null to clear it. `created_at` is when it happened (not later than now)."""

    amount_paise: int | None = None
    note: str | None = Field(default=None, max_length=120)
    created_at: datetime | None = None

    @model_validator(mode="after")
    def _not_zero(self) -> DepositPatch:
        if self.amount_paise == 0:
            raise ValueError("An amount of zero doesn't change anything")
        return self


# ── Accounts ─────────────────────────────────────────────────────────────────


class AccountEdit(AccountPatch):
    """AccountPatch, plus whether it's a bank account (UPI, cards) or cash."""

    kind: Literal["bank", "cash"] | None = None
