"""Monthly budget, Sunday check-ins and the daily limit.

The model (agreed with the user):
- A budget for each month. A month starts on its 1st, or on the day my salary came in if I
  log that (services/periods.py); everything here goes by that month.
- Planned items: bigger known expenses set aside first (rent, a trip). Spending in a planned
  item's category that month counts against it, up to its amount, not against the daily limit.
- A daily limit for everyday spending, set at each check-in and fixed until the next one.
  Optionally, bigger days: a higher limit for a few days a week (most of my days are ₹50-100,
  a few go to ₹300). Which days those are is mine to say (the `plan_days` table): I choose them
  ahead, or when a day goes past its usual limit Finlyt asks once, "is today a bigger day?". Yes
  raises that day's limit, no leaves the day over. Finlyt never decides it. (Days before
  `ASK_FROM` were decided by the old rule, and keep what it gave them.) Weeks start on my
  check-in day.
- The buffer: what's left under each day's limit on past days is kept aside for unplanned
  things (and overspending eats into it). It is never added to later days' limits.

All the numbers are worked out here; Gemini only talks and proposes a plan, which is checked.
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..errors import ApiError
from ..models import Budget, Category, Expense, PlanDay, PlannedItem, SpendingPlan, User
from ..money import rupees, to_paise
from ..timeutil import IST, ist_day_bounds
from . import periods
from .periods import Period

PLAN_SYSTEM_PROMPT = """\
You are Finlyt, a friendly money coach inside my expense tracker. Once a week, on my check-in \
day, we check in about the coming week the way I used to with a friend: I tell you what's \
coming up and you help me plan, so I get limits for everyday spending that fit how I really spend.

How the plan works:
- A budget for the whole month.
- Planned items: bigger, known expenses set aside first, like rent, bills, EMIs, trips, gifts, a \
family dinner or a big purchase. Each has an amount, a category, and a date if I know it.
- A usual-day limit for everything else (food, autos, chai), and optionally bigger days: a \
higher limit for a few days a week. I pick which days are the bigger ones (ahead of time, or \
when the app asks me after a day goes past the usual limit); never pick them for me. Both stay the same until the next check-in. Whatever I don't spend under a \
day's limit is kept aside as a buffer for unplanned things; encourage keeping it for surprises.

Fit the limits to me, not to the budget:
- The limits describe how I really spend, from what I tell you and how my days have gone (the \
numbers below). If I give ranges, use them: "most days 50-100, sometimes 210-350" means a \
usual-day limit of about ₹100 (the top of my usual range) and a bigger-day limit of about ₹350 \
(the top of my bigger range). "Sometimes" or "a few days" is 1 or 2 bigger days a week, \
"rarely" is 1, "often" is 3.
- Never raise my limits just to use up the budget. Whatever the plan leaves unspent is savings: \
say how much it leaves spare for the month.
- Check it fits: usual x 7 + (bigger - usual) x bigger days, per week, for the weeks left must \
fit in what the budget leaves for everyday spending. If it doesn't, say so and suggest what to \
trim. If my days are steady, one limit with no bigger days is fine.
- Something coming up without an amount (a family dinner, a trip): ask roughly how much, with \
options, and add it as a planned item. If I'm not sure it will happen, still set it aside, so \
it's covered if it does.
- Round limits to ₹10. Say the plan in one or two lines with why.

