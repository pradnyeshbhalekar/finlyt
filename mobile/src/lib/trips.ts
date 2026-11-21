// Trip budgets: wording and grouping shared by the trip chat's card, the trip screen and the
// question after saving. The numbers come from the server (backend services/trips.py).
import { formatPaise } from "./money";
import type { TripItem, TripItemDraft, TripKind, TripSummary } from "./types";

export const KIND_LABELS: Record<TripKind, string> = {
  travel: "Travel",
  travel_snacks: "Snacks on the way",
  stay: "Stay",
  breakfast: "Breakfast",
  brunch: "Brunch",
  lunch: "Lunch",
  snacks: "Evening snacks",
  dinner: "Dinner",
  activity: "Activity",
  other: "Other",
};

export const KINDS = Object.keys(KIND_LABELS) as TripKind[];

function parse(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** "Sat, 28 Nov" */
export function tripDay(day: string): string {
  return parse(day).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

/** "28–29 Nov", "30 Nov – 2 Dec", "28 Nov" */
export function tripDates(startsOn: string, endsOn: string): string {
  const a = parse(startsOn);
  const b = parse(endsOn);
  const month = (d: Date) => d.toLocaleDateString("en-IN", { month: "short" });
  if (startsOn === endsOn) return `${a.getDate()} ${month(a)}`;
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${month(a)}`;
  return `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

/** Every day of the trip, YYYY-MM-DD. */
export function tripDays(startsOn: string, endsOn: string): string[] {
  const out: string[] = [];
  const day = parse(startsOn);
  const end = parse(endsOn);
  while (day <= end && out.length < 62) {
    out.push(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`);
    day.setDate(day.getDate() + 1);
  }
  return out;
}

/** The parts grouped for display: the whole trip first, then each day in order. */
export function groupItems<T extends TripItemDraft>(items: T[]): { day: string | null; items: T[] }[] {
  const groups: { day: string | null; items: T[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.day === item.day) last.items.push(item);
    else groups.push({ day: item.day, items: [item] });
  }
  return groups;
}

/** Under a part's name: "Sorted", "₹320 of ₹400", "₹1,000 paid · ₹800 to pay". */
export function itemNote(item: TripItem): string {
  if (item.status === "sorted") return item.spent_paise > 0 ? `Sorted · ${formatPaise(item.spent_paise)} spent anyway` : "Sorted";
  const parts: string[] = [];
  if (item.paid_paise > 0) parts.push(`${formatPaise(item.paid_paise)} paid`);
  if (item.spent_paise > 0) parts.push(`${formatPaise(item.spent_paise)} spent`);
  if (item.left_paise < 0) parts.push(`${formatPaise(-item.left_paise)} over`);
  else if (parts.length) parts.push(`${formatPaise(item.left_paise)} to go`);
  if (item.estimate) parts.push("estimate");
  return parts.length ? parts.join(" · ") : "Nothing spent yet";
}

/** One line for a trip in a list: "₹2,050 left of ₹3,050", "₹120 over". */
export function tripNote(t: TripSummary): string {
  const when = t.state === "active" ? "On now" : t.state === "done" ? "Done" : tripDates(t.starts_on, t.ends_on);
  const money =
    t.left_paise < 0
      ? `${formatPaise(-t.left_paise)} over its ${formatPaise(t.limit_paise)}`
      : t.state === "done"
        ? `${formatPaise(t.paid_paise + t.spent_paise)} of ${formatPaise(t.limit_paise)}`
        : `${formatPaise(t.left_paise)} left of ${formatPaise(t.limit_paise)}`;
  return `${when} · ${money}`;
}
