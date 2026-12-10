// This week and the ones after it, day by day: each day's limit, what was spent on the days so
// far, and which days are bigger days, as a table (day, spent, limit, left) with the week added up. Tap a day to make it a bigger day (the plan's bigger limit,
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

// The week as a table: the day, what was spent, the day's limit, and what was left of it (or how
// far over it went). Days still to come have a dash where there's nothing to say yet.
const COL = "w-[25%] items-end";

function Cell({ text, tone = "fg", weight = "regular", note }: { text: string; tone?: "fg" | "muted" | "danger" | "accent"; weight?: "regular" | "medium" | "semibold"; note?: string }) {
  return (
    <View className={COL}>
      <Txt weight={weight} tone={tone} className="text-sm" numberOfLines={1}>
        {text}
      </Txt>
      {note ? (
        <Txt tone={tone === "danger" ? "danger" : "muted"} className="text-xs" numberOfLines={1}>
          {note}
        </Txt>
      ) : null}
    </View>
  );
}

function TableHead() {
  return (
    <View className="flex-row items-center px-4 pb-1.5 pt-3">
      <View className="flex-1">
        <Txt tone="muted" className="text-xs">
          Day
        </Txt>
      </View>
      {["Spent", "Limit", "Left"].map((label) => (
        <View key={label} className={COL}>
          <Txt tone="muted" className="text-xs">
            {label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** A line under a day's row when there's more to say than the numbers. */
function dayNote(d: PlanWeekDay): { text: string; danger?: boolean } | null {
  if (d.ask) return { text: "Over its limit. Was it a bigger day? Tap to say", danger: true };
  const other = (d.total_spent_paise ?? d.spent_paise ?? 0) - (d.spent_paise ?? 0);
  if (other > 0) return { text: `Plus ${formatPaise(other)} on set-aside things or a trip, outside the day's limit` };
  if (d.trip) return { text: "On a trip" };
  if (d.limit_paise == null && d.when !== "future") return { text: "Before your limits began" };
  if (d.said_no) return { text: "You said it wasn't a bigger day" };
  return null;
}

function DayRow({ d, onPress }: { d: PlanWeekDay; onPress: () => void }) {
  const note = dayNote(d);
  const quiet = d.when === "past";
  const left = d.limit_paise != null && d.spent_paise != null ? d.limit_paise - d.spent_paise : null;
  return (
    <Pressable
      onPress={onPress}
      disabled={!d.editable}
      accessibilityRole={d.editable ? "button" : undefined}
      accessibilityLabel={`${longDay(d.day)}${d.big ? ", a bigger day" : ""}${
        d.spent_paise != null ? `, ${formatPaise(d.spent_paise)} spent` : ""
      }${d.limit_paise != null ? `, limit ${formatPaise(d.limit_paise)}` : ""}`}
      className="min-h-12 justify-center border-t border-line px-4 py-2 active:opacity-60"
    >
      <View className="flex-row items-center">
        <View className="flex-1">
          <Txt weight={d.when === "today" ? "semibold" : "medium"} tone={quiet ? "muted" : "fg"} className="text-sm" numberOfLines={1}>
            {d.when === "today" ? "Today" : `${weekdayShort(d.day)} ${date(d.day).getDate()}`}
          </Txt>
          {d.big ? (
            <Txt weight="medium" tone="accent" className="text-xs">
              Bigger day
            </Txt>
          ) : null}
        </View>
        <Cell text={d.spent_paise != null ? formatPaise(d.spent_paise) : "–"} tone={d.spent_paise ? "fg" : "muted"} weight="medium" />
        <Cell text={d.limit_paise != null ? formatPaise(d.limit_paise) : "–"} tone={d.big ? "accent" : "muted"} weight={d.big ? "semibold" : "regular"} />
        {left == null ? (
          <Cell text="–" tone="muted" />
        ) : left < 0 ? (
          <Cell text={formatPaise(-left)} tone="danger" weight="medium" note="over" />
        ) : (
          <Cell text={formatPaise(left)} />
        )}
      </View>
      {note ? (
        <Txt tone={note.danger ? "danger" : "muted"} className="mt-0.5 text-xs" numberOfLines={2}>
          {note.text}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** The week added up: spent on the days so far, against their limits. */
function TotalRow({ w }: { w: PlanWeek }) {
  const sofar = w.days.filter((d) => d.spent_paise != null && d.limit_paise != null);
  const limit = sofar.reduce((sum, d) => sum + (d.limit_paise ?? 0), 0);
  const spent = sofar.reduce((sum, d) => sum + (d.spent_paise ?? 0), 0);
  const started = w.days.some((d) => d.spent_paise != null);
  const left = limit - spent;
  const other = (w.total_spent_paise ?? w.spent_paise) - w.spent_paise;
  return (
    <View className="border-t border-line px-4 py-2.5">
      <View className="flex-row items-center">
        <View className="flex-1">
          <Txt weight="semibold" className="text-sm">
            {started && sofar.length < 7 ? "So far" : "Week"}
          </Txt>
        </View>
        <Cell text={started ? formatPaise(w.spent_paise) : "–"} weight="semibold" tone={started ? "fg" : "muted"} />
        <Cell text={formatPaise(sofar.length ? limit : w.limit_total_paise)} tone="muted" />
        {!sofar.length ? (
          <Cell text="–" tone="muted" />
        ) : left < 0 ? (
          <Cell text={formatPaise(-left)} tone="danger" weight="semibold" note="over" />
        ) : (
          <Cell text={formatPaise(left)} weight="semibold" />
        )}
      </View>
      {started && sofar.length < 7 && sofar.length > 0 ? (
        <Txt tone="muted" className="mt-0.5 text-xs">
          The limit here is for the days so far. The whole week&apos;s limits add up to {formatPaise(w.limit_total_paise)}.
        </Txt>
      ) : null}
      {other > 0 ? (
        <Txt tone="muted" className="mt-0.5 text-xs">
          Plus {formatPaise(other)} on set-aside things or a trip: {formatPaise(w.total_spent_paise ?? 0)} spent in all.
        </Txt>
      ) : null}
    </View>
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
  if (w.up_to_paise > w.limit_total_paise) {
    parts.push(
      `Up to ${formatPaise(w.up_to_paise)} this week if you use ${w.big_days_not_chosen === 1 ? "the bigger day" : `the ${w.big_days_not_chosen} bigger days`} not chosen yet`,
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
                    <TableHead />
                    {w.days.map((d) => (
                      <DayRow key={d.day} d={d} onPress={() => setOpen({ d, week: w })} />
                    ))}
                    <TotalRow w={w} />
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