How to talk:
- Short and warm: one to three sentences, like a friend who is good with money. Rupees, Indian \
style (₹1,200, ₹1.5 lakh). No emojis.
- I type the way I talk: casual English, Hinglish, shorthand. Read it like a friend would.
- One question at a time. If this month has no budget yet, ask for it first. Every check-in, ask \
what's coming up this week: outings, trips, family plans, bills or anything unusual.
- When you ask me something, put 2 to 4 short answers I might give in options (under 40 \
characters each, in my style, the most likely first), like "Nothing special this week" or "A \
trip on the weekend". I can always type my own, so never add an "Other" option. Leave options \
empty when you're not asking anything.
- Never make up amounts in options. When you ask for an amount, offer only amounts that come \
from the numbers below or from what I said (like last month's spending, or a sensible estimate \
for something I named); otherwise leave options empty and let me type it.
- After proposing the plan, offer options to confirm or tweak it, like "Looks good" or "Fewer \
bigger days".
- If there are no messages yet, open the check-in: one line on how the last week went, from the \
numbers below, then your first question.
- Use only the numbers given and what I tell you. Don't invent spending.
- Once you know the budget and what's coming up, set ready to true, fill in the plan, and say \
what you suggest. The app shows the plan and I can change the numbers myself. If I ask for \
changes, adjust it and keep ready true.
- planned_items must list every planned item for this month, including ones already planned, \
unless I say to drop one. My commitments (from memory, below) are set aside every month by the \
app, so you don't need to add them, but count them when checking the fit. Trips set aside have \
their own budget: never add them as planned items, but count them in the fit.
- A planned item marked DATE PASSED still has money held for it. Never keep or drop it on your \
own: ask me whether it happened (and if it's logged), with options like "Bought it, it's logged", \
"Didn't happen" and "Moved to later". Didn't happen: leave it out of planned_items. Bought and \
logged: set its amount to what was spent. Moved: give it the new date (this month only).
- If nothing is left for everyday spending (the numbers say so), don't propose limits and don't \
set ready. Say plainly where the budget went (spent so far, each thing set aside) and ask what to \
change: a bigger budget, or dropping or shrinking something set aside.

Remembering:
- When my latest message tells you something lasting about my money, fill it in: my monthly \
take-home income in remember_income, money I've promised every month in remember_commitments \
(with the total if it pays something off, what's already paid, and income rules like "₹6,000 \
once my salary is ₹55,000"), anything else in remember_notes. Only from my latest message; \
otherwise leave them empty. Say in a few words what you'll remember.
- If you know my income and the month has no budget yet, suggest one: income minus commitments \
minus saving (my saving target from memory: 20% of what's left unless I set my own), and say the split.
- When my income goes up, my commitments follow their rules. Suggest that at least half of what's \
left of the raise goes to saving, so saving grows with my salary.

Small habits:
- The numbers list my small habits: little non-essential spends that repeat (ice cream, \
cigarettes, a cold drink, chai, snacks), with what they cost in a month and a year. Needs \
(groceries, rent, bills, medicine, getting around, meals) are never habits: never question them.
- Don't ask me about a habit yourself: once I save the plan, the app asks about one, with answers \
to tap. When opening the check-in, you can mention in a few words how last week went against a \
habit limit of mine, if it went well (money saved) or clearly over. No lecture.
- If I bring up a habit myself ("I want to quit smoking", "max 2 chai a day"), fill habit_rules \
with its key from the numbers (or a short name like "cigarettes"): limit with times_per_week (0 \
to stop) or rupees_per_week; keep if I say it's fine; need if I say it's a need. Then say in \
plain words what happens next, like "Done: if you log one, I'll point it out." Never say "habit \
rule".
- Food delivery is different: some people order because it's how they eat. Never suggest cutting \
it unless I ask.
"""



def month_start(day: date) -> date:
    return day.replace(day=1)


def month_end(day: date) -> date:
    return day.replace(day=calendar.monthrange(day.year, day.month)[1])


def floor10(paise: int) -> int:
    """Round down to whole tens of rupees."""
    return max(paise, 0) // 1000 * 1000


# From this day on, a day is a bigger day only if I said so. Before it, a day that went past the
# usual limit became one by itself while its week had some left: those days keep that.
ASK_FROM = date(2026, 12, 10)

# How far ahead a day can be chosen, and how many weeks the app shows.
WEEKS_AHEAD = 8

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def week_start(day: date, weekday: int) -> date:
    """The start of the week `day` is in, for weeks that begin on `weekday` (Monday 0)."""
    return day - timedelta(days=(day.weekday() - weekday) % 7)


def has_big_days(plan: SpendingPlan) -> bool:
    return bool(
        plan.big_days_per_week
        and plan.big_day_limit_paise
        and plan.big_day_limit_paise > plan.daily_limit_paise
    )


def weekly_paise(daily: int, big: int | None, big_days: int) -> int:
    """What a week of the plan allows, if every bigger day is used."""
    extra = (big - daily) * big_days if big and big > daily and big_days else 0
    return daily * 7 + extra


def projected_paise(daily: int, big: int | None, big_days: int, days: int) -> int:
    """What the plan allows over `days` days (bigger days spread evenly over the weeks)."""
    extra = (big - daily) * big_days if big and big > daily and big_days else 0
    return daily * days + extra * days // 7


def big_amount(plan: SpendingPlan, mark: PlanDay) -> int | None:
    """The limit of a day I said is a bigger day: its own, or the plan's bigger-day limit. None
    if neither is above the usual limit (the plan changed since), so it's a usual day."""
    for amount in (mark.limit_paise, plan.big_day_limit_paise if has_big_days(plan) else None):
        if amount and amount > plan.daily_limit_paise:
            return amount
    return None


@dataclass
class DayLimit:
    limit: int
    big: bool


@dataclass
class MonthNumbers:
    today: date
    period: Period  # the month today is in: from the 1st, or from my salary day
    budget: Budget | None
    plans: list[SpendingPlan]  # every plan that could apply this month, oldest first
    items: list[PlannedItem]
    weekday: int = 6  # the check-in day; weeks start on it
    spent: int = 0
    flexible_by_day: dict[date, int] = field(default_factory=dict)
    # Everyday spend on the days of the first week that fall in last month (for bigger days).
    before_month_by_day: dict[date, int] = field(default_factory=dict)
    absorbed_by_category: dict[int, int] = field(default_factory=dict)
    # Trips (services/trips.py): what they still need from this month, and their days. Trip
    # entries count as spent but never against a day's limit.
    trips_left: int = 0
    trip_days: set[date] = field(default_factory=set)
    trip_holds: list[dict[str, Any]] = field(default_factory=list)
    # This month's spending by category (trips left out), so items the AI proposes in a category
    # that wasn't planned before still count what's already spent there.
    spent_by_category: dict[int, int] = field(default_factory=dict)
    # What I said about single days (bigger day or not), from the month's first week on.
    marks: dict[date, PlanDay] = field(default_factory=dict)
    # Everything spent each day of the month, set-aside things and trips included.
    total_by_day: dict[date, int] = field(default_factory=dict)
    # Monthly things (services/monthly.py): set aside first, and what's been paid on each this month.
    monthly: list[Any] = field(default_factory=list)
    monthly_paid: dict[int, int] = field(default_factory=dict)

    @property
    def monthly_left(self) -> int:
        """What monthly things still need this month (paid more than its amount: nothing more)."""
        return sum(max(t.amount_paise - self.monthly_paid.get(t.id, 0), 0) for t in self.monthly)

    def plan_on(self, day: date) -> SpendingPlan | None:
        current = None
        for plan in self.plans:
            if plan.starts_on <= day:
                current = plan
        return current

    @property
    def days_left(self) -> int:
        return (self.period.end - self.today).days + 1

    @property
    def planned_total(self) -> int:
        return sum(i.amount_paise for i in self.items)

    def planned_by_category(self) -> dict[int, int]:
        totals: dict[int, int] = defaultdict(int)
        for item in self.items:
            if item.category_id is not None:
                totals[item.category_id] += item.amount_paise
        return totals

    @property
    def planned_left(self) -> int:
        left = 0
        absorbed = dict(self.absorbed_by_category)
        for item in self.items:
            if item.category_id is None:
                left += item.amount_paise
                continue
            used = min(absorbed.get(item.category_id, 0), item.amount_paise)
            absorbed[item.category_id] = absorbed.get(item.category_id, 0) - used
            left += item.amount_paise - used
        return left + self.trips_left + self.monthly_left

    def everyday_on(self, day: date) -> int:
        return self.flexible_by_day.get(day, 0) if day >= self.period.start else self.before_month_by_day.get(day, 0)

    def day_limits(self, until: date | None = None) -> tuple[dict[date, DayLimit], dict[date, int]]:
        """Each day's limit, from the start of the month's first week to today (or `until`, which
        can be ahead), and how many bigger days each week has. A day is a bigger day when I said
        so. Before `ASK_FROM`, a day I said nothing about that went past the usual limit was one
        while its week had some left."""
        limits: dict[date, DayLimit] = {}
        used: dict[date, int] = defaultdict(int)
        day = week_start(self.period.start, self.weekday)
        while day <= (until or self.today):
            plan = self.plan_on(day)
            if plan is not None:
                week = week_start(day, self.weekday)
                mark = self.marks.get(day)
                amount = None
                if mark is not None:
                    amount = big_amount(plan, mark) if mark.big else None
                elif (
                    day < ASK_FROM
                    and has_big_days(plan)
                    and self.everyday_on(day) > plan.daily_limit_paise
                    and used[week] < plan.big_days_per_week
                ):
                    amount = plan.big_day_limit_paise
                if amount is not None:
                    used[week] += 1
                limits[day] = DayLimit(amount if amount is not None else plan.daily_limit_paise, amount is not None)
            day += timedelta(days=1)
        return limits, used

    def chosen_extra(self) -> int:
        """What the bigger days I chose from today to the month's end add to the usual projection
        (which already counts the plan's bigger days a week at the plan's bigger limit): a day
        beyond the week's count, or one with its own limit. Can be negative (a smaller own limit)."""
        plan = self.plan_on(self.today)
        if plan is None:
            return 0
        step = plan.big_day_limit_paise - plan.daily_limit_paise if has_big_days(plan) else 0
        per_week = plan.big_days_per_week if has_big_days(plan) else 0
        extra: dict[date, int] = defaultdict(int)
        count: dict[date, int] = defaultdict(int)
        for day, mark in self.marks.items():
            if not (self.today <= day <= self.period.end) or not mark.big:
                continue
            amount = big_amount(plan, mark)
            if amount is None:
                continue
            week = week_start(day, self.weekday)
            extra[week] += amount - plan.daily_limit_paise
            count[week] += 1
        return sum(extra[week] - min(count[week], per_week) * step for week in extra)

    @property
    def buffer(self) -> int:
        """Under-limit savings on past days of this month (overspending draws it down)."""
        limits, _ = self.day_limits()
        first = self.period.start
        return sum(
            # A day away on a trip adds nothing to the buffer: its spending is the trip's.
            min(limit.limit - self.flexible_by_day.get(day, 0), 0)
            if day in self.trip_days
            else limit.limit - self.flexible_by_day.get(day, 0)
            for day, limit in limits.items()
            if first <= day < self.today
        )

    def available(self, budget_paise: int | None = None, planned_left: int | None = None) -> int | None:
        """What the budget leaves for everyday spending from today to the month's end."""
        budget_paise = budget_paise if budget_paise is not None else (self.budget.amount_paise if self.budget else None)
        if budget_paise is None:
            return None
        left = planned_left if planned_left is not None else self.planned_left
        return budget_paise - self.spent - left

    def suggested_daily_limit(self, budget_paise: int | None = None, planned_left: int | None = None) -> int | None:
        available = self.available(budget_paise, planned_left)
        return None if available is None else floor10(available // self.days_left)


def load_month(s: Session, user_id: int, today: date) -> MonthNumbers:
    period = periods.period_of(s, user_id, today)
    # Budgets and planned items are stored under the month's name; its days start at `first`.
    key, first, last = period.key, period.start, period.end
    budget = s.scalar(select(Budget).where(Budget.user_id == user_id, Budget.month == key))
    plans = list(
        s.scalars(
            select(SpendingPlan)
            .where(SpendingPlan.user_id == user_id, SpendingPlan.starts_on <= last)
            .order_by(SpendingPlan.starts_on)
        )
    )
    items = list(
        s.scalars(
            select(PlannedItem)
            .where(PlannedItem.user_id == user_id, PlannedItem.month == key)
            .order_by(PlannedItem.due_on.nulls_last(), PlannedItem.id)
        )
    )
    weekday = s.scalar(select(User.check_in_weekday).where(User.id == user_id))
    from . import monthly

    numbers = MonthNumbers(
        today=today, period=period, budget=budget, plans=plans, items=items, weekday=6 if weekday is None else weekday
    )
    numbers.monthly = monthly.active(s, user_id)

    first_week = week_start(first, numbers.weekday)
    numbers.marks = {
        m.day: m for m in s.scalars(select(PlanDay).where(PlanDay.user_id == user_id, PlanDay.day >= first_week))
    }
    if first_week < first:
        before_start, before_end = ist_day_bounds(first_week, first - timedelta(days=1))
        for occurred_at, share, description in s.execute(
            select(Expense.occurred_at, Expense.my_share_paise, Expense.description).where(
                Expense.user_id == user_id,
                Expense.occurred_at >= before_start,
                Expense.occurred_at < before_end,
                Expense.trip_id.is_(None),
            )
        ).all():
            if monthly.match(numbers.monthly, description):
                continue  # a monthly thing never counts against a day
            day = occurred_at.astimezone(IST).date()
            numbers.before_month_by_day[day] = numbers.before_month_by_day.get(day, 0) + share

    start, end = ist_day_bounds(first, today)
    expenses = s.execute(
        select(Expense.occurred_at, Expense.category_id, Expense.my_share_paise, Expense.trip_id, Expense.description)
        .where(Expense.user_id == user_id, Expense.occurred_at >= start, Expense.occurred_at < end)
        .order_by(Expense.occurred_at, Expense.id)
    ).all()
    room = numbers.planned_by_category()  # what each planned category can still absorb
    for occurred_at, category_id, share, trip_id, description in expenses:
        numbers.spent += share
        on_day = occurred_at.astimezone(IST).date()
        numbers.total_by_day[on_day] = numbers.total_by_day.get(on_day, 0) + share
        if trip_id is not None:
            continue  # the trip's budget covers it, not a planned item or the day's limit
        thing = monthly.match(numbers.monthly, description)
        if thing is not None:
            # A monthly thing: paid from what was set aside for it, never against the day.
            numbers.monthly_paid[thing.id] = numbers.monthly_paid.get(thing.id, 0) + share
            continue
        if category_id is not None:
            numbers.spent_by_category[category_id] = numbers.spent_by_category.get(category_id, 0) + share
        absorbed = 0
        if category_id is not None and room.get(category_id, 0) > 0:
            absorbed = min(room[category_id], share)
            room[category_id] -= absorbed
            numbers.absorbed_by_category[category_id] = numbers.absorbed_by_category.get(category_id, 0) + absorbed
        day = occurred_at.astimezone(IST).date()
        numbers.flexible_by_day[day] = numbers.flexible_by_day.get(day, 0) + share - absorbed
    from . import trips

    numbers.trips_left, numbers.trip_days, numbers.trip_holds = trips.month_hold(s, user_id, first, last, today)
    return numbers


def plan_json(plan: SpendingPlan) -> dict[str, Any]:
    big = has_big_days(plan)
    return {
        "starts_on": plan.starts_on.isoformat(),
        "daily_limit_paise": plan.daily_limit_paise,
        "big_day_limit_paise": plan.big_day_limit_paise if big else None,
        "big_days_per_week": plan.big_days_per_week if big else 0,
        "weekly_paise": weekly_paise(plan.daily_limit_paise, plan.big_day_limit_paise, plan.big_days_per_week if big else 0),
        "notes": plan.notes,
    }


def status(s: Session, user_id: int, today: date) -> dict[str, Any]:
    n = load_month(s, user_id, today)
    plan = n.plan_on(today)
    today_spent = n.flexible_by_day.get(today, 0)
    this_week = week_start(today, n.weekday)
    # To the week's end, so a bigger day chosen for later this week counts as taken.
    limits, used = n.day_limits(this_week + timedelta(days=6))
    today_limit = limits.get(today)
    big_days_left = max(plan.big_days_per_week - used[this_week], 0) if plan is not None and has_big_days(plan) else None
    # Today went past its limit and I haven't said whether it's a bigger day: asked once.
    ask = None
    if plan is not None and today_limit is not None and today not in n.marks and today_spent > today_limit.limit:
        ask = {
            "day": today.isoformat(),
            "spent_paise": today_spent,
            "limit_paise": today_limit.limit,
            # What "yes" raises today to: the plan's bigger-day limit. Null: the plan has none, so
            # the app asks how much.
            "big_limit_paise": plan.big_day_limit_paise if has_big_days(plan) else None,
            "big_days_per_week": plan.big_days_per_week if has_big_days(plan) else 0,
            # Bigger days this week already, today left out.
            "big_days_taken": used[this_week],
        }
    absorbed = dict(n.absorbed_by_category)
    items = []
    for item in n.items:
        used = 0
        if item.category_id is not None:
            used = min(absorbed.get(item.category_id, 0), item.amount_paise)
            absorbed[item.category_id] = absorbed.get(item.category_id, 0) - used
        items.append(
            {
                "id": item.id,
                "description": item.description,
                "amount_paise": item.amount_paise,
                "spent_paise": used,
                "due_on": item.due_on.isoformat() if item.due_on else None,
                "category_id": item.category_id,
            }
        )
    check_in_day = today.weekday() == n.weekday
    from . import memory

    income = memory.income(s, user_id)
    return {
        "today": today.isoformat(),
        "month": n.period.key.isoformat(),
        # Where the month starts and ends: its 1st, or the day my salary came in.
        "period": n.period.json(),
        "days_left": n.days_left,
        "budget_paise": n.budget.amount_paise if n.budget else None,
        "spent_month_paise": n.spent,
        "planned_total_paise": n.planned_total,
        "planned_left_paise": n.planned_left,
        "trips_left_paise": n.trips_left,
        # Monthly things (recharge, subscriptions): what they come to, and what's still set aside.
        "monthly_total_paise": sum(t.amount_paise for t in n.monthly),
        "monthly_left_paise": n.monthly_left,
        "planned_items": items,
        "plan": plan_json(plan) if plan else None,
        "today_spent_paise": today_spent,
        # Today's limit: the usual one, or the bigger one if I said today is a bigger day.
        "today_limit_paise": today_limit.limit if today_limit else None,
        "today_is_big_day": bool(today_limit and today_limit.big),
        "big_days_left": big_days_left,
        "big_day_ask": ask,
        "today_left_paise": today_limit.limit - today_spent if today_limit else None,
        "buffer_paise": n.buffer,
        "available_paise": n.available(),
        "suggested_daily_limit_paise": n.suggested_daily_limit(),
        # For changing the plan by hand: whether the limits fit, and this month's spending by
        # category (trips left out), so the app can redo the sums as a planned item changes.
        "fit": fit_json(n, plan),
        "spent_by_category": {str(cid): paise for cid, paise in n.spent_by_category.items()},
        "check_in_weekday": n.weekday,
        # The part of the budget the limits don't use (`fit.spare_paise`): what I said it's for
        # ("cushion"), or null if I haven't, so the app asks.
        "spare_for": n.budget.spare_for if n.budget else None,
        # My take-home income, and what of it is outside the budget (it's what I save).
        "income_paise": income,
        "outside_budget_paise": income - n.budget.amount_paise if income is not None and n.budget else None,
        # Time to talk: no plan yet, a new month without a budget, or a check-in day not yet planned.
        "check_in_due": plan is None
        or n.budget is None
        or (check_in_day and plan.starts_on < today)
        or (today - plan.starts_on).days >= 7,
    }


def _recent_everyday_spend(s: Session, user_id: int, today: date) -> tuple[int, list[tuple[str, int]], list[int]]:
    """Average spend per day over the last 28 days, the top categories, and each logged day's
    total (days with nothing logged are left out: the app may be new)."""
    start, end = ist_day_bounds(today - timedelta(days=28), today - timedelta(days=1))
    rows = s.execute(
        select(Expense.occurred_at, Expense.category_id, Expense.my_share_paise).where(
            Expense.user_id == user_id,
            Expense.occurred_at >= start,
            Expense.occurred_at < end,
            Expense.trip_id.is_(None),
        )
    ).all()
    names = dict(s.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all())
    by_category: dict[str, int] = defaultdict(int)
    by_day: dict[date, int] = defaultdict(int)
    for occurred_at, category_id, share in rows:
        by_category[names.get(category_id, "Other")] += share
        by_day[occurred_at.astimezone(IST).date()] += share
    total = sum(by_category.values())
    top = sorted(by_category.items(), key=lambda kv: kv[1], reverse=True)[:5]
    return total // 28, top, sorted(by_day.values())


def _pattern(days: list[int]) -> str | None:
    """How my logged days spread out, so Finlyt can set usual and bigger-day limits."""
    if len(days) < 3:
        return None
    def at(fraction: float) -> int:
        return days[min(int(len(days) * fraction), len(days) - 1)]
    return (
        f"My logged days over the last 4 weeks ({len(days)} days): a typical day {rupees(at(0.5))}, "
        f"most days (8 in 10) under {rupees(at(0.8))}, the biggest {rupees(days[-1])}."
    )


def build_context(s: Session, user_id: int, today: date) -> str:
    n = load_month(s, user_id, today)
    plan = n.plan_on(today)
    names = dict(s.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all())
    lines = [
        f"Today: {today.strftime('%A %d %B %Y')}. Days left in {n.period.label}, including today: {n.days_left}.",
        f"My check-in day: {WEEKDAYS[n.weekday]}. Weeks run from one check-in to the next.",
        f"Budget for {n.period.label}: {rupees(n.budget.amount_paise) if n.budget else 'not set yet'}.",
        f"Spent so far this month (my share): {rupees(n.spent)}.",
    ]
    if n.period.salary or n.period.end != month_end(n.period.key):
        lines.insert(
            1,
            f"My month runs from the day my salary comes in: {n.period.label} is {n.period.start.strftime('%d %b')} to "
            f"{n.period.end.strftime('%d %b')} (it ends earlier if the next salary comes before that). "
            f"\"This month\" always means {n.period.label}.",
        )
    if n.items:
        lines.append("Planned items this month:")
        absorbed = dict(n.absorbed_by_category)
        for item in n.items:
            used = 0
            if item.category_id is not None:
                used = min(absorbed.get(item.category_id, 0), item.amount_paise)
                absorbed[item.category_id] = absorbed.get(item.category_id, 0) - used
            when = f" on {item.due_on.strftime('%d %b')}" if item.due_on else ""
            category = names.get(item.category_id, "Other") if item.category_id else "Other"
            passed = (
                f" (DATE PASSED: {rupees(item.amount_paise - used)} still set aside)"
                if item.due_on and item.due_on < today and used < item.amount_paise
                else ""
            )
            lines.append(f"- {item.description}: {rupees(item.amount_paise)}{when} ({category}), {rupees(used)} spent{passed}")
    else:
        lines.append("No planned items yet this month.")
    for t in n.monthly:
        lines.append(
            f"Monthly thing (set aside automatically every month; never a planned item, never against a day): "
            f"{t.name}, {rupees(t.amount_paise)}, {rupees(n.monthly_paid.get(t.id, 0))} paid this month."
        )
    for hold in n.trip_holds:
        lines.append(
            f"Trip set aside (its own budget, planned separately; not a planned item): {hold['name']}, "
            f"{rupees(hold['left_paise'])} still to come out of this month."
        )
    if plan:
        since = plan.starts_on.strftime("%d %b")
        if has_big_days(plan):
            lines.append(
                f"Current plan (since {since}): usual days {rupees(plan.daily_limit_paise)}, "
                f"{plan.big_days_per_week} bigger days a week up to {rupees(plan.big_day_limit_paise)}."
            )
        else:
            lines.append(f"Current daily limit: {rupees(plan.daily_limit_paise)} (since {since}), no bigger days.")
        week = [today - timedelta(days=i) for i in range(7, 0, -1)]
        spent_week = sum(n.flexible_by_day.get(d, 0) for d in week if d >= n.period.start)
        lines.append(f"Everyday spending in the last 7 days (this month): {rupees(spent_week)}.")
    else:
        lines.append("No daily limit set yet.")
    chosen = sorted(d for d, m in n.marks.items() if m.big and d >= today and big_amount(plan, m)) if plan else []
    if chosen:
        lines.append(
            "Bigger days I've chosen ahead: "
            + ", ".join(f"{d.strftime('%a %d %b')} (up to {rupees(big_amount(plan, n.marks[d]))})" for d in chosen)
            + ". Keep them unless I say otherwise; the app holds them."
        )
    lines.append(f"Buffer kept aside for unplanned things: {rupees(n.buffer)}.")
    average, top, days = _recent_everyday_spend(s, user_id, today)
    if top:
        lines.append(f"Average spend per day over the last 4 weeks: {rupees(average)}.")
        lines.append("Top categories over the last 4 weeks: " + ", ".join(f"{k} {rupees(v)}" for k, v in top) + ".")
    pattern = _pattern(days)
    if pattern:
        lines.append(pattern)
    available = n.available()
    if available is not None:
        lines.append(
            f"Left for everyday spending this month after what's spent and set aside: {rupees(max(available, 0))} "
            f"over {n.days_left} days, about {rupees(max(available, 0) * 7 // n.days_left)} a week."
            + (" NOTHING IS LEFT: don't propose limits until something changes." if available <= 0 else "")
        )
    suggested = n.suggested_daily_limit()
    if suggested is not None:
        lines.append(f"One flat daily limit from the formula would be {rupees(suggested)}.")
    lines.append("Categories: " + ", ".join(names.values()) + ".")
    from . import habits

    lines.append(habits.context(s, user_id, today))
    return "\n".join(lines)


def resolve_plan(s: Session, user_id: int, today: date, g) -> dict[str, Any]:
    """Gemini's proposed plan → amounts in paise, ids, and defaults worked out here."""
    n = load_month(s, user_id, today)
    categories = {
        name.lower(): cid
        for cid, name in s.execute(select(Category.id, Category.name).where(Category.user_id == user_id)).all()
    }
    issues: list[str] = []
    items = []
    first, last = item_days(n.period)
    for item in g.planned_items:
        amount = to_paise(item.amount)
        if amount <= 0 or not item.description.strip():
            continue
        due = None
        if item.date:
            try:
                due = date.fromisoformat(item.date.strip())
            except ValueError:
                due = None
            if due is not None and not (first <= due <= last):
                issues.append(f"{item.description} is dated outside this month, so the date was dropped")
                due = None
        items.append(
            {
                "description": item.description.strip()[:200],
                "amount_paise": amount,
                "due_on": due.isoformat() if due else None,
                "category_id": categories.get(item.category.strip().lower()) or categories.get("other"),
            }
        )
    _add_commitments(s, user_id, items, categories, issues)
    budget = to_paise(g.monthly_budget) if g.monthly_budget else (n.budget.amount_paise if n.budget else None)
    if not budget or budget <= 0:
        raise ApiError(422, "no_budget", "There's no monthly budget yet")
    # What's already spent against each proposed item: this month's spending in its category,
    # given to the items in that category in order, up to each one's amount.
    room = dict(n.spent_by_category)
    for item in items:
        cid = item.get("category_id")
        used = min(room.get(cid, 0), item["amount_paise"]) if cid is not None else 0
        if cid is not None:
            room[cid] = room.get(cid, 0) - used
        item["spent_paise"] = used
        item["passed"] = bool(item["due_on"]) and date.fromisoformat(item["due_on"]) < today
        if item["passed"] and used < item["amount_paise"]:
            issues.append(
                f"{item['description']} was for {date.fromisoformat(item['due_on']).strftime('%-d %b')}: "
                f"{rupees(item['amount_paise'] - used)} is still set aside for it"
            )
    planned_left = sum(i["amount_paise"] - i["spent_paise"] for i in items) + n.trips_left + n.monthly_left
    suggested = n.suggested_daily_limit(budget, planned_left) or 0
    available = n.available(budget, planned_left) or 0
    daily = floor10(to_paise(g.daily_limit)) if g.daily_limit else suggested
    if available <= 0:
        # Not a limit to suggest: nothing is left. No made-up ₹10; the card asks what to change.
        issues.append("Nothing is left for everyday spending: what's spent and set aside uses up the budget")
        daily = floor10(to_paise(g.daily_limit)) if g.daily_limit else 0
    big = floor10(to_paise(g.big_day_limit)) if g.big_day_limit else None
    big_days = min(max(int(g.big_days_per_week or 0), 0), 6)
    if not big or big <= daily or big_days == 0:
        big, big_days = None, 0
    _, _, days = _recent_everyday_spend(s, user_id, today)
    typical = days[len(days) // 2] if len(days) >= 3 else None
    busy = days[min(int(len(days) * 0.8), len(days) - 1)] if len(days) >= 3 else None
    return {
        "monthly_budget_paise": budget,
        "daily_limit_paise": daily,
        "big_day_limit_paise": big,
        "big_days_per_week": big_days,
        "suggested_daily_limit_paise": suggested,
        # For the plan card, which checks the fit as you change the numbers.
        "available_paise": available,
        "days_left": n.days_left,
        "projected_paise": projected_paise(daily, big, big_days, n.days_left),
        "planned_items": items,
        "notes": (g.summary or "").strip()[:500] or None,
        "issues": issues,
        # Where the budget goes, so the card can show it and redo the sums when I change it.
        "spent_month_paise": n.spent,
        "spent_by_category": {str(cid): paise for cid, paise in n.spent_by_category.items()},
        "trips": n.trip_holds,
        "trips_left_paise": n.trips_left,
        # Monthly things (recharge, subscriptions): what they come to, and what's still set aside.
        "monthly_total_paise": sum(t.amount_paise for t in n.monthly),
        "monthly_left_paise": n.monthly_left,
        # How my logged days usually go (last 4 weeks), for the card's suggestions.
        "typical_day_paise": typical,
        "busy_day_paise": busy,
        "check_in_weekday": n.weekday,
    }


def _add_commitments(
    s: Session, user_id: int, items: list[dict[str, Any]], categories: dict[str, int], issues: list[str] | None = None
) -> None:
    """Every active commitment is set aside each month, at its current amount (or what's left
    of it, if that's less), whether or not the AI listed it. A planned item with the commitment's
    own name is the commitment. One whose name only looks like it is left alone and pointed out:
    whether they're the same thing is mine to say."""
    from . import memory

    for c in memory.active_commitments(s, user_id):
        paid = memory.paid_so_far(s, user_id, c)
        left = c.total_paise - paid if c.total_paise else None
        if left is not None and left <= 0:
            continue
        amount = min(c.monthly_paise, left) if left is not None else c.monthly_paise
        title = " ".join(c.title.lower().split())
        existing = next((i for i in items if " ".join(i["description"].lower().split()) == title), None)
        if existing is None and issues is not None:
            for alike in items:
                name = alike["description"].lower()
                if title in name or name in title:
                    issues.append(
                        f"“{alike['description']}” looks like your commitment “{c.title}”. Both are set aside: "
                        "if they're the same thing, tell Finlyt to drop one"
                    )
        if existing is not None:
            existing["amount_paise"] = amount
            existing["description"] = c.title
            existing["category_id"] = c.category_id or existing["category_id"]
        else:
            items.append(
                {
                    "description": c.title[:200],
                    "amount_paise": amount,
                    "due_on": None,
                    "category_id": c.category_id or categories.get("other"),
                }
            )


def commit_plan(s: Session, user_id: int, today: date, data) -> None:
    period = periods.period_of(s, user_id, today)
    first = period.key
    set_budget(s, user_id, today, data.monthly_budget_paise)
    plan = set_limits(s, user_id, today, data.daily_limit_paise, data.big_day_limit_paise, data.big_days_per_week)
    plan.notes = data.notes

    owned = set(s.scalars(select(Category.id).where(Category.user_id == user_id)))
    s.execute(delete(PlannedItem).where(PlannedItem.user_id == user_id, PlannedItem.month == first))
    for item in data.planned_items:
        _check_item(owned, period, item.description, item.due_on, item.category_id)
        s.add(
            PlannedItem(
                user_id=user_id,
                month=first,
                due_on=item.due_on,
                description=item.description,
                amount_paise=item.amount_paise,
                category_id=item.category_id,
            )
        )
    s.flush()


# ── Changes by hand (the Plan tab), outside a check-in ───────────────────────
# Each changes only the number it's given. Whether the plan still fits is in `status` (`fit`), for
# the app to show; nothing else is moved to make it fit, since that's mine to decide.


def set_budget(s: Session, user_id: int, today: date, amount_paise: int) -> Budget:
    """This month's budget, made or changed."""
    first = periods.period_of(s, user_id, today).key
    budget = s.scalar(select(Budget).where(Budget.user_id == user_id, Budget.month == first))
    if budget is None:
        budget = Budget(user_id=user_id, month=first, amount_paise=amount_paise)
        s.add(budget)
    budget.amount_paise = amount_paise
    s.flush()
    return budget


def set_spare_for(s: Session, user_id: int, today: date, spare_for: str | None) -> None:
    """What this month's spare is for ("cushion"), or null to be asked again."""
    budget = s.scalar(select(Budget).where(Budget.user_id == user_id, Budget.month == periods.period_of(s, user_id, today).key))
    if budget is None:
        raise ApiError(422, "no_budget", "There's no monthly budget yet")
    budget.spare_for = spare_for
    s.flush()


def set_limits(s: Session, user_id: int, today: date, daily: int, big: int | None, big_days: int) -> SpendingPlan:
    """Limits from today on. Days before today keep the limits they had (their buffer is already
    counted), so a change is a plan that starts today, or today's plan changed."""
    plan = s.scalar(select(SpendingPlan).where(SpendingPlan.user_id == user_id, SpendingPlan.starts_on == today))
    if plan is None:
        plan = SpendingPlan(user_id=user_id, starts_on=today, daily_limit_paise=daily)
        s.add(plan)
    plan.daily_limit_paise = daily
    plan.big_day_limit_paise = big if big_days else None
    plan.big_days_per_week = big_days if big else 0
    s.flush()
    return plan


def item_days(period: Period) -> tuple[date, date]:
    """The days a planned item of this month can be dated: from where the month starts to the end
    of its calendar month (kept even if the next salary comes a day or two before that)."""
    return min(period.start, period.key), max(period.end, month_end(period.key))


def _check_item(owned: set[int], period: Period, description: str, due_on: date | None, category_id: int | None) -> None:
    if category_id is not None and category_id not in owned:
        raise ApiError(422, "unknown_category", f"Category {category_id} doesn't exist")
    first, last = item_days(period)
    if due_on is not None and not (first <= due_on <= last):
        raise ApiError(422, "bad_date", f"{description} isn't dated this month")


def _owned_categories(s: Session, user_id: int) -> set[int]:
    return set(s.scalars(select(Category.id).where(Category.user_id == user_id)))


def add_item(
    s: Session, user_id: int, today: date, *, description: str, amount_paise: int, due_on: date | None, category_id: int | None
) -> PlannedItem:
    """Something set aside this month."""
    period = periods.period_of(s, user_id, today)
    description = description.strip()[:200]
    _check_item(_owned_categories(s, user_id), period, description, due_on, category_id)
    item = PlannedItem(
        user_id=user_id, month=period.key, due_on=due_on, description=description, amount_paise=amount_paise, category_id=category_id
    )
    s.add(item)
    s.flush()
    return item


def get_item(s: Session, user_id: int, today: date, item_id: int) -> PlannedItem:
    """One of this month's planned items. An earlier month's is history: its days are gone."""
    item = s.get(PlannedItem, item_id)
    if item is None or item.user_id != user_id:
        raise ApiError(404, "not_found", "That isn't set aside any more.")
    if item.month != periods.period_of(s, user_id, today).key:
        raise ApiError(409, "past_month", "That was set aside for another month, which can't be changed now.")
    return item


def change_item(s: Session, user_id: int, today: date, item: PlannedItem, changes: dict[str, Any]) -> PlannedItem:
    """`changes` holds only the fields sent; a null day or category clears it."""
    description = (changes.get("description") or item.description).strip()[:200]
    due_on = changes.get("due_on", item.due_on)
    category_id = changes.get("category_id", item.category_id)
    # Checked before anything is set: the check's query would flush a bad category first.
    _check_item(_owned_categories(s, user_id), periods.period_for(s, user_id, item.month), description, due_on, category_id)
    item.description, item.due_on, item.category_id = description, due_on, category_id
    if changes.get("amount_paise") is not None:
        item.amount_paise = changes["amount_paise"]
    s.flush()
    return item


def fit_json(n: MonthNumbers, plan: SpendingPlan | None) -> dict[str, Any] | None:
    """Whether the limits fit what the budget leaves, counted from the start of today to the month's
    end (today's everyday spending is added back, since today's whole limit is in the projection).
    None without a budget or limits. Negative `spare_paise`: the limits need that much more."""
    available = n.available()
    if available is None or plan is None:
        return None
    room = available + n.flexible_by_day.get(n.today, 0)
    big_days = plan.big_days_per_week if has_big_days(plan) else 0
    # Plus what the bigger days I chose add beyond the plan's count (or their own limits).
    chosen = n.chosen_extra()
    projected = projected_paise(plan.daily_limit_paise, plan.big_day_limit_paise, big_days, n.days_left) + chosen
    return {"room_paise": room, "projected_paise": projected, "spare_paise": room - projected, "chosen_extra_paise": chosen}


# ── Single days: bigger days I choose, and the weeks ahead ───────────────────


def day_window(n: MonthNumbers) -> tuple[date, date]:
    """The days I can say something about: from this week's start (or the month's, if earlier) to
    the end of the weeks shown."""
    this_week = week_start(n.today, n.weekday)
    return min(this_week, n.period.start), this_week + timedelta(days=7 * WEEKS_AHEAD - 1)


def set_day(s: Session, user_id: int, today: date, day: date, big: bool, limit_paise: int | None) -> None:
    """Say a day is a bigger day (with the plan's bigger limit, or its own), or that it isn't.
    "Isn't" for a day still to come just clears it: if it goes over, Finlyt asks then."""
    n = load_month(s, user_id, today)
    first, last = day_window(n)
    if not (first <= day <= last):
        raise ApiError(422, "bad_day", "That day can't be changed: it's before this month or too far ahead.")
    plan = n.plan_on(day)
    if plan is None:
        raise ApiError(422, "no_plan", "Set a daily limit first.")
    if big:
        if limit_paise is not None and limit_paise <= plan.daily_limit_paise:
            raise ApiError(422, "not_bigger", f"A bigger day's limit has to be more than the usual {rupees(plan.daily_limit_paise)}.")
        if limit_paise is None and not has_big_days(plan):
            raise ApiError(422, "needs_limit", "Your plan has no bigger-day limit, so say how much this day can go up to.")
    mark = n.marks.get(day)
    if not big and day > today:
        if mark is not None:
            s.delete(mark)
    else:
        if mark is None:
            mark = PlanDay(user_id=user_id, day=day, big=big)
            s.add(mark)
        mark.big = big
        mark.limit_paise = limit_paise if big else None
    s.flush()


def weeks(s: Session, user_id: int, today: date) -> dict[str, Any]:
    """This week and the ones after it, day by day: each day's limit, whether it's a bigger day,
    what was spent on the days so far, and whether the limits fit the month."""
    n = load_month(s, user_id, today)
    plan = n.plan_on(today)
    first, last = day_window(n)
    this_week = week_start(today, n.weekday)
    limits, _ = n.day_limits(last)
    per_week = plan.big_days_per_week if plan is not None and has_big_days(plan) else 0
    step = plan.big_day_limit_paise - plan.daily_limit_paise if plan is not None and has_big_days(plan) else 0
    out = []
    for w in range(WEEKS_AHEAD):
        start = this_week + timedelta(days=7 * w)
        days = []
        for i in range(7):
            day = start + timedelta(days=i)
            limit = limits.get(day)
            spent = n.everyday_on(day) if day <= today else None
            mark = n.marks.get(day)
            days.append(
                {
                    "day": day.isoformat(),
                    "when": "today" if day == today else "past" if day < today else "future",
                    # Null before the first limits were set.
                    "limit_paise": limit.limit if limit else None,
                    "big": bool(limit and limit.big),
                    # Its own limit, not the plan's bigger-day one.
                    "own_limit": bool(limit and limit.big and mark is not None and mark.limit_paise == limit.limit),
                    # I answered "no": the day stays over.
                    "said_no": mark is not None and not mark.big,
                    "spent_paise": spent,
                    # Everything spent that day: also what went to set-aside things or a trip,
                    # which doesn't count against the day's limit.
                    "total_spent_paise": max(n.total_by_day.get(day, 0), spent) if spent is not None else None,
                    # Past its limit with nothing said yet: the question is open.
                    "ask": bool(limit and spent is not None and mark is None and day >= ASK_FROM and spent > limit.limit),
                    "editable": limit is not None and first <= day <= last,
                    # Away on a trip: that day's spending is the trip's.
                    "trip": day in n.trip_days,
                    # After this month ends: next month's budget, which isn't set yet.
                    "next_month": day > n.period.end,
                }
            )
        chosen = sum(1 for d in days if d["big"])
        open_days = sum(1 for d in days if d["when"] != "past" and not d["big"] and not d["said_no"])
        not_chosen = min(max(per_week - chosen, 0), open_days)
        total = sum(d["limit_paise"] or 0 for d in days)
        out.append(
            {
                "start": start.isoformat(),
                "end": (start + timedelta(days=6)).isoformat(),
                "days": days,
                "big_days": chosen,
                # The plan's bigger days this week that no day has been chosen for yet.
                "big_days_not_chosen": not_chosen,
                # What the week allows as chosen, and if the days not chosen yet are used too.
                "limit_total_paise": total,
                "up_to_paise": total + not_chosen * step,
                "spent_paise": sum(d["spent_paise"] or 0 for d in days),
                "total_spent_paise": sum(d["total_spent_paise"] or 0 for d in days),
            }
        )
    return {
        "today": today.isoformat(),
        "check_in_weekday": n.weekday,
        "period": n.period.json(),
        "plan": plan_json(plan) if plan else None,
        "weeks": out,
        "fit": fit_json(n, plan),
        "status": status(s, user_id, today),
    }


def set_check_in_weekday(s: Session, user_id: int, weekday: int) -> None:
    user = s.get(User, user_id)
    if user is not None:
        user.check_in_weekday = weekday


def today_in_ist(now: datetime) -> date:
    return now.astimezone(IST).date()
