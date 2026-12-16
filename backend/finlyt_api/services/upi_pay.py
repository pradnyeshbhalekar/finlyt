"""A payment made with Scan & pay becomes a proposal.

The app scanned a UPI QR, a payment app on the phone paid it, and the app sends what it knows for
certain: the amount, who was paid (the QR's name and UPI ID), the account it left and when. So
none of those are guessed here, and the usual resolve step, the check and /api/log/commit all work
unchanged:
- no note: read by rules, like a pasted bank SMS. One expense described by who was paid, in a
  category from the payee's name or the QR's merchant code. When neither says what it was for,
  `ask_category` is set and the app asks, with categories to tap. A payment to someone I owe
  exactly that much is me paying them back instead.
- a simple note ("chai", "chai 40, samosa 80"): the note names the entry, still by rules.
- any other note ("dinner, split with Rahul"): Gemini reads it, then the amount, the account and
  the time are put back to what was really paid.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from ..counterparty import display_name
from ..errors import ApiError
from ..gemini import GExpense, GPayment, GProposal, GRepay, get_proposer
from ..models import Account
from ..money import rupees, to_paise
from ..schemas import UpiPayIn
from ..timeutil import IST, ensure_aware
from . import proposals, quick_parse
from .quick_parse import category_for
from .sms_paste import brand_of, person_for

log = logging.getLogger(__name__)

# A flight answered much later ("did it go through?") keeps its own time, within reason.
OLDEST = timedelta(days=31)

# What QR stickers put where a name should be: it says nothing about who was paid.
_GENERIC_NAME = re.compile(
    r"^(?:verified\s+)?(?:(?:phonepe|paytm|bharatpe|google\s*pay|gpay|amazon\s*pay|bhim|upi)\s*)?"
    r"(?:merchant|user|customer|payee)$|^(?:na|n/a|null|none|unknown|undefined)$",
    re.IGNORECASE,
)

# The QR's merchant category code (ISO 18245) → one of the usual category names. Only the
# common, unambiguous ones: anything else is asked about.
_MCC = {
    "Food": ("5811", "5812", "5813", "5814", "5462", "5441"),
    "Groceries": ("5411", "5422", "5451", "5499", "5300"),
    "Transport": ("4111", "4121", "4131", "4784", "4789", "5541", "5542", "7523"),
    "Health": ("5122", "5912", "8011", "8021", "8042", "8043", "8062", "8071", "8099"),
    "Shopping": ("5311", "5611", "5621", "5631", "5641", "5651", "5661", "5691", "5699", "5712", "5722", "5732"),
    "Bills": ("4812", "4814", "4816", "4899", "4900", "6300"),
    "Entertainment": ("7832", "7922", "7929", "7933", "7994", "7996"),
    "Fitness": ("7997",),
    "Personal care": ("7230", "7298", "5977"),
    "Education": ("5942", "5943", "8211", "8220", "8241", "8244", "8249", "8299"),
    "Travel": ("4112", "4511", "4722", "7011"),
    "Gifts": ("5947", "5992", "8398"),
    "Investments": ("6211",),
}  # fmt: skip
_CATEGORY_OF_MCC = {code: category for category, codes in _MCC.items() for code in codes}


@dataclass
class Paid:
    answer: GProposal
    model: str
    # Things to look at before saving; they go on the first entry after resolving.
    issues: list[str] = field(default_factory=list)
    # Nothing says what the payment was for: the app asks, with categories to tap.
    ask_category: bool = False


def _proposal(**parts) -> GProposal:
    values: dict = {"transcript": "", "expenses": [], "settlements": [], "transfers": [], "ignored": [], "questions": []}
    return GProposal(**(values | parts))


def _is_merchant(code: str | None) -> bool:
    return bool(code) and code.strip("0") != ""


def _payee(name: str | None, vpa: str) -> str | None:
    """Who was paid, as a person would write it; None when the QR doesn't really say."""
    clean = " ".join((name or "").split())
    if clean and "@" not in clean and not _GENERIC_NAME.match(clean):
        return display_name(clean)
    shown = display_name(vpa)
    # "UPI QR payment", "UPI 98••••10" or the ID itself: not a name.
    return None if shown.startswith("UPI ") or "@" in shown else shown


def _mcc_category(code: str | None, names: list[str]) -> str | None:
    allowed = {n.lower(): n for n in names}
    category = _CATEGORY_OF_MCC.get((code or "").strip())
    return allowed.get(category.lower()) if category else None


def _when(data: UpiPayIn, now: datetime) -> datetime:
    if data.paid_at is None:
        return now
    at = ensure_aware(data.paid_at)
    return at if now - OLDEST <= at <= now else now


def _stamp(at: datetime) -> str:
    return at.astimezone(IST).strftime("%Y-%m-%d %H:%M")


