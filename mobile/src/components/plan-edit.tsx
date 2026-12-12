// Changing this month's plan by hand on the Plan tab: the budget, the limits (from today), and the
// things set aside. Each sheet shows whether the plan still fits as you change it, and says so
// plainly when it doesn't; nothing else is moved to make it fit. That's yours to decide.
import { router } from "expo-router";
import { MessagesSquare, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { confirmDelete } from "@/lib/ask-sheet";
import { isoDate } from "@/lib/dates";
import { currentLimits, everydayRoom, useAddPlannedItem, useChangePlannedItem, useSetBudget, useSetLimits, type EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise, parseRupees } from "@/lib/money";
import { floor10, projected, weekly, type Limits } from "@/lib/plan-maths";
import type { Category, PlannedItem } from "@/lib/types";

import { categoryIcon } from "./category-icon";
import { Meter } from "./charts";
import { AmountStepper, CountStepper } from "./steppers";
import { Button, Chip, Field, IconButton, Sheet, Txt } from "./ui";

export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function monthName(st: EditablePlanStatus): string {
  return new Date(`${st.month}T00:00:00`).toLocaleDateString("en-IN", { month: "long" });
}

/** Does it fit: what the limits come to by the month's end against what's left. */
export function FitNote({ room, limits, days, month }: { room: number | null; limits: Limits | null; days: number; month: string }) {
  if (room == null) {
    return (
      <Txt tone="muted" className="text-sm leading-5">
        There&apos;s no budget for {month} yet, so Finlyt can&apos;t check this fits.
      </Txt>
    );
  }
  if (room <= 0) {
    return (
      <View className="rounded-2xl bg-warn-bg px-3 py-2.5">
        <Txt tone="warn" className="text-sm leading-5">
          {room < 0
            ? `Spent and set aside come to ${formatPaise(-room)} more than the budget, so nothing is left for everyday spending.`
            : "Spent and set aside use up the whole budget, so nothing is left for everyday spending."}{" "}
          Raise the budget or lower something set aside, or keep it like this.
        </Txt>
      </View>
    );
  }
  if (!limits || limits.daily <= 0) {
    return (
      <Txt tone="muted" className="text-sm leading-5">
        {formatPaise(room)} left for everyday spending, about {formatPaise(floor10(room / Math.max(days, 1)))} a day.
      </Txt>
    );
  }
  const total = projected(limits, days);
  const spare = room - total;
  return (
    <View>
      <Meter ratio={total / room} />
      <Txt weight="medium" tone={spare < 0 ? "warn" : "fg"} className="mt-2 text-sm leading-5">
        Your limits come to {formatPaise(total)} by the end of {month}, out of {formatPaise(room)} left.{" "}
        {spare >= 0 ? `${formatPaise(spare)} to spare.` : `That's ${formatPaise(-spare)} more than is left.`}
      </Txt>
    </View>
  );
}

function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <Txt tone="danger" className="mt-2 text-sm">
      {error}
    </Txt>
  ) : null;
}

// ── The budget ───────────────────────────────────────────────────────────────

/** `start`: an amount to offer instead of the current budget (the Saving plan's "lower it to fit"). It's only
 * filled in: nothing changes until Save. */
export function BudgetSheet({
  visible,
  onClose,
  st,
  start,
}: {
  visible: boolean;
  onClose: () => void;
  st: EditablePlanStatus;
  start?: number | null;
}) {
  return <Sheet visible={visible} onClose={onClose}>{visible ? <BudgetForm st={st} start={start ?? null} onClose={onClose} /> : null}</Sheet>;
}

