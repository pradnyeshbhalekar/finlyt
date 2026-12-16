"""Request bodies and query strings. Amounts are integer paise."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class GoogleLoginIn(_In):
    id_token: str = Field(min_length=20, max_length=4096)
    device: str | None = Field(default=None, max_length=120)


class PaymentIn(_In):
    account_id: int
    amount_paise: int = Field(gt=0)
    bank_txn_id: int | None = None


class DueIn(_In):
    """Someone owes me part of this expense. Give an existing person_id or a name."""

    person_id: int | None = None
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    amount_paise: int = Field(gt=0)

    @model_validator(mode="after")
    def _exactly_one_person(self) -> DueIn:
        if (self.person_id is None) == (self.person_name is None):
            raise ValueError("give exactly one of person_id or person_name")
        return self


class ExpenseIn(_In):
    occurred_at: datetime
    description: str = Field(min_length=1, max_length=200)
    category_id: int | None = None
    payments: list[PaymentIn] = Field(min_length=1)
    dues: list[DueIn] = Field(default_factory=list)
    # Defaults to total paid minus dues.
    my_share_paise: int | None = Field(default=None, ge=0)
    note_raw: str | None = Field(default=None, max_length=4000)

    @property
    def total_paise(self) -> int:
        return sum(p.amount_paise for p in self.payments)

    @model_validator(mode="after")
    def _balanced(self) -> ExpenseIn:
        dues = sum(d.amount_paise for d in self.dues)
        if dues > self.total_paise:
            raise ValueError("dues add up to more than the total paid")
        if self.my_share_paise is None:
            self.my_share_paise = self.total_paise - dues
        elif self.my_share_paise + dues != self.total_paise:
            raise ValueError("my_share_paise plus dues must equal the total paid")
        return self


class ExpensePatch(_In):
    """Only the fields you send change. Sending payments or dues replaces them."""

    occurred_at: datetime | None = None
    description: str | None = Field(default=None, min_length=1, max_length=200)
    category_id: int | None = None
    payments: list[PaymentIn] | None = Field(default=None, min_length=1)
    dues: list[DueIn] | None = None
    my_share_paise: int | None = Field(default=None, ge=0)
    note_raw: str | None = Field(default=None, max_length=4000)


class DateRangeQuery(BaseModel):
    """IST dates, both inclusive."""

    model_config = ConfigDict(extra="ignore")
    from_: date | None = Field(default=None, alias="from")
    to: date | None = None


class ExpenseListQuery(DateRangeQuery):
    category_id: int | None = None
    account_id: int | None = None
    limit: int = Field(default=100, ge=1, le=500)
    offset: int = Field(default=0, ge=0)


class SettlementIn(_In):
    """Someone paying me back. It settles their open dues, oldest first."""

    person_id: int | None = None
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    amount_paise: int = Field(gt=0)
    # The UPI/bank credit it arrived as; none means cash.
    bank_txn_id: int | None = None
    settled_at: datetime | None = None
    # They treated me instead of paying the money back: it clears `amount_paise` of what they owe,
    # with no money coming in.
    treat: bool = False

    @model_validator(mode="after")
    def _exactly_one_person(self) -> SettlementIn:
        if (self.person_id is None) == (self.person_name is None):
            raise ValueError("give exactly one of person_id or person_name")
        if self.treat and self.bank_txn_id is not None:
            raise ValueError("a treat has no bank payment")
        return self


class DebtIn(_In):
    """Money I owe someone (they paid for me). Give an existing person_id or a name."""

    person_id: int | None = None
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    amount_paise: int = Field(gt=0)
    description: str = Field(min_length=1, max_length=200)
    category_id: int | None = None
    occurred_at: datetime | None = None
    note_raw: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _exactly_one_person(self) -> DebtIn:
        if (self.person_id is None) == (self.person_name is None):
            raise ValueError("give exactly one of person_id or person_name")
        return self


class RepayIn(_In):
    """Me paying back what I owed: by a UPI debit (bank_txn_id) or cash/another account."""

    person_id: int | None = None
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    amount_paise: int = Field(gt=0)
    bank_txn_id: int | None = None
    account_id: int | None = None
    paid_at: datetime | None = None
    # I treated them instead of paying back: it clears `amount_paise` of what I owe them (all of
    # it, or part), and makes no repayment expense. The treat itself is logged as its own expense.
    treat: bool = False

    @model_validator(mode="after")
    def _exactly_one_person(self) -> RepayIn:
        if (self.person_id is None) == (self.person_name is None):
            raise ValueError("give exactly one of person_id or person_name")
        if self.treat and (self.bank_txn_id is not None or self.account_id is not None):
            raise ValueError("a treat has no bank payment or account")
        return self


class ProposeIn(_In):
    """JSON form of POST /api/log/propose (text only). Voice notes come as multipart."""

    text: str | None = Field(default=None, max_length=4000)
    txn_ids: list[int] | None = Field(default=None, max_length=60)


class UpiPayIn(_In):
    """POST /api/log/upi: a payment made with Scan & pay (a QR scanned in the app, paid in a UPI app)."""

    amount_paise: int = Field(gt=0, le=10_00_000_00)
    payee_vpa: str = Field(min_length=3, max_length=256, pattern=r"^[^@\s]+@[^@\s]+$")
    payee_name: str | None = Field(default=None, max_length=120)
    # The QR's merchant category code ("5812"); "0000" or nothing for a person's QR.
    merchant_code: str | None = Field(default=None, max_length=8)
    account_id: int
    note: str | None = Field(default=None, max_length=500)
    paid_at: datetime | None = None


class LogCommitIn(_In):
    """A reviewed proposal, saved in one database transaction."""

    expenses: list[ExpenseIn] = Field(default_factory=list, max_length=50)
    settlements: list[SettlementIn] = Field(default_factory=list, max_length=20)
    transfers: list[int] = Field(default_factory=list, max_length=60)
    ignored: list[int] = Field(default_factory=list, max_length=60)
    debts: list[DebtIn] = Field(default_factory=list, max_length=20)
    repayments: list[RepayIn] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def _something_to_save(self) -> LogCommitIn:
        if not (
            self.expenses or self.settlements or self.transfers or self.ignored or self.debts or self.repayments
        ):
            raise ValueError("nothing to save")
        if set(self.transfers) & set(self.ignored):
            raise ValueError("a transaction can't be both a transfer and ignored")
        resolved = set(self.transfers) | set(self.ignored)
        paid = {p.bank_txn_id for e in self.expenses for p in e.payments if p.bank_txn_id}
        paid |= {st.bank_txn_id for st in self.settlements if st.bank_txn_id}
        paid |= {r.bank_txn_id for r in self.repayments if r.bank_txn_id}
        if resolved & paid:
            raise ValueError("a transaction marked as transfer or ignored is also used for a payment")
        return self


class ChatMessageIn(_In):
    role: Literal["user", "finlyt"]
    text: str = Field(min_length=1, max_length=2000)


class PlanChatIn(_In):
    """The check-in conversation so far (empty to start it)."""

    messages: list[ChatMessageIn] = Field(default_factory=list, max_length=40)


class PlannedItemIn(_In):
    description: str = Field(min_length=1, max_length=200)
    amount_paise: int = Field(gt=0)
    due_on: date | None = None
    category_id: int | None = None


class PlanIn(_In):
    """A plan the user confirmed: this month's budget, limits from today, planned items.

    `daily_limit_paise` is the usual day; `big_day_limit_paise` and `big_days_per_week` are the
    optional bigger days (leave them out, or 0, for one flat limit).
    """

    monthly_budget_paise: int = Field(gt=0)
    daily_limit_paise: int = Field(gt=0)
    big_day_limit_paise: int | None = Field(default=None, gt=0)
    big_days_per_week: int = Field(default=0, ge=0, le=6)
    planned_items: list[PlannedItemIn] = Field(default_factory=list, max_length=40)
    notes: str | None = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def _bigger_days(self) -> PlanIn:
        if self.big_days_per_week and (self.big_day_limit_paise or 0) <= self.daily_limit_paise:
            raise ValueError("A bigger day's limit has to be more than the usual day's")
        return self


class FeedbackIn(_In):
    """Feedback from the app: what kind, the message, and which app and phone it came from."""

    kind: Literal["idea", "problem", "praise"] = "idea"
    message: str = Field(min_length=2, max_length=4000)
    app_version: str | None = Field(default=None, max_length=20)
    device: str | None = Field(default=None, max_length=80)


class CheckInIn(_In):
    """The weekly check-in day, Monday 0 to Sunday 6."""

    weekday: int = Field(ge=0, le=6)


class TxnResolveIn(_In):
    status: Literal["transfer", "ignored", "income", "pending"]


# ── Import from an AI chat ───────────────────────────────────────────────────

ImportSource = Literal["claude", "chatgpt", "gemini", "other"]


class ImportPreviewIn(_In):
    """The AI chat's reply, pasted in."""

    text: str = Field(min_length=2, max_length=1_000_000)
    source: ImportSource = "other"


