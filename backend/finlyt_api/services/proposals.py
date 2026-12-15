"""Voice/text logging: build Gemini's prompt, then turn its answer into a reviewable proposal.

Nothing is saved here. The proposal uses the same shapes as POST /api/expenses so the app
can edit it and send it to /api/log/commit. Anything that doesn't add up is kept but
flagged in `issues`, so the person reviewing sees it instead of it being silently fixed.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..errors import ApiError
from ..gemini import GExpense, GOwe, GPayment, GProposal, GRepay, GSettlement, GTxnNote
from ..models import Account, BankTxn, Category, Debt, Person
from ..money import rupees, to_paise
from ..schemas import LogCommitIn
from ..timeutil import IST, now_utc, to_ist_iso
from .dues import find_person, open_dues, outstanding, settle
from . import debts
from .expenses import create_expense

RECENT_TXN_DAYS = 14
MAX_TXNS = 40

SYSTEM_PROMPT = """\
You turn what I say about my spending into records for my personal expense tracker. I live in \
India and amounts are in rupees.

How I write: the way I talk. Lowercase, no punctuation, typos, shorthand, English mixed with \
Hindi or Marathi, several things in one line. Read it like a friend would:
- "zomato 450 rahul ke saath, 200 usko dena hai" means lunch on Zomato for 450 with Rahul, and \
Rahul owes me 200. ("dena hai"/"dega"/"owes" about someone else means they owe me.)
- Amounts: "1.2k" = 1200, "12 hundred" = 1200, "sawa sau" = 125, "dedh sau" = 150, \
"dhai sau" = 250, "paune do sau" = 175, "rs 40" / "40/-" / "₹40" = 40.
- Items are split by commas, "and", "aur", "plus", "then" or new lines. "auto 120 + 30 cash" \
is ONE auto ride of 150, paid 120 one way and 30 in cash.
- "split X with A and B" with no amounts means equal shares: each of us pays X/3, and A and B \
each owe me X/3. "paid for rahul" or "lent rahul 500" means my_share is 0 and Rahul owes the \
whole amount.
- Someone paying for me means I owe them ("aaditya ne movie ka 200 diya", "aaditya paid for my \
ticket, I owe him 200"): put it in i_owe, not expenses.
- Me paying someone back what I owed ("aaditya ko 200 wapas diye", "paid aaditya back 200") goes \
in repaid, with txn set to the debit transaction label it went out as; with no transaction, \
account is the account I paid from (Cash only if I said cash, otherwise my primary account). It \
is not a new expense.
- A treat instead of the money: someone who owes me buying me something instead of paying back \
("rahul treated me to dinner instead of the 300", "rahul ne paise ki jagah party di") is a \
settlement with treat true and txn null. It is not an expense: they paid. Me treating someone I \
owe instead of paying them back is a repaid entry with treat true, txn and account null; if I \
say what the treat cost, that is also an expense of its own. The amount is what the treat \
clears: all they owe (or I owe) if I say it clears it or give no amount. If I give what the \
treat was worth and it's less than what's owed, and I don't say whether the rest is cleared too, \
don't guess: ask "Clear all ₹X, or keep ₹Y owed?".
- Brand or place names (Zomato, Swiggy, DMart, Rapido, Uber, Blinkit, Zepto) are where I spent, \
and help pick the category.
- I may paste a bank SMS ("Sent Rs.450 from HDFC Bank A/C *1234 to zomato@paytm on 12-11-26"). \
Money that went out is one expense of that amount, paid from the account the SMS names (or my \
primary account), described by who it went to ("Zomato", "UPI to Rahul Sharma"), at the SMS's \
date and time. Money coming in is a settlement only if the sender owes me. OTPs, payment \
requests, reminders, failed payments and ATM withdrawals are not spending: log nothing and say why \
in one short question.

