// This week and the ones after it, day by day: each day's limit, what was spent on the days so
// far, and which days are bigger days. Tap a day to make it a bigger day (the plan's bigger limit,
// or a limit of its own) or a usual day again. Finlyt never picks them: a day that goes past its
// limit is asked about, and stays over until you say otherwise. The limits themselves (the usual
// day, the bigger day, how many a week) change from the row at the top.
import { Gauge } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Group, GroupItem } from "@/components/group";
import { LimitsSheet } from "@/components/plan-edit";
import { RupeeBox } from "@/components/savings-ask";
import { Button, Sheet, Txt } from "@/components/ui";
import { shortDay } from "@/lib/dates";
import { usePlanWeeks, useSetPlanDay, type EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { useTheme } from "@/lib/theme";
import type { PlanWeek, PlanWeekDay, PlanWeeks } from "@/lib/types";

const date = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const weekdayShort = (day: string) => date(day).toLocaleDateString("en-IN", { weekday: "short" });
const longDay = (day: string) => date(day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What happened on a day so far, or what's open about it. */
function dayNote(d: PlanWeekDay): { text: string; danger?: boolean } | null {
  if (d.limit_paise == null) return d.when === "future" ? null : { text: "Before your limits began" };
  if (d.spent_paise == null) return d.trip ? { text: "On a trip" } : null;
  const over = d.spent_paise - d.limit_paise;
  if (over > 0) {
    return { text: `${formatPaise(d.spent_paise)} spent, ${formatPaise(over)} over${d.ask ? ". Was it a bigger day?" : ""}`, danger: true };
  }
  if (d.trip && d.spent_paise === 0) return { text: "On a trip" };
  return { text: d.spent_paise ? `${formatPaise(d.spent_paise)} spent` : d.when === "today" ? "Nothing spent yet" : "Nothing spent" };
}

function DayRow({ d, first, onPress }: { d: PlanWeekDay; first: boolean; onPress: () => void }) {
  const note = dayNote(d);
  return (
    <Pressable
      onPress={onPress}
      disabled={!d.editable}
      accessibilityRole={d.editable ? "button" : undefined}
      accessibilityLabel={`${longDay(d.day)}${d.big ? ", a bigger day" : ""}`}
      className={`min-h-14 flex-row items-center gap-3 px-4 py-2.5 active:opacity-60 ${first ? "" : "border-t border-line"}`}
    >
      <View className="w-11">
        <Txt weight={d.when === "today" ? "semibold" : "medium"} tone={d.when === "past" ? "muted" : "fg"} className="text-sm">
          {weekdayShort(d.day)}
        </Txt>
        <Txt tone="muted" className="text-xs">
          {date(d.day).getDate()}
        </Txt>
      </View>
      <View className="flex-1">
        <View className="flex-row items-center gap-2">
          {d.when === "today" ? (
            <Txt weight="semibold" className="text-sm">
              Today
            </Txt>
          ) : null}
          {d.big ? (
            <View className="rounded-full bg-brand px-2 py-0.5">
              <Txt weight="medium" tone="onBrand" className="text-xs">
                Bigger day
              </Txt>
            </View>
          ) : d.limit_paise != null ? (
            <Txt tone="muted" className="text-sm">
              Usual day
            </Txt>
          ) : null}
        </View>
        {note ? (
          <Txt tone={note.danger ? "danger" : "muted"} className="mt-0.5 text-xs" numberOfLines={2}>
            {note.text}
          </Txt>
        ) : null}
      </View>
      {d.limit_paise != null ? (
        <Txt weight={d.big ? "semibold" : "regular"} tone={d.when === "past" ? "muted" : "fg"} className="text-base">
          {formatPaise(d.limit_paise)}
        </Txt>
      ) : null}
    </Pressable>
  );
}

function weekTitle(index: number, w: PlanWeek): string {
  const range = `${shortDay(w.start)} to ${shortDay(w.end)}`;
  return index === 0 ? `This week · ${range}` : index === 1 ? `Next week · ${range}` : range;
}

/** "1 bigger day chosen of your plan's 2" and what the week comes to. */
function weekLine(index: number, w: PlanWeek, perWeek: number): { text: string; warn: boolean } {
  const more = perWeek > 0 && w.big_days > perWeek;
  const parts: string[] = [];
  if (perWeek > 0 || w.big_days > 0) {
    parts.push(
      w.big_days === 0
        ? `No bigger day chosen yet (your plan has ${perWeek} a week)`
        : more
          ? `${plural(w.big_days, "bigger day")}: ${w.big_days - perWeek} more than your plan's ${perWeek}`
          : perWeek > 0
            ? `${plural(w.big_days, "bigger day")} of your plan's ${perWeek}`
            : plural(w.big_days, "bigger day"),
    );
  }
  if (index === 0 && w.spent_paise > 0) parts.push(`${formatPaise(w.spent_paise)} spent so far`);
  if (w.limit_total_paise > 0) {
    parts.push(
      w.up_to_paise > w.limit_total_paise
        ? `Limits add up to ${formatPaise(w.limit_total_paise)}, or ${formatPaise(w.up_to_paise)} if you use ${w.big_days_not_chosen === 1 ? "the bigger day" : `the ${w.big_days_not_chosen} bigger days`} not chosen yet`
        : `Limits add up to ${formatPaise(w.limit_total_paise)}`,
    );
  }
  return { text: parts.join(". ") + (parts.length ? "." : ""), warn: more };
}

type Choice = "usual" | "big" | "own";

function DayForm({ d, week, data, onClose }: { d: PlanWeekDay; week: PlanWeek; data: PlanWeeks; onClose: () => void }) {
  const setDay = useSetPlanDay();
  const plan = data.plan;
  const usual = plan?.daily_limit_paise ?? 0;
  const bigLimit = plan?.big_day_limit_paise ?? null;
  const perWeek = plan?.big_days_per_week ?? 0;
  const [choice, setChoice] = useState<Choice>(d.big ? (d.own_limit || bigLimit == null ? "own" : "big") : "usual");
  const [amount, setAmount] = useState(d.big && d.own_limit && d.limit_paise ? String(Math.round(d.limit_paise / 100)) : "");
  const [error, setError] = useState<string | null>(null);
  const ownPaise = Number(amount) * 100;
  const spent = d.spent_paise ?? 0;
  const others = week.big_days - (d.big ? 1 : 0);
  const limit = choice === "usual" ? usual : choice === "big" ? (bigLimit ?? usual) : ownPaise;
  const ready = choice !== "own" || ownPaise > usual;

  function option(key: Choice, title: string, note: string) {
    const on = choice === key;
    return (
      <Pressable
        onPress={() => setChoice(key)}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        className={`mt-2 min-h-14 flex-row items-center gap-3 rounded-2xl px-4 py-3 ${on ? "border border-brand bg-surface" : "border border-line"}`}
      >
        <View className={`h-5 w-5 items-center justify-center rounded-full border ${on ? "border-brand" : "border-line"}`}>
          {on ? <View className="h-2.5 w-2.5 rounded-full bg-brand" /> : null}
        </View>
        <View className="flex-1">
          <Txt weight="medium" className="text-base">
            {title}
          </Txt>
          <Txt tone="muted" className="text-sm">
            {note}
          </Txt>
        </View>
      </Pressable>
    );
  }

  // What the choice means, said before saving.
  const lines: string[] = [];
  if (choice !== "usual" && perWeek > 0 && others + 1 > perWeek) {
    lines.push(`That makes ${others + 1} bigger days this week; your plan has ${perWeek}. Nothing else is changed to make room.`);
  }
  if (d.spent_paise != null && ready && limit > 0) {
    lines.push(
      spent > limit
        ? `${formatPaise(spent)} was spent, so the day stays ${formatPaise(spent - limit)} over.`
        : `${formatPaise(spent)} spent of ${formatPaise(limit)}.`,
    );
  }
  if (choice === "usual" && d.when === "future" && d.big) lines.push("If the day goes past its limit when it comes, Finlyt asks you then.");

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="text-lg">
        {d.when === "today" ? `Today, ${longDay(d.day)}` : longDay(d.day)}
      </Txt>
      <Txt tone="muted" className="mt-1 text-sm leading-5">
        {d.when === "future" ? "Choose what kind of day it will be." : "Say what kind of day it was. You can change it again later."}
      </Txt>
      <View accessibilityRole="radiogroup" className="mt-2">
        {option("usual", "A usual day", `Up to ${formatPaise(usual)}`)}
        {bigLimit != null ? option("big", "A bigger day", `Up to ${formatPaise(bigLimit)}, your plan's bigger-day limit`) : null}
        {option("own", bigLimit != null ? "A bigger day with its own limit" : "A bigger day", "You say how much, for this day only")}
      </View>
      {choice === "own" ? (
        <>
          <RupeeBox value={amount} onChange={setAmount} label="This day's limit in rupees" autoFocus={!amount} />
          {amount && ownPaise <= usual ? (
            <Txt tone="muted" className="mt-2 text-sm">
              It has to be more than the usual {formatPaise(usual)}.
            </Txt>
          ) : null}
        </>
      ) : null}
      {lines.map((line) => (
        <Txt key={line} tone="muted" className="mt-3 text-sm leading-5">
          {line}
        </Txt>
      ))}
      {error ? (
        <Txt tone="danger" className="mt-3 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button
        label="Save"
        className="mt-4"
        loading={setDay.isPending}
        disabled={!ready}
        onPress={() => {
          setError(null);
          setDay.mutate(
            { day: d.day, big: choice !== "usual", limit_paise: choice === "own" ? ownPaise : null },
            { onSuccess: onClose, onError: (e) => setError((e as Error).message) },
          );
        }}
      />
    </ScrollView>
  );
}

export default function PlanWeeksScreen() {
  const { colors } = useTheme();
  const weeks = usePlanWeeks();
  const [open, setOpen] = useState<{ d: PlanWeekDay; week: PlanWeek } | null>(null);
  const [limits, setLimits] = useState(false);
  const [shown, setShown] = useState(4);

  if (weeks.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  if (weeks.error || !weeks.data) {
    return (
      <View className="flex-1 bg-bg px-5 pt-6">
        <Txt tone="muted">The weeks view needs the latest Finlyt server. {weeks.error?.message ?? ""}</Txt>
      </View>
    );
  }

  const data = weeks.data;
  const plan = data.plan;
  const perWeek = plan?.big_days_per_week ?? 0;
  const fit = data.fit;
  const month = data.period.label;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        contentContainerClassName="px-5 pb-12 pt-4"
        refreshControl={<RefreshControl refreshing={weeks.isRefetching} onRefresh={() => void weeks.refetch()} />}
      >
        <Group>
          <GroupItem
            first
            icon={Gauge}
            title="Your limits"
            subtitle={
              plan
                ? perWeek > 0 && plan.big_day_limit_paise
                  ? `${formatPaise(plan.daily_limit_paise)} a usual day, ${formatPaise(plan.big_day_limit_paise)} on ${plural(perWeek, "bigger day")} a week`
                  : `${formatPaise(plan.daily_limit_paise)} a day, no bigger days in the plan`
                : "Not set yet. Set them to plan your weeks"
            }
            onPress={() => setLimits(true)}
          />
        </Group>
        {plan ? (
          <Txt tone="muted" className="mt-3 text-sm leading-5">
            Tap a day to make it a bigger day or a usual day. Finlyt never picks them for you: if a day goes past its
            limit it asks, and the day stays over until you say it was a bigger day.
          </Txt>
        ) : null}
        {plan && fit ? (
          <View className={`mt-3 rounded-2xl px-3 py-2.5 ${fit.spare_paise < 0 ? "bg-warn-bg" : "bg-surface"}`}>
            <Txt tone={fit.spare_paise < 0 ? "warn" : "fg"} className="text-sm leading-5">
              With the days as they are, your limits come to {formatPaise(fit.projected_paise)} by the end of {month}, out of{" "}
              {formatPaise(Math.max(fit.room_paise, 0))} left for everyday spending.{" "}
              {fit.spare_paise >= 0
                ? `${formatPaise(fit.spare_paise)} to spare.`
                : `That's ${formatPaise(-fit.spare_paise)} more than is left.`}
            </Txt>
          </View>
        ) : null}

        {plan
          ? data.weeks.slice(0, shown).map((w, index) => {
              const line = weekLine(index, w, perWeek);
              const nextMonth = w.days.find((d) => d.next_month);
              return (
                <View key={w.start} className="mt-7">
                  <Txt weight="semibold" className="ml-1 text-base">
                    {weekTitle(index, w)}
                  </Txt>
                  {line.text ? (
                    <Txt tone={line.warn ? "warn" : "muted"} className="mb-2 ml-1 mt-0.5 text-xs leading-4">
                      {line.text}
                    </Txt>
                  ) : (
                    <View className="h-2" />
                  )}
                  <Group>
                    {w.days.map((d, i) => (
                      <DayRow key={d.day} d={d} first={i === 0} onPress={() => setOpen({ d, week: w })} />
                    ))}
                  </Group>
                  {nextMonth ? (
                    <Txt tone="muted" className="ml-1 mt-2 text-xs leading-4">
                      From {shortDay(nextMonth.day)} it&apos;s after {month}: those days come out of the next month&apos;s budget.
                    </Txt>
                  ) : null}
                </View>
              );
            })
          : null}
        {plan && shown < data.weeks.length ? (
          <Button label="Show more weeks" variant="secondary" className="mt-6" onPress={() => setShown(data.weeks.length)} />
        ) : null}
      </ScrollView>

      <Sheet visible={open !== null} onClose={() => setOpen(null)}>
        {open ? <DayForm d={open.d} week={open.week} data={data} onClose={() => setOpen(null)} /> : null}
      </Sheet>
      <LimitsSheet visible={limits} onClose={() => setLimits(false)} st={data.status as EditablePlanStatus} />
    </View>
  );
}
