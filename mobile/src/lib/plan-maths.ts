// The sums behind the check-in's plan card, done on the phone so they follow every change: what
// the month leaves for everyday spending, what a week of limits comes to, and limits to suggest.
// The same rules as the server (backend services/planning.py).
import { formatPaise } from "./money";
import type { PlannedItem, ProposedPlan } from "./types";

export const floor10 = (paise: number) => Math.max(Math.floor(paise / 1000) * 1000, 0);

/** What's still held for set-aside items: each counts what's already spent in its category, in order. */
export function setAsideLeft(items: PlannedItem[], spentByCategory: Record<string, number>): number {
  const room = { ...spentByCategory };
  let left = 0;
  for (const item of items) {
    const key = item.category_id != null ? String(item.category_id) : null;
    const used = key ? Math.min(room[key] ?? 0, item.amount_paise) : 0;
    if (key) room[key] = (room[key] ?? 0) - used;
    left += item.amount_paise - used;
  }
  return left;
}

/** What the month leaves for everyday spending, from today to its end. */
export function everydayLeft(plan: ProposedPlan, budget: number, items: PlannedItem[]): number {
  if (plan.spent_month_paise == null || plan.spent_by_category == null) {
    // An older server: only its own figure, moved by the budget change.
    return plan.available_paise + (budget - plan.monthly_budget_paise);
  }
  return budget - plan.spent_month_paise - setAsideLeft(items, plan.spent_by_category) - (plan.trips_left_paise ?? 0) - (plan.monthly_left_paise ?? 0);
}

export type Limits = { daily: number; bigDays: number; big: number };

export function weekly({ daily, bigDays, big }: Limits): number {
  return daily * 7 + (bigDays > 0 ? (big - daily) * bigDays : 0);
}

/** What the limits allow over `days` days, with the bigger days spread over the weeks. */
export function projected({ daily, bigDays, big }: Limits, days: number): number {
  const extra = bigDays > 0 ? (big - daily) * bigDays : 0;
  return daily * days + Math.floor((extra * days) / 7);
}

export type Suggestion = Limits & { key: string; title: string; note: string };

/**
 * Ways to spend what's left, each fitting it: like my last four weeks (if that fits), the same
 * every day, a couple of bigger days, or leaving some spare. Nothing when nothing is left.
 */
export function suggest(available: number, days: number, typical?: number | null, busy?: number | null): Suggestion[] {
  if (available <= 0 || days <= 0) return [];
  const out: Suggestion[] = [];
  const weekCap = (available * 7) / days;
  const fits = (l: Limits) => projected(l, days) <= available;

  // Like my usual days, if I've logged enough of them and that fits.
  if (typical && busy && typical >= 1000) {
    const usual: Limits = { daily: Math.ceil(typical / 1000) * 1000, bigDays: 2, big: Math.ceil(busy / 1000) * 1000 };
    if (usual.big <= usual.daily) usual.bigDays = 0;
    if (fits(usual)) {
      out.push({
        ...usual,
        key: "usual",
        title: "Like your last 4 weeks",
        note: usual.bigDays
          ? `${formatPaise(usual.daily)} most days, up to ${formatPaise(usual.big)} on 2 days`
          : `${formatPaise(usual.daily)} a day`,
      });
    }
  }
  const flat = floor10(available / days);
  if (flat >= 1000) out.push({ key: "flat", title: "The same every day", daily: flat, bigDays: 0, big: flat, note: `${formatPaise(flat)} a day` });

  // Two bigger days a week, as much bigger as my busy days are (twice a usual day if unknown).
  const ratio = typical && busy && busy > typical * 1.3 ? Math.min(Math.max(busy / typical, 1.5), 4) : 2;
  const daily = floor10(weekCap / (7 + (ratio - 1) * 2));
  const big = floor10(daily * ratio);
  if (daily >= 1000 && big > daily && !out.some((s) => s.bigDays === 2 && s.daily === daily)) {
    out.push({
      key: "bigger",
      title: "Less most days, 2 bigger days",
      daily,
      bigDays: 2,
      big,
      note: `${formatPaise(daily)} most days, up to ${formatPaise(big)} on 2 days`,
    });
  }
  const spare = floor10((available * 0.85) / days);
  if (spare >= 1000 && spare < flat) {
    out.push({
      key: "spare",
      title: "Keep some spare",
      daily: spare,
      bigDays: 0,
      big: spare,
      note: `${formatPaise(spare)} a day, about ${formatPaise(available - spare * days)} left over`,
    });
  }
  return out.slice(0, 3);
}

export function sameLimits(a: Limits, b: Limits): boolean {
  return a.daily === b.daily && a.bigDays === b.bigDays && (a.bigDays === 0 || a.big === b.big);
}
