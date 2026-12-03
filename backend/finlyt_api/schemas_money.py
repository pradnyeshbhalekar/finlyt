"""Request bodies for fixing money records after they're saved: paybacks, money I owe, bank
payments set aside, and people. Amounts are integer paise."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field, model_validator

from .schemas import _In


class PaybackRef(_In):
    """One payback as History shows it. It may be several settlement rows (one per due it paid);
    any of them identifies the whole payback."""

    settlement_ids: list[int] = Field(min_length=1, max_length=200)


class PaybackPatch(PaybackRef):
    """A new amount and/or time. The payback is spread over their dues again, oldest first."""

    amount_paise: int | None = Field(default=None, gt=0)
    settled_at: datetime | None = None

    @model_validator(mode="after")
    def _something_changes(self) -> PaybackPatch:
        if self.amount_paise is None and self.settled_at is None:
            raise ValueError("give amount_paise or settled_at")
        return self


class DebtPatch(_In):
    """Only the fields you send change. Who it's owed to: an existing person_id or a name."""

    person_id: int | None = None
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    amount_paise: int | None = Field(default=None, gt=0)
    description: str | None = Field(default=None, min_length=1, max_length=200)
    category_id: int | None = None
    occurred_at: datetime | None = None
    note_raw: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _one_person_at_most(self) -> DebtPatch:
        if self.person_id is not None and self.person_name is not None:
            raise ValueError("give person_id or person_name, not both")
        return self


class SetAsideIn(_In):
    """What a bank payment set aside really was, or "pending" to put it back in To log."""

    status: Literal["transfer", "income", "ignored", "pending"]


class PersonPatch(_In):
    name: str | None = Field(default=None, min_length=1, max_length=64)
    # UPI IDs or bank names that shouldn't match this person any more.
    remove_aliases: list[str] = Field(default_factory=list, max_length=50)


class PersonMergeIn(_In):
    """Move everything of this person's to `into_person_id`, then delete this one."""

    into_person_id: int