class ImportDueIn(_In):
    person_name: str = Field(min_length=1, max_length=64)
    amount_paise: int = Field(gt=0)


class ImportEntryIn(_In):
    """One entry from the preview, as the user kept it."""

    kind: Literal["expense", "payback", "owe", "repay"]
    occurred_at: datetime
    description: str = Field(min_length=1, max_length=200)
    category_id: int | None = None
    amount_paise: int = Field(gt=0)
    my_share_paise: int | None = Field(default=None, ge=0)
    payments: list[PaymentIn] = Field(default_factory=list, max_length=6)
    dues: list[ImportDueIn] = Field(default_factory=list, max_length=12)
    person_name: str | None = Field(default=None, min_length=1, max_length=64)
    note_raw: str | None = Field(default=None, max_length=4000)

    @model_validator(mode="after")
    def _complete(self) -> ImportEntryIn:
        if self.kind == "expense" and not self.payments:
            raise ValueError("an expense needs how it was paid")
        if self.kind != "expense" and not self.person_name:
            raise ValueError(f"a {self.kind} needs a person")
        return self


class ImportCommitIn(_In):
    """The kept entries, and the plan from the chat if it's being brought in too."""

    source: ImportSource = "other"
    raw_text: str | None = Field(default=None, max_length=1_000_000)
    entries: list[ImportEntryIn] = Field(default_factory=list, max_length=3000)
    plan: PlanIn | None = None

    @model_validator(mode="after")
    def _something(self) -> ImportCommitIn:
        if not self.entries and self.plan is None:
            raise ValueError("Nothing to import")
        return self