How to fill the answer:
- expenses: one per thing I bought or paid for. Don't merge separate items, skip small ones or \
invent anything I didn't say.
- No amount in what I said? A bank transaction may already have it. If I picked one \
transaction to explain (it's the only one listed), its amount is the amount: one expense paid by \
it (or split across the things I name, if I give amounts for some). If I picked none and one \
waiting transaction fits (its payee matches the place I name, or it's the only recent debit), \
use it. Only if nothing fits, leave the item out and ask; when several could fit, ask which one, \
naming them by amount and time ("Was it the ₹60 at 10:05 or the ₹240 at 9:30?"), not "how much?".
- description: short and natural, like a receipt line: "Lunch at Zomato", "Auto", "Chai", \
"Groceries at DMart". Title case for names.
- payments: how each expense was paid. source is a transaction label (T1, T2…) when the money \
left in that bank transaction, otherwise the exact name of one of my accounts. Half cash, half \
UPI means two payments. A transaction can be split across several expenses, but never assign \
more than its amount. Extra paid on top in cash ("plus 30 cash") is a separate Cash payment.
- If I don't say how I paid and no transaction fits, use my primary account. "cash"/"nakad" \
means Cash; "upi", "gpay", "phonepe", "paytm" or "card" means my primary account.
- total is the full amount paid and equals the sum of payments. my_share is my part. owed_by \
says who owes me what, and total = my_share + the sum of owed_by. If I treated someone, nobody \
owes me and my_share = total. If I give my share ("485 (280 my share)") but don't say who owes \
the rest, set my_share to what I said, leave that person out of owed_by and ask who owes me the \
rest. Never make up a person ("Someone", "Friend").
- category: exactly one of my category names. Use Other if none fits.
- time: when the spending happened, "YYYY-MM-DD HH:MM" in IST. Use the transaction's time when \
linked to one, otherwise work it out from what I said ("lunch", "subah", "this morning", \
"kal"/"yesterday", "last night"). If I don't say, use now. A note can cover several days, with a \
day written above its items ("30th november -", "1st dec", "yesterday:"): each item gets the day \
it's under. A day with no time is 12:00 that day, not 00:00.
- settlements: people paying me back ("rahul ne 200 wapas diye", "rahul paid me back 200"). \
txn is the credit transaction label it arrived as, or null if it was cash.
- transfers: transactions that only move money between my own accounts, or ATM withdrawals.
- ignored: transactions I tell you to skip.
- settlements, i_owe and repaid have a time too: fill it when I say when ("kal", "last night"), \
else null.
- Never guess anything that changes an amount, a day or who owes whom. If what I said can be \
read two ways (whose share, which day, whether someone owes me or I owe them, one item or two), \
don't pick one: ask, in questions, one short question each, at most three. Fill in only what is \
clear. Don't ask how I paid or which category when I didn't say: those are shown to me and I can \
change them. Leave transactions I don't mention alone; they stay pending.
- transcript: the voice note word for word, in the language I spoke. Empty if there's no audio.
"""

RECEIPT_PROMPT = """\
You read a scanned shop receipt or bill for my personal expense tracker. I live in India and \
amounts are in rupees. The receipt's pages are attached as images, in order. The image can \
also be a payment app's screen or shared receipt (Google Pay, PhonePe, Paytm, BHIM, a bank's \
app) showing a UPI payment I made; read it the same way, with the differences under "Payment \
screens" below.

Answer with exactly one expense for what I paid:
- total: the final amount payable: the grand total or net amount after discounts, taxes, \
service charge and round-off. Not the subtotal, not "amount tendered", not "change".
- description: the shop or restaurant, short, like a bank statement line a person would write: \
"Dinner at Barbeque Nation", "DMart groceries", "Apollo Pharmacy". Title case for names.
- category: exactly one of my category names, from what was bought.
- time: the date and time printed on the receipt as "YYYY-MM-DD HH:MM" in IST, if they're \
readable and not in the future. Use 12:00 for a date with no time. null if there's no date.
- payments: one payment of the whole total. source is Cash if the receipt says cash was paid, \
otherwise my primary account (card and UPI are paid from it). If a bank transaction waiting to \
be explained has the same amount on that day, use its label instead.
- my_share = total, owed_by = []: I say who owes me what myself, after reading this.
- transcript: the items on one short line with their amounts, like "Paneer tikka 320, Butter \
naan x2 120, GST 22". Empty if you can't read them.
- settlements, transfers, ignored, i_owe, repaid: empty.
- questions: empty, unless the images aren't a receipt or the total can't be read. Then return \
no expenses and one short question that says what's wrong ("I can't read the total. Can you \
scan it again in better light?").

Payment screens:
- total: the amount paid. Not a balance, a cashback or a reward.
- description: the payee as a person would write it: a shop or brand by its name ("Zomato", \
"Dmart Avenue"), a person as "UPI to Rahul Sharma". Never the UPI ID itself.
- category: from the payee's name; for a person, my closest category for money given to people \
if there is one, otherwise the most general one.
- time: the payment's date and time on the screen.
- payments: from the account whose bank name or last digits the screen shows, else my primary \
account.
- transcript: one short line of what the screen says, like "Paid ₹250 to Rahul Sharma via \
Google Pay, UPI ref 4123…, from Kotak ••1234". Leave out full account numbers.
- Money I received, a request to pay, or a failed or pending payment logs nothing: no \
expenses and one short question saying so ("That's money you received, so there's nothing to \
log.").
"""


@dataclass
class LogContext:
    accounts: list[Account]
    categories: list[Category]
    people: list[Person]
    txns: list[BankTxn]
    debts: list[Debt] = field(default_factory=list)

    @property
    def labels(self) -> dict[str, BankTxn]:
        return {f"T{i}": txn for i, txn in enumerate(self.txns, start=1)}

    @property
    def primary(self) -> Account:
        return next((a for a in self.accounts if a.is_primary), self.accounts[0])

    def account_name(self, account_id: int) -> str:
        return next((a.name for a in self.accounts if a.id == account_id), "an account")


def load_context(s: Session, user_id: int, txn_ids: list[int] | None) -> LogContext:
    accounts = list(
        s.scalars(
            select(Account)
            .where(Account.user_id == user_id, Account.is_active)
            .order_by(Account.sort_order, Account.id)
        )
    )
    if not accounts:
        raise ApiError(409, "no_accounts", "Add an account before logging")
    categories = list(
        s.scalars(
            select(Category)
            .where(Category.user_id == user_id, Category.is_active)
            .order_by(Category.sort_order, Category.id)
        )
    )
    people = list(s.scalars(select(Person).where(Person.user_id == user_id).order_by(Person.name)))

    stmt = (
        select(BankTxn)
        .where(BankTxn.user_id == user_id, BankTxn.status == "pending")
        .order_by(BankTxn.occurred_at, BankTxn.id)
    )
    if txn_ids is not None:
        txns = list(s.scalars(stmt.where(BankTxn.id.in_(txn_ids))))
        if missing := set(txn_ids) - {t.id for t in txns}:
            raise ApiError(
                409, "txn_not_pending", f"Transaction(s) {sorted(missing)} aren't waiting to be logged"
            )
    else:
        since = now_utc() - timedelta(days=RECENT_TXN_DAYS)
        txns = list(s.scalars(stmt.where(BankTxn.occurred_at >= since).limit(MAX_TXNS)))
    debts = list(
        s.scalars(
            select(Debt)
            .where(Debt.user_id == user_id, Debt.status == "open")
            .options(selectinload(Debt.person))
            .order_by(Debt.occurred_at)
        )
    )
    return LogContext(accounts, categories, people, txns, debts)


def _when(dt: datetime) -> str:
    return dt.astimezone(IST).strftime("%Y-%m-%d %H:%M")


def build_prompt(ctx: LogContext, *, text: str | None, has_audio: bool, now: datetime) -> str:
    """The per-request part of the prompt. Account numbers, balances and refs are never sent."""
    lines = [f"Now: {now.astimezone(IST).strftime('%A %Y-%m-%d %H:%M')} IST."]

    accounts = []
    for a in ctx.accounts:
        note = "cash" if a.kind == "cash" else "bank account"
        accounts.append(f"{a.name} ({note}{', primary' if a.id == ctx.primary.id else ''})")
    lines.append("My accounts: " + "; ".join(accounts) + ".")
    lines.append("My categories: " + ", ".join(c.name for c in ctx.categories) + ".")
    if ctx.people:
        lines.append("People I know: " + ", ".join(p.name for p in ctx.people) + ".")
    if ctx.debts:
        lines.append(
            "I owe: " + "; ".join(f"{d.person.name} {rupees(d.amount_paise)} for {d.description}" for d in ctx.debts) + "."
        )

    if ctx.txns:
        lines.append("Bank transactions waiting to be explained:")
        for label, t in ctx.labels.items():
            arrow = "paid from" if t.direction == "debit" else "received in"
            party = f" {'to' if t.direction == 'debit' else 'from'} {t.counterparty}" if t.counterparty else ""
            lines.append(
                f"{label}: {rupees(t.amount_paise)} {arrow} {ctx.account_name(t.account_id)}"
                f"{party} at {_when(t.occurred_at)} ({t.channel})"
            )
    else:
        lines.append("There are no bank transactions waiting to be explained.")

    if has_audio:
        lines.append("My voice note is attached.")
    if text:
        lines.append(f"What I typed:\n{text}")
    return "\n".join(lines)


def use_picked_txn(ctx: LogContext, g: GProposal, text: str | None) -> GProposal:
    """The note explains one picked bank transaction but the model still asked for an amount
    ("What was the amount for the ice cream?"): the transaction has it, so use it."""
    if len(ctx.txns) != 1 or not text or not text.strip():
        return g
    txn = ctx.txns[0]
    if txn.direction != "debit" or g.expenses or g.settlements or g.transfers or g.ignored or g.i_owe or g.repaid:
        return g
    if re.search(r"\d", text):
        return g  # I gave a number: the question is about something else
    rupee_amount = txn.amount_paise / 100
    description = " ".join(text.strip().split())[:80]
    expense = GExpense(
        description=description[:1].upper() + description[1:],
        category=_guess_category(ctx, text),
        time=txn.occurred_at.astimezone(IST).strftime("%Y-%m-%d %H:%M"),
        total=rupee_amount,
        my_share=rupee_amount,
        payments=[GPayment(source="T1", amount=rupee_amount)],
        owed_by=[],
    )
    return g.model_copy(update={"expenses": [expense], "questions": []})


def _guess_category(ctx: LogContext, text: str) -> str:
    from .quick_parse import category_for

    return category_for(text, [c.name for c in ctx.categories]) or "Other"


_LABEL = re.compile(r"^\s*T(\d+)\s*$", re.IGNORECASE)
_CASH_WORDS = {"cash", "wallet", "nakad"}
# Not a person: a split with nobody named becomes a question, not a made-up "Someone".
NOT_A_NAME = {"someone", "somebody", "anyone", "unknown", "other", "others", "friend", "friends", "person", "people", "them", "?"}


class _Resolver:
    def __init__(self, ctx: LogContext, now: datetime) -> None:
        self.ctx = ctx
        self.now = now
        self.labels = {k.upper(): v for k, v in ctx.labels.items()}
        self.txn_use: dict[int, int] = {}

    def txn(self, label: str | None) -> BankTxn | None:
        if not label:
            return None
        m = _LABEL.match(label)
        return self.labels.get(f"T{m.group(1)}") if m else None

    def account(self, source: str) -> Account | None:
        key = " ".join(source.split()).lower()
        for a in self.ctx.accounts:
            if key in (a.name.lower(), (a.bank_code or "").lower()):
                return a
        if key in _CASH_WORDS:
            return next((a for a in self.ctx.accounts if a.kind == "cash"), None)
        # "Kotak Bank", "DNS" → the account whose name starts with or contains it.
        return next(
            (a for a in self.ctx.accounts if a.name.lower() in key or key in a.name.lower()), None
        )

    def category(self, name: str) -> tuple[Category | None, str | None]:
        key = name.strip().lower()
        for c in self.ctx.categories:
            if c.name.lower() == key:
                return c, None
        other = next((c for c in self.ctx.categories if c.name.lower() == "other"), None)
        return other, f'Gemini picked "{name}", which isn\'t one of your categories'

    def person_name(self, name: str) -> str:
        known = next(
            (
                p
                for p in self.ctx.people
                if p.name.lower() == name.strip().lower()
                or name.strip().lower() in (a.lower() for a in p.aliases or [])
            ),
            None,
        )
        return known.name if known else " ".join(name.split()).title()

    def when(self, raw: str | None, linked: BankTxn | None, issues: list[str]) -> str:
        if raw:
            try:
                parsed = datetime.strptime(raw.strip(), "%Y-%m-%d %H:%M").replace(tzinfo=IST)
                if parsed > self.now + timedelta(minutes=5):
                    issues.append("The time Gemini gave is in the future, so it's set to now")
                    return to_ist_iso(self.now) or ""
                if (parsed.hour, parsed.minute) == (0, 0):
                    # A day with no time comes back as midnight. Noon, as import and receipts use,
                    # sits inside the day (or now, for this morning).
                    parsed = min(parsed.replace(hour=12), self.now)
                return to_ist_iso(parsed) or ""
            except ValueError:
                issues.append(f'Couldn\'t read the time "{raw}", so it\'s set to now')
        if linked is not None:
            return to_ist_iso(linked.occurred_at) or ""
        return to_ist_iso(self.now) or ""

    def expense(self, g: GExpense) -> dict[str, Any]:
        issues: list[str] = []
        payments: list[dict[str, Any]] = []
        first_txn: BankTxn | None = None
        for p in g.payments:
            amount = to_paise(p.amount)
            if amount <= 0:
                issues.append(f"Dropped a payment of {rupees(amount)} from {p.source}")
                continue
            txn = self.txn(p.source)
            if txn is not None:
                if txn.direction != "debit":
                    # Keep the account it came into, but don't link money coming in to a payment.
                    issues.append(f"{p.source} is money coming in, not a payment")
                    payments.append(
                        {"account_id": txn.account_id, "amount_paise": amount, "bank_txn_id": None, "txn_label": None}
                    )
                    continue
                else:
                    first_txn = first_txn or txn
                    self.txn_use[txn.id] = self.txn_use.get(txn.id, 0) + amount
                    if self.txn_use[txn.id] > txn.amount_paise:
                        issues.append(
                            f"More than {p.source}'s {rupees(txn.amount_paise)} is assigned to payments"
                        )
                    payments.append(
                        {
                            "account_id": txn.account_id,
                            "amount_paise": amount,
                            "bank_txn_id": txn.id,
                            "txn_label": p.source.strip().upper(),
                        }
                    )
                    continue
            account = self.account(p.source)
            if account is None:
                account = self.ctx.primary
                if not _LABEL.match(p.source):
                    issues.append(f'"{p.source}" isn\'t one of your accounts, so it\'s set to {account.name}')
                else:
                    issues.append(f"{p.source} isn't a pending transaction, so it's set to {account.name}")
            payments.append(
                {"account_id": account.id, "amount_paise": amount, "bank_txn_id": None, "txn_label": None}
            )

        if not payments:
            amount = to_paise(g.total)
            issues.append(f"Gemini didn't say how this was paid, so it's set to {self.ctx.primary.name}")
            if amount > 0:
                payments.append(
                    {"account_id": self.ctx.primary.id, "amount_paise": amount, "bank_txn_id": None, "txn_label": None}
                )

        total = sum(p["amount_paise"] for p in payments)
        if total != to_paise(g.total):
            issues.append(
                f"Gemini said the total was {rupees(to_paise(g.total))} but the payments add up to {rupees(total)}"
            )

        dues = []
        for o in g.owed_by:
            amount = to_paise(o.amount)
            if amount > 0 and o.person.strip() and o.person.strip().lower() not in NOT_A_NAME:
                dues.append({"person_name": self.person_name(o.person), "amount_paise": amount})
        dues_total = sum(d["amount_paise"] for d in dues)
        said = to_paise(g.my_share)
        share = total - dues_total
        if share < 0:
            issues.append(f"People owe {rupees(dues_total)}, more than the {rupees(total)} paid")
        elif 0 <= said < share:
            # "485 (280 my share)" with nobody named for the rest: keep the share I gave and ask
            # who owes the rest. The due has no name, so it can't be saved until I say.
            rest = share - said
            dues.append({"person_name": "", "amount_paise": rest})
            share = said
            issues.append(f"You said {rupees(said)} was yours. Who owes you the other {rupees(rest)}?")
        elif share != said:
            issues.append(
                f"Gemini said your share was {rupees(said)}; it's {rupees(share)} once the dues are taken off"
            )

        category, problem = self.category(g.category)
        if problem:
            issues.append(problem)

        return {
            "occurred_at": self.when(g.time, first_txn, issues),
            "description": g.description.strip()[:200] or "Expense",
            "category_id": category.id if category else None,
            "total_paise": total,
            "my_share_paise": max(share, 0),
            "payments": payments,
            "dues": dues,
            "issues": issues,
        }

    def settlement(self, s: Session, user_id: int, g: GSettlement) -> dict[str, Any]:
        issues: list[str] = []
        amount = to_paise(g.amount)
        txn = None if g.treat else self.txn(g.txn)
        if g.txn and txn is None and not g.treat:
            issues.append(f"{g.txn} isn't a pending transaction, so this is recorded as cash")
        elif txn is not None and txn.direction != "credit":
            issues.append(f"{g.txn} is money going out, so this is recorded as cash")
            txn = None
        name = self.person_name(g.person)
        person = find_person(s, user_id, name)
        owed = sum(outstanding(d) for d in open_dues(s, user_id, person.id)) if person else 0
        if person is None or owed == 0:
            issues.append(f"{name} doesn't owe you anything right now")
        elif amount > owed:
            issues.append(f"{name} only owes you {rupees(owed)}")
        return {
            "person_name": name,
            "amount_paise": amount,
            "bank_txn_id": txn.id if txn else None,
            "txn_label": g.txn.strip().upper() if txn and g.txn else None,
            "settled_at": self.when(g.time, txn, issues),
            "owed_paise": owed,
            "treat": g.treat,
            "issues": issues,
        }

    def txn_note(self, g: GTxnNote, kind: str) -> dict[str, Any] | None:
        txn = self.txn(g.txn)
        if txn is None:
            return None
        if kind == "transfer" and txn.direction != "debit":
            return None
        return {"bank_txn_id": txn.id, "txn_label": g.txn.strip().upper(), "reason": g.reason}

    def owe(self, g: GOwe) -> dict[str, Any]:
        category, problem = self.category(g.category)
        issues = [problem] if problem else []
        return {
            "person_name": self.person_name(g.person),
            "amount_paise": to_paise(g.amount),
            "description": g.description.strip()[:200] or "Owed",
            "category_id": category.id if category else None,
            "occurred_at": self.when(g.time, None, issues),
            "issues": issues,
        }

    def repaid(self, g: GRepay) -> dict[str, Any]:
        issues: list[str] = []
        amount = to_paise(g.amount)
        name = self.person_name(g.person)
        txn = None if g.treat else self.txn(g.txn)
        if g.txn and not g.treat and (txn is None or txn.direction != "debit"):
            issues.append(f"{g.txn} isn't a payment out, so this is recorded as cash")
            txn = None
        owed = sum(d.amount_paise for d in self.ctx.debts if d.person.name.lower() == name.lower())
        if owed == 0:
            issues.append(f"You don't owe {name} anything right now")
        elif g.treat:
            if amount > owed:
                issues.append(f"You only owe {name} {rupees(owed)}")
        elif amount != owed and not any(
            d.amount_paise == amount for d in self.ctx.debts if d.person.name.lower() == name.lower()
        ):
            issues.append(f"You owe {name} {rupees(owed)}, not {rupees(amount)}")
        account = None
        if txn is None and not g.treat:
            account = self.account(g.account) if g.account else None
            if account is None:
                account = self.ctx.primary
                if g.account:
                    issues.append(f'"{g.account}" isn\'t one of your accounts, so it\'s set to {account.name}')
        return {
            "person_name": name,
            "amount_paise": amount,
            "bank_txn_id": txn.id if txn else None,
            "txn_label": g.txn.strip().upper() if txn and g.txn else None,
            "account_id": account.id if account else None,
            "account_name": account.name if account else None,
            "paid_at": self.when(g.time, txn, issues),
            "owed_paise": owed,
            "treat": g.treat,
            "issues": issues,
        }


def resolve(
    s: Session, user_id: int, ctx: LogContext, g: GProposal, *, now: datetime
) -> dict[str, Any]:
    r = _Resolver(ctx, now)
    expenses = [r.expense(e) for e in g.expenses]
    settlements = [r.settlement(s, user_id, st) for st in g.settlements if to_paise(st.amount) > 0]
    transfers = [n for n in (r.txn_note(t, "transfer") for t in g.transfers) if n]
    ignored = [n for n in (r.txn_note(t, "ignored") for t in g.ignored) if n]
    debts = [r.owe(o) for o in g.i_owe if to_paise(o.amount) > 0 and o.person.strip()]
    repayments = [r.repaid(x) for x in g.repaid if to_paise(x.amount) > 0 and x.person.strip()]
    return {
        "debts": debts,
        "repayments": repayments,
        "transcript": g.transcript.strip(),
        "questions": [q.strip() for q in g.questions if q.strip()],
        "txns": [
            {
                "label": label,
                "id": t.id,
                "account_id": t.account_id,
                "direction": t.direction,
                "amount_paise": t.amount_paise,
                "counterparty": t.counterparty,
                "occurred_at": to_ist_iso(t.occurred_at),
            }
            for label, t in ctx.labels.items()
        ],
        "expenses": expenses,
        "settlements": settlements,
        "transfers": transfers,
        "ignored": ignored,
    }


def _mark_txns(s: Session, user_id: int, txn_ids: list[int], status: str) -> None:
    for txn_id in txn_ids:
        txn = s.scalar(select(BankTxn).where(BankTxn.id == txn_id, BankTxn.user_id == user_id))
        if txn is None:
            raise ApiError(422, "unknown_txn", f"Bank transaction {txn_id} doesn't exist")
        if txn.status != "pending":
            raise ApiError(409, "txn_not_pending", f"Bank transaction {txn_id} is already {txn.status}")
        txn.status = status


def commit(s: Session, user_id: int, data: LogCommitIn) -> dict[str, Any]:
    """Save everything or nothing: the caller commits the session only if this returns."""
    expenses = [create_expense(s, user_id, e, source="log") for e in data.expenses]
    settlements = [st for item in data.settlements for st in settle(s, user_id, item)]
    _mark_txns(s, user_id, data.transfers, "transfer")
    _mark_txns(s, user_id, data.ignored, "ignored")
    created_debts = [debts.create_debt(s, user_id, d) for d in data.debts]
    note = next((e.note_raw for e in data.expenses if e.note_raw), None)
    repaid = [e for r in data.repayments if (e := debts.repay_from_request(s, user_id, r, note)) is not None]
    s.flush()
    return {
        "expense_ids": [e.id for e in expenses] + [e.id for e in repaid],
        "settlement_count": len(settlements),
        "transfer_count": len(data.transfers),
        "ignored_count": len(data.ignored),
        "debt_count": len(created_debts),
        "repaid_count": len(data.repayments),
    }