def _by_rules(ctx, data: UpiPayIn, account: Account, at: datetime) -> Paid:
    amount = data.amount_paise / 100
    payee = _payee(data.payee_name, data.payee_vpa)
    names = [c.name for c in ctx.categories]

    # Paying back someone I owe exactly this much.
    person, by_first_name = person_for(ctx, data.payee_vpa)
    if person is None and payee:
        person, by_first_name = person_for(ctx, payee)
    if person is not None:
        mine = [d for d in ctx.debts if d.person_id == person.id]
        if mine and data.amount_paise in {sum(d.amount_paise for d in mine), *(d.amount_paise for d in mine)}:
            issues = (
                [f"The QR says “{payee or data.payee_vpa}”. That's taken as {person.name} by first name only: check it's the same person"]
                if by_first_name
                else []
            )
            repaid = GRepay(person=person.name, amount=amount, txn=None, account=account.name, time=_stamp(at))
            return Paid(_proposal(repaid=[repaid]), "upi", issues)

    brand = brand_of(f"{data.payee_vpa.split('@', 1)[0]} {payee or ''}")
    by_name = category_for(f"{brand or ''} {payee or ''}", names)
    category = by_name or _mcc_category(data.merchant_code, names)
    if payee is None and brand is None:
        description = "UPI payment"
    elif brand:
        description = brand
    else:
        # A shop goes by its name; a person as "UPI to Rahul Sharma", like a bank SMS.
        shop = _is_merchant(data.merchant_code) or by_name is not None
        description = payee if shop else f"UPI to {payee}"
    expense = GExpense(
        description=description,
        category=category or ("Other" if any(n.lower() == "other" for n in names) else names[0]),
        time=_stamp(at),
        total=amount,
        my_share=amount,
        payments=[GPayment(source=account.name, amount=amount)],
        owed_by=[],
    )
    return Paid(_proposal(expenses=[expense]), "upi", ask_category=category is None)


def _pin(answer: GProposal, data: UpiPayIn, account: Account, at: datetime) -> tuple[GProposal, list[str]]:
    """What was really paid goes back in: every entry from this account, at this time."""
    when = _stamp(at)
    expenses = [
        e.model_copy(update={"payments": [GPayment(source=account.name, amount=e.total)], "time": when})
        for e in answer.expenses
    ]
    repaid = [
        r if r.treat else r.model_copy(update={"txn": None, "account": account.name, "time": when})
        for r in answer.repaid
    ]
    issues: list[str] = []
    logged = sum(to_paise(e.total) for e in expenses) + sum(to_paise(r.amount) for r in repaid if not r.treat)
    if logged != data.amount_paise:
        issues.append(
            f"You paid {rupees(data.amount_paise)}, but this adds up to {rupees(logged)}. Check the amounts before saving."
        )
    pinned = answer.model_copy(update={"expenses": expenses, "repaid": repaid, "transfers": [], "ignored": []})
    return pinned, issues


def _with_note(ctx, data: UpiPayIn, account: Account, at: datetime, note: str, now: datetime) -> Paid:
    # "chai" names the one payment; "chai 40, samosa 80" splits it. Both are read by rules.
    spoken = note if re.search(r"\d", note) else f"{note} {data.amount_paise / 100:g}"
    quick = quick_parse.parse(spoken, ctx, now=now)
    if quick is not None and sum(to_paise(e.total) for e in quick.expenses) == data.amount_paise:
        answer, _ = _pin(quick, data, account, at)
        return Paid(answer, "quick")

    payee = _payee(data.payee_name, data.payee_vpa)
    kind = "a shop" if _is_merchant(data.merchant_code) else "a person or a small shop"
    said = (
        f"I just paid {rupees(data.amount_paise)} by UPI"
        f"{f' to {payee} ({kind})' if payee else ''} from my {account.name} account, at {_stamp(at)}. "
        "That payment is made: the amount, the account and the time are settled, so don't ask about "
        "them. It is this one payment and nothing else. About it I said:\n"
        f"{note}"
    )
    try:
        answer, model = get_proposer()(
            system=proposals.SYSTEM_PROMPT,
            prompt=proposals.build_prompt(ctx, text=said, has_audio=False, now=now),
            audio=None,
            audio_mime=None,
        )
    except ApiError as e:
        # The payment still gets logged, by rules; the note is kept with the entry.
        log.warning("Scan & pay: the note couldn't be read (%s)", e.code)
        paid = _by_rules(ctx, data, account, at)
        paid.issues.append(
            "Finlyt couldn't read your note just now, so it's only kept as the entry's note. "
            "Tap Edit to say who owes you or change the category."
        )
        paid.ask_category = False
        return paid
    if not answer.expenses and not answer.repaid:
        # Nothing to log came back (only a question, say): the payment is real, so it's logged
        # by rules and the question is shown.
        paid = _by_rules(ctx, data, account, at)
        paid.answer = paid.answer.model_copy(update={"questions": answer.questions})
        paid.model = model
        return paid
    pinned, issues = _pin(answer, data, account, at)
    return Paid(pinned, model, issues)


def propose(s, user_id: int, data: UpiPayIn, *, now: datetime) -> dict:
    """The proposal for one payment made with Scan & pay. Nothing is saved."""
    ctx = proposals.load_context(s, user_id, None)
    # A payment made a moment ago isn't one of the bank transactions waiting to be explained.
    ctx.txns = []
    account = next((a for a in ctx.accounts if a.id == data.account_id), None)
    if account is None:
        raise ApiError(422, "account_not_found", "That account isn't one of yours any more. Pick another.")
    at = _when(data, now)
    note = " ".join((data.note or "").split())
    paid = _with_note(ctx, data, account, at, note, now) if note else _by_rules(ctx, data, account, at)

    result = proposals.resolve(s, user_id, ctx, paid.answer, now=now)
    if paid.issues:
        entries = result["expenses"] or result.get("repayments") or []
        if entries:
            entries[0]["issues"].extend(paid.issues)
    result["model"] = paid.model
    result["ask_category"] = paid.ask_category
    return result