# ── What Finlyt remembers ────────────────────────────────────────────────────


class IncomeIn(_In):
    monthly_income_paise: int = Field(gt=0)
    note: str | None = Field(default=None, max_length=200)


class IncomeRuleIn(_In):
    min_income_paise: int = Field(ge=0)
    monthly_paise: int = Field(gt=0)


class CommitmentIn(_In):
    title: str = Field(min_length=1, max_length=120)
    monthly_paise: int = Field(gt=0)
    category_id: int | None = None
    total_paise: int | None = Field(default=None, gt=0)
    paid_before_paise: int | None = Field(default=None, ge=0)
    rules: list[IncomeRuleIn] | None = Field(default=None, max_length=6)
    match_words: list[str] | None = Field(default=None, max_length=8)
    notes: str | None = Field(default=None, max_length=1000)


class CommitmentPatch(_In):
    title: str | None = Field(default=None, min_length=1, max_length=120)
    monthly_paise: int | None = Field(default=None, gt=0)
    total_paise: int | None = Field(default=None, ge=0)
    paid_before_paise: int | None = Field(default=None, ge=0)
    rules: list[IncomeRuleIn] | None = Field(default=None, max_length=6)
    # The words I use when I log paying it; payments are counted by these.
    match_words: list[str] | None = Field(default=None, max_length=8)
    active: bool | None = None


# ── Accounts ─────────────────────────────────────────────────────────────────


class AccountIn(_In):
    name: str = Field(min_length=1, max_length=40)
    kind: Literal["bank", "cash"] = "bank"
    is_primary: bool = False


class AccountPatch(_In):
    """Only the fields sent change. `is_primary: true` makes it the usual account."""

    name: str | None = Field(default=None, min_length=1, max_length=40)
    is_primary: bool | None = None