function BudgetForm({ st, start, onClose }: { st: EditablePlanStatus; start: number | null; onClose: () => void }) {
  const save = useSetBudget();
  const month = monthName(st);
  const initial = start ?? st.budget_paise;
  const [text, setText] = useState(initial ? String(Math.round(initial / 100)) : "");
  const [error, setError] = useState<string | null>(null);
  const budget = parseRupees(text);
  const limits = currentLimits(st);
  const room = budget ? everydayRoom(st, { budget }) : null;
  const before = everydayRoom(st);
  const fits = room == null || (room > 0 && (!limits || projected(limits, st.days_left) <= room));
  const worse = before == null || (room != null && room < before);

  async function submit() {
    if (!budget) return;
    setError(null);
    try {
      await save.mutateAsync(budget);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="text-lg">
        Budget for {month}
      </Txt>
      <Txt tone="muted" className="mb-4 mt-1 text-sm leading-5">
        For the whole month. {formatPaise(st.spent_month_paise)} spent so far
        {st.planned_left_paise > 0 ? `, ${formatPaise(st.planned_left_paise)} still set aside` : ""}.
      </Txt>
      <Field label="Amount (₹)" value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="30000" autoFocus />
      {budget ? <FitNote room={room} limits={limits} days={st.days_left} month={month} /> : null}
      {budget && !fits ? (
        <Txt tone="muted" className="mt-2 text-sm leading-5">
          Your limits and what&apos;s set aside stay as they are: change those too if you want it to fit.
        </Txt>
      ) : null}
      <ErrorText error={error} />
      <Button
        label={!fits && worse ? "Save anyway" : "Save"}
        onPress={() => void submit()}
        loading={save.isPending}
        disabled={!budget || budget === st.budget_paise}
        className="mt-4"
      />
    </ScrollView>
  );
}

// ── The limits ───────────────────────────────────────────────────────────────

export function LimitsSheet({
  visible,
  onClose,
  st,
  startDaily,
}: {
  visible: boolean;
  onClose: () => void;
  st: EditablePlanStatus;
  /** A usual-day limit to start from (offered, e.g. to make up going over); saved only on Save. */
  startDaily?: number | null;
}) {
  return <Sheet visible={visible} onClose={onClose}>{visible ? <LimitsForm st={st} onClose={onClose} startDaily={startDaily ?? null} /> : null}</Sheet>;
}

function LimitsForm({ st, onClose, startDaily }: { st: EditablePlanStatus; onClose: () => void; startDaily: number | null }) {
  const save = useSetLimits();
  const month = monthName(st);
  const room = everydayRoom(st);
  const days = st.days_left;
  const flat = room != null && room > 0 ? floor10(room / Math.max(days, 1)) : 0;
  const saved = currentLimits(st);
  // Without limits yet, it starts from one that fits (or ₹100), to change before saving.
  const [limits, setLimits] = useState<Limits>(() => {
    const start = saved ?? { daily: flat >= 1000 ? flat : 10000, bigDays: 0, big: 0 };
    return startDaily ? { ...start, daily: startDaily, big: start.big <= startDaily ? startDaily + 5000 : start.big } : start;
  });
  const [error, setError] = useState<string | null>(null);
  const fits = room == null || (room > 0 && projected(limits, days) <= room);
  const unchanged =
    saved != null &&
    saved.daily === limits.daily &&
    saved.bigDays === limits.bigDays &&
    (limits.bigDays === 0 || saved.big === limits.big);
  const worse = saved == null || projected(limits, days) > projected(saved, days);

  function changeDaily(daily: number) {
    setLimits((l) => ({ ...l, daily, big: l.big <= daily ? daily + 5000 : l.big }));
  }

  async function submit() {
    setError(null);
    try {
      await save.mutateAsync({
        daily_limit_paise: limits.daily,
        big_day_limit_paise: limits.bigDays > 0 ? limits.big : null,
        big_days_per_week: limits.bigDays,
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="text-lg">
        {saved ? "Your limits" : "Set a daily limit"}
      </Txt>
      <Txt tone="muted" className="mt-1 text-sm leading-5">
        {saved
          ? `Today: ${formatPaise(st.today_spent_paise)} spent of ${formatPaise(st.today_limit_paise ?? saved.daily)}.`
          : "For everyday spending: food, autos, chai."}
      </Txt>
      <View className="mt-2">
        <AmountStepper label="A normal day" hint="most days" paise={limits.daily} min={1000} step={1000} onChange={changeDaily} />
        <CountStepper
          label="Days that cost more"
          hint="an outing, a movie: how many a week"
          value={limits.bigDays}
          max={6}
          onChange={(bigDays) => setLimits((l) => ({ ...l, bigDays, big: l.big > l.daily ? l.big : l.daily * 2 }))}
        />
        {limits.bigDays > 0 ? (
          <AmountStepper
            label="On those days, up to"
            paise={limits.big}
            min={limits.daily + 1000}
            step={5000}
            onChange={(big) => setLimits((l) => ({ ...l, big }))}
          />
        ) : null}
      </View>
      <Txt tone="muted" className="mb-3 text-xs leading-4">
        About {formatPaise(weekly(limits))} a week.
        {limits.bigDays > 0 ? ` You choose which days are the bigger ones: ahead of time, or when Finlyt asks after a day goes past ${formatPaise(limits.daily)}.` : ""}
      </Txt>
      <FitNote room={room} limits={limits} days={days} month={month} />
      {!fits && flat >= 1000 && flat !== limits.daily ? (
        <View className="mt-2 flex-row flex-wrap">
          <Chip label={`${formatPaise(flat)} every day fits`} selected={false} onPress={() => setLimits({ daily: flat, bigDays: 0, big: flat })} />
        </View>
      ) : null}
      <Txt tone="muted" className="mt-3 text-sm leading-5">
        From today. Days before today keep the limits they had.
      </Txt>
      <ErrorText error={error} />
      <Button
        label={!fits && worse ? "Save anyway" : "Save"}
        onPress={() => void submit()}
        loading={save.isPending}
        disabled={unchanged || limits.daily <= 0}
        className="mt-4"
      />
      <Button
        label="Talk it through with Finlyt"
        icon={MessagesSquare}
        variant="ghost"
        onPress={() => {
          onClose();
          router.push("/plan/chat");
        }}
        className="mt-1"
      />
    </ScrollView>
  );
}

// ── Something set aside ──────────────────────────────────────────────────────

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

/** A day this month, or none. Earlier days are fine (rent paid on the 2nd); other months aren't. */
function MonthDays({
  month,
  start,
  value,
  onPick,
}: {
  month: string;
  /** Where the month starts when that's before its 1st (the salary came in). */
  start?: string;
  value: string | null;
  onPick: (day: string | null) => void;
}) {
  const [y, m] = month.split("-").map(Number);
  const daysIn = new Date(y, m, 0).getDate();
  const first = isoDate(new Date(y, m - 1, 1));
  // Salary-day days before the 1st come first, in the same grid.
  const early: string[] = [];
  if (start && start < first) {
    const [sy, sm, sd] = start.split("-").map(Number);
    for (let d = new Date(sy, sm - 1, sd); isoDate(d) < first && early.length < 16; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      early.push(isoDate(d));
    }
  }
  const [fy, fm, fd] = (early[0] ?? first).split("-").map(Number);
  const blanks = (new Date(fy, fm - 1, fd).getDay() + 6) % 7; // Monday first
  const today = isoDate(new Date());
  const cells: (string | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...early,
    ...Array.from({ length: daysIn }, (_, i) => isoDate(new Date(y, m - 1, i + 1))),
  ];
  return (
    <View>
      <View className="flex-row flex-wrap">
        <Chip label="No day, any time this month" selected={value === null} onPress={() => onPick(null)} />
      </View>
      <View className="flex-row">
        {DAY_LETTERS.map((w, i) => (
          <Txt key={i} tone="muted" className="flex-1 text-center text-xs">
            {w}
          </Txt>
        ))}
      </View>
      <View className="mt-1 flex-row flex-wrap">
        {cells.map((cell, i) => {
          if (!cell) return <View key={`b${i}`} style={{ width: `${100 / 7}%` }} className="h-10" />;
          const picked = cell === value;
          return (
            <Pressable
              key={cell}
              onPress={() => onPick(cell)}
              accessibilityRole="button"
              accessibilityState={{ selected: picked }}
              accessibilityLabel={new Date(`${cell}T12:00:00`).toDateString()}
              style={{ width: `${100 / 7}%` }}
              className="h-10 items-center justify-center"
            >
              <View className={`h-9 w-9 items-center justify-center rounded-full ${picked ? "bg-brand" : ""}`}>
                <Txt weight={cell === today || picked ? "semibold" : "regular"} tone={picked ? "onBrand" : cell === today ? "accent" : "fg"}>
                  {Number(cell.slice(8))}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Add something to set aside (`item` null), or change or delete one. `commitment` is the name of
 * the commitment it is, if it's one: every check-in sets those aside again. Deleting closes the
 * sheet and asks first; `onDelete` (the screen's) runs it once confirmed.
 */
export function PlannedItemSheet({
  visible,
  onClose,
  st,
  item,
  categories,
  commitment,
  onDelete,
  start,
}: {
  visible: boolean;
  onClose: () => void;
  st: EditablePlanStatus;
  item: PlannedItem | null;
  categories: Category[];
  commitment?: string | null;
  onDelete: (id: number) => void;
  /** A new item with these filled in (from the week's forecast); nothing is saved until Save. */
  start?: { description: string; amount_paise: number | null; due_on: string | null } | null;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {visible ? (
        <ItemForm st={st} item={item} start={item ? null : (start ?? null)} categories={categories} commitment={commitment ?? null} onClose={onClose} onDelete={onDelete} />
      ) : null}
    </Sheet>
  );
}

function ItemForm({
  st,
  item,
  start,
  categories,
  commitment,
  onClose,
  onDelete,
}: {
  st: EditablePlanStatus;
  item: PlannedItem | null;
  start: { description: string; amount_paise: number | null; due_on: string | null } | null;
  categories: Category[];
  commitment: string | null;
  onClose: () => void;
  onDelete: (id: number) => void;
}) {
  const add = useAddPlannedItem();
  const change = useChangePlannedItem();
  const month = monthName(st);
  const [description, setDescription] = useState(item?.description ?? start?.description ?? "");
  const [amountText, setAmountText] = useState(
    item ? String(item.amount_paise / 100) : start?.amount_paise ? String(start.amount_paise / 100) : "",
  );
  const [day, setDay] = useState<string | null>(item?.due_on ?? start?.due_on ?? null);
  const [picking, setPicking] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(item?.category_id ?? null);
  const [error, setError] = useState<string | null>(null);

  const amount = parseRupees(amountText);
  const spent = item?.spent_paise ?? 0;
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const draft: PlannedItem | null = amount ? { description: description.trim(), amount_paise: amount, due_on: day, category_id: categoryId } : null;
  // The month's items as they would be: this one changed, added, or (for the sum) as it was.
  const items = draft
    ? item
      ? st.planned_items.map((i) => (i.id === item.id ? draft : i))
      : [...st.planned_items, draft]
    : st.planned_items;
  const room = everydayRoom(st, { items });
  const before = everydayRoom(st);
  const limits = currentLimits(st);
  const fits = room == null || (room > 0 && (!limits || projected(limits, st.days_left) <= room));
  const worse = room != null && before != null && room < before;
  const changed =
    !item ||
    description.trim() !== item.description ||
    amount !== item.amount_paise ||
    day !== item.due_on ||
    categoryId !== item.category_id;
  const ready = description.trim().length > 0 && !!amount && (categoryId !== null || item !== null) && changed;
  const today = isoDate(new Date());
  const passed = !!item?.due_on && item.due_on < today && spent < item.amount_paise;

  async function submit() {
    if (!draft) return;
    setError(null);
    try {
      if (item?.id != null) {
        await change.mutateAsync({
          id: item.id,
          ...(draft.description !== item.description ? { description: draft.description } : {}),
          ...(draft.amount_paise !== item.amount_paise ? { amount_paise: draft.amount_paise } : {}),
          ...(draft.due_on !== item.due_on ? { due_on: draft.due_on } : {}),
          ...(draft.category_id !== item.category_id ? { category_id: draft.category_id } : {}),
        });
      } else {
        await add.mutateAsync({ ...draft });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function askDelete() {
    if (item?.id == null) return;
    const id = item.id;
    const message = [
      spent > 0
        ? `${formatPaise(spent)} you logged against it counts as everyday spending again, on the days you logged it.`
        : `${formatPaise(item.amount_paise)} stops being set aside.`,
      commitment ? `It's your commitment “${commitment}”, so your next check-in sets it aside again.` : null,
    ]
      .filter(Boolean)
      .join(" ");
    onClose();
    confirmDelete(`Delete “${item.description}”?`, message, () => onDelete(id));
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View className="flex-row items-center">
        <Txt weight="semibold" className="flex-1 text-lg" numberOfLines={2}>
          {item ? item.description : "Set something aside"}
        </Txt>
        {item?.id != null ? <IconButton icon={Trash2} label={`Delete ${item.description}`} tone="muted" onPress={askDelete} /> : null}
      </View>
      {item ? (
        <View className="mb-2 mt-2">
          <Meter ratio={Math.min(spent / Math.max(item.amount_paise, 1), 1)} />
          <Txt tone="muted" className="mt-1.5 text-sm">
            {spent >= item.amount_paise ? "Paid" : `${formatPaise(spent)} spent of ${formatPaise(item.amount_paise)}`}
            {item.category_id != null && names.get(item.category_id) ? ` · what you log in ${names.get(item.category_id)}` : ""}
          </Txt>
        </View>
      ) : (
        <Txt tone="muted" className="mb-2 mt-1 text-sm leading-5">
          A bigger thing this month, like rent or a gift. It comes out of the budget first, and what you log in its
          category counts against it, not your daily limit.
        </Txt>
      )}
      {passed ? (
        <View className="mb-3 rounded-2xl bg-warn-bg px-3 py-2.5">
          <Txt tone="warn" className="text-sm leading-5">
            Its day ({shortDate(item.due_on as string)}) has gone and {formatPaise(item.amount_paise - spent)} is still set aside. If it
            didn&apos;t happen, delete it; if it moved, change the day.
          </Txt>
        </View>
      ) : null}
      {commitment ? (
        <Txt tone="muted" className="mb-3 text-sm leading-5">
          This is your commitment “{commitment}”. Every check-in sets it aside again: to stop that, pause it in What Finlyt
          remembers.
        </Txt>
      ) : null}

      <Field label="What for" value={description} onChangeText={setDescription} placeholder="Rent" className="mt-2" />
      <Field label="Amount (₹)" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="15000" />
      {item && amount && spent > amount ? (
        <Txt tone="warn" className="mb-3 text-sm leading-5">
          {formatPaise(spent)} is already logged against it, so {formatPaise(spent - amount)} of that would count as everyday
          spending, on the days you logged it.
        </Txt>
      ) : null}

      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        Day
      </Txt>
      <Pressable
        onPress={() => setPicking((v) => !v)}
        accessibilityRole="button"
        className="mb-3 h-12 justify-center rounded-2xl bg-surface px-4 active:opacity-70"
      >
        <Txt>{day ? shortDate(day) : "No day, any time this month"}</Txt>
      </Pressable>
      {picking ? (
        <View className="mb-3">
          <MonthDays
            month={st.month}
            start={st.period?.start}
            value={day}
            onPick={(d) => {
              setDay(d);
              setPicking(false);
            }}
          />
        </View>
      ) : null}

      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        Category
      </Txt>
      <Txt tone="muted" className="mb-2 text-xs leading-4">
        What you log in it this month counts against this.
      </Txt>
      <View className="flex-row flex-wrap">
        {categories.filter((c) => !c.hidden || c.id === item?.category_id).map((c) => (
          <Chip key={c.id} label={c.name} icon={categoryIcon(c.name)} selected={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
        ))}
      </View>
      {item && spent > 0 && categoryId !== item.category_id ? (
        <Txt tone="warn" className="mb-2 text-sm leading-5">
          {formatPaise(spent)} logged in {names.get(item.category_id ?? -1) ?? "its category"} counted against it. In{" "}
          {categoryId != null ? names.get(categoryId) : "no category"}, only what you log there counts; the rest is everyday
          spending.
        </Txt>
      ) : null}

      <View className="mt-2">
        <FitNote room={room} limits={limits} days={st.days_left} month={month} />
      </View>
      <ErrorText error={error} />
      <Button
        label={!fits && worse ? "Save anyway" : item ? "Save" : "Set it aside"}
        onPress={() => void submit()}
        loading={add.isPending || change.isPending}
        disabled={!ready}
        className="mt-4"
      />
      {!item && categoryId === null && description.trim() && amount ? (
        <Txt tone="faint" className="mt-2 text-center text-xs">
          Pick its category first.
        </Txt>
      ) : null}
    </ScrollView>
  );
}