# ── Savings goals ────────────────────────────────────────────────────────────


class GoalIn(_In):
    name: str = Field(min_length=1, max_length=80)
    target_paise: int = Field(gt=0)
    due_on: date | None = None


class GoalPatch(_In):
    """Only the fields sent change. Send due_on: null to clear the date."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    target_paise: int | None = Field(default=None, gt=0)
    due_on: date | None = None
    archived: bool | None = None


class DepositIn(_In):
    """Money put towards a goal (positive) or taken back out (negative)."""

    amount_paise: int
    note: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def _not_zero(self) -> DepositIn:
        if self.amount_paise == 0:
            raise ValueError("An amount of zero doesn't change anything")
        return self


class HabitRuleIn(_In):
    """What I decided about a small habit. A limit needs times_per_week (0 = stop) or a weekly
    budget (paise_per_week, for food delivery)."""

    status: Literal["limit", "keep", "need", "later"]
    times_per_week: int | None = Field(default=None, ge=0, le=50)
    paise_per_week: int | None = Field(default=None, gt=0)
    label: str | None = Field(default=None, min_length=1, max_length=60)
    goal_id: int | None = None
    note: str | None = Field(default=None, max_length=300, description="Also remember this (memory note)")

    @model_validator(mode="after")
    def _limit_has_a_number(self) -> HabitRuleIn:
        if self.status == "limit" and self.times_per_week is None and self.paise_per_week is None:
            raise ValueError("a limit needs times_per_week or paise_per_week")
        return self


class SavingTargetIn(_In):
    """My own monthly saving target, or null to follow Finlyt's suggestion."""

    target_paise: int | None = Field(gt=0)
    # With no amount: this share of my take-home income, in percent.
    percent: int | None = Field(default=None, ge=1, le=90)


TripKind = Literal[
    "travel", "travel_snacks", "stay", "breakfast", "brunch", "lunch", "snacks", "dinner", "activity", "other"
]


class TripChatIn(_In):
    """The trip budget conversation so far (empty to start it)."""

    messages: list[ChatMessageIn] = Field(default_factory=list, max_length=60)


class TripItemIn(_In):
    kind: TripKind
    day: date | None = None
    label: str = Field(min_length=1, max_length=80)
    status: Literal["to_spend", "sorted"] = "to_spend"
    limit_paise: int = Field(default=0, ge=0)
    paid_paise: int = Field(default=0, ge=0)
    paid_logged: bool | None = None
    estimate: bool = False


class TripIn(_In):
    """A trip budget the user confirmed."""

    name: str = Field(min_length=1, max_length=80)
    place: str | None = Field(default=None, max_length=80)
    starts_on: date
    ends_on: date
    people: int = Field(default=1, ge=1, le=50)
    notes: str | None = Field(default=None, max_length=500)
    items: list[TripItemIn] = Field(min_length=1, max_length=60)

    @model_validator(mode="after")
    def _dates(self) -> TripIn:
        if self.ends_on < self.starts_on:
            raise ValueError("The trip ends before it starts")
        if (self.ends_on - self.starts_on).days > 60:
            raise ValueError("A trip can be at most 60 days")
        for item in self.items:
            if item.day is not None and not (self.starts_on <= item.day <= self.ends_on):
                raise ValueError(f"{item.label} is dated outside the trip")
        return self


class TripItemPatch(_In):
    """Only the fields you send change. Changing the limit yourself makes it no longer an estimate."""

    label: str | None = Field(default=None, min_length=1, max_length=80)
    status: Literal["to_spend", "sorted"] | None = None
    limit_paise: int | None = Field(default=None, ge=0)
    paid_paise: int | None = Field(default=None, ge=0)
    paid_logged: bool | None = None
    estimate: bool | None = None


class TripLogPaidIn(_In):
    """Log what was paid ahead for a part of a trip (a stay's advance) as an entry."""

    account_id: int
    occurred_at: datetime


class ExpenseTripIn(_In):
    """Which trip, and which part of it, an entry belongs to. Both null: not part of any trip."""

    trip_id: int | None = None
    trip_item_id: int | None = None
