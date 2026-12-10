// The check-in's plan, as a card: where this month's money goes (budget, spent, each thing set
// aside), ways to spend what's left that fit it, a picture of the week, and the numbers to change.
// Something Finlyt can't know (did a planned thing whose day has gone happen?) is asked here with
// answers to tap; the plan can't be used until it's answered.
import { router } from "expo-router";
import { Check, ChevronDown, ChevronUp, Luggage, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";

import { formatPaise } from "@/lib/money";
import { usePlan } from "@/lib/queries";
import {
  everydayLeft,
  projected,
  sameLimits,
  suggest,
  weekly,
  type Limits,
  type Suggestion,
} from "@/lib/plan-maths";
import { useTheme } from "@/lib/theme";
import type { Category, PlannedItem, ProposedPlan } from "@/lib/types";

import { CategoryBadge } from "./category-icon";
import { Meter } from "./charts";
import { AmountStepper, CountStepper } from "./steppers";
import { Button, Icon, Txt } from "./ui";

/** What I said about a set-aside item: keep it, it didn't happen, or it's done (spent). */
type Decision = "keep" | "drop" | "done";

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function tripDates(a: string, b: string): string {
  return a === b ? shortDate(a) : `${shortDate(a)} – ${shortDate(b)}`;
}

/** The item as it would be saved, or null once dropped. */
function applied(item: PlannedItem, decision: Decision | undefined): PlannedItem | null {
  if (decision === "drop") return null;
  if (decision === "done") {
    const spent = item.spent_paise ?? 0;
    return spent > 0 ? { ...item, amount_paise: spent } : null;
  }
  return item;
}

/** Is this item waiting for me to say whether it happened? */
function needsAnswer(item: PlannedItem, decision: Decision | undefined): boolean {
  return !!item.passed && (item.spent_paise ?? 0) < item.amount_paise && decision === undefined;
}

/** A week of the plan as bars: usual days, and the bigger days (shown at the week's end). */
function WeekBars({ limits, startDay }: { limits: Limits; startDay: number }) {
  const { colors } = useTheme();
  const top = Math.max(limits.daily, limits.bigDays > 0 ? limits.big : 0, 1);
  return (
    <View>
      <View className="h-28 flex-row items-end gap-1.5">
        {DAY_LETTERS.map((_, i) => {
          const big = i >= 7 - limits.bigDays;
          const value = big ? limits.big : limits.daily;
          return (
            <View key={i} className="h-full flex-1 justify-end">
              <Animated.View
                layout={LinearTransition.duration(240)}
                style={{
                  height: `${Math.max((value / top) * 100, 4)}%`,
                  borderRadius: 8,
                  backgroundColor: big ? colors.chart : colors.accentSoft,
                }}
              />
            </View>
          );
        })}
      </View>
      <View className="mt-1.5 flex-row gap-1.5">
        {DAY_LETTERS.map((_, i) => (
          <Txt key={i} tone="faint" className="flex-1 text-center text-xs">
            {DAY_LETTERS[(startDay + i) % 7]}
          </Txt>
        ))}
      </View>
      <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-1">
        <View className="flex-row items-center gap-1.5">
          <View className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors.accentSoft }} />
          <Txt tone="muted" className="text-xs">
            A normal day, up to {formatPaise(limits.daily)}
          </Txt>
        </View>
        {limits.bigDays > 0 ? (
          <View className="flex-row items-center gap-1.5">
            <View className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: colors.chart }} />
            <Txt tone="muted" className="text-xs">
              {limits.bigDays} bigger {limits.bigDays === 1 ? "day" : "days"}, up to {formatPaise(limits.big)}
            </Txt>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** One way to spend what's left, to tap. */
function Option({ option, selected, onPress }: { option: Suggestion; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      className={`flex-row items-center gap-3 rounded-2xl border px-4 py-3 ${selected ? "border-brand bg-brand/10" : "border-line active:bg-surface"}`}
    >
      <View className={`h-5 w-5 items-center justify-center rounded-full border-2 ${selected ? "border-brand bg-brand" : "border-line"}`}>
        {selected ? <Icon icon={Check} size={12} color="#FFFFFF" /> : null}
      </View>
      <View className="flex-1">
        <Txt weight="medium">{option.title}</Txt>
        <Txt tone="muted" className="text-sm">
          {option.note}
        </Txt>
      </View>
    </Pressable>
  );
}

function SumRow({ label, value, strong = false, tone }: { label: string; value: string; strong?: boolean; tone?: "danger" | "warn" }) {
  return (
    <View className="flex-row items-baseline justify-between py-1">
      <Txt tone={strong ? "fg" : "muted"} weight={strong ? "semibold" : "regular"} className={strong ? "text-base" : "text-sm"}>
        {label}
      </Txt>
      <Txt weight={strong ? "bold" : "medium"} tone={tone ?? "fg"} className={strong ? "text-lg" : "text-sm"}>
        {value}
      </Txt>
    </View>
  );
}

export function PlanCard({
  plan,
  categories,
  saving,
  onUse,
}: {
  plan: ProposedPlan;
  categories: Map<number, Category>;
  saving: boolean;
  onUse: (plan: ProposedPlan) => void;
}) {
  // The month's name follows the salary month, when there is one.
  const status = usePlan();
  const month = status.data?.period?.label ?? new Date().toLocaleDateString("en-IN", { month: "long" });
  const days = plan.days_left;
  const [budget, setBudget] = useState(plan.monthly_budget_paise);
  const [editBudget, setEditBudget] = useState(false);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [own, setOwn] = useState(false);

  const items = plan.planned_items.map((item, index) => ({ item, index, kept: applied(item, decisions[index]) }));
  const kept = items.flatMap((i) => (i.kept ? [i.kept] : []));
  const available = everydayLeft(plan, budget, kept);
  const options = suggest(available, days, plan.typical_day_paise, plan.busy_day_paise);

  // The plan from the chat (if it gave limits), else the first way that fits. The parent
  // remounts the card (new key) when Finlyt proposes a new plan, so this seeds once.
  const fromChat: Limits | null =
    plan.daily_limit_paise > 0
      ? {
          daily: plan.daily_limit_paise,
          bigDays: plan.big_days_per_week,
          big: plan.big_day_limit_paise ?? Math.max(plan.daily_limit_paise * 2, plan.daily_limit_paise + 10000),
        }
      : null;
  const [limits, setLimits] = useState<Limits>(() => fromChat ?? options[0] ?? { daily: 0, bigDays: 0, big: 0 });
  // Freeing money (dropping something, a bigger budget) when there were no limits: start from a suggestion.
  const shown: Limits = limits.daily > 0 ? limits : (options[0] ?? limits);

  const chatOption: Suggestion | null = fromChat
    ? {
        ...fromChat,
        key: "chat",
        title: "From our chat",
        note: fromChat.bigDays
          ? `${formatPaise(fromChat.daily)} most days, up to ${formatPaise(fromChat.big)} on ${fromChat.bigDays} ${fromChat.bigDays === 1 ? "day" : "days"}`
          : `${formatPaise(fromChat.daily)} a day`,
      }
    : null;
  const choices = [...(chatOption ? [chatOption] : []), ...options.filter((o) => !chatOption || !sameLimits(o, chatOption))];

  const total = projected(shown, days);
  const spare = available - total;
  const unanswered = items.filter((i) => needsAnswer(i.item, decisions[i.index]));
  // Set aside: still held for planned items and trips (what the budget minus spending doesn't leave).
  const heldBack = plan.spent_month_paise != null ? budget - plan.spent_month_paise - available : null;
  const canUse = shown.daily > 0 && unanswered.length === 0 && available > 0;
  // The server's notes that the card already shows in its own way are left out.
  const issues = plan.issues.filter((i) => !i.includes("is still set aside for it") && !i.startsWith("Nothing is left"));

  function decide(index: number, decision: Decision | undefined) {
    setDecisions((old) => {
      const next = { ...old };
      if (decision === undefined) delete next[index];
      else next[index] = decision;
      return next;
    });
  }

  function changeDaily(daily: number) {
    setLimits((l) => ({ ...l, ...shown, daily, big: shown.big <= daily ? daily + 5000 : shown.big }));
  }

  return (
    <View className="mb-3 ml-9 rounded-3xl border border-line p-4">
      {/* Where the month's money goes */}
      <Txt weight="medium" tone="muted" className="text-xs uppercase" style={{ letterSpacing: 0.6 }}>
        {month} · {days} {days === 1 ? "day" : "days"} left
      </Txt>
      <Txt weight="bold" tone={available > 0 ? "fg" : "danger"} className="mt-1 text-3xl">
        {formatPaise(Math.max(available, 0))}
      </Txt>
      <Txt tone="muted" className="text-sm">
        {available > 0 ? "left for everyday spending: food, autos, chai" : "left for everyday spending"}
      </Txt>

      <View className="mt-3 rounded-2xl bg-surface px-3 py-2">
        <Pressable onPress={() => setEditBudget((v) => !v)} accessibilityRole="button" accessibilityHint="Change the budget">
          <View className="flex-row items-baseline justify-between py-1">
            <Txt tone="muted" className="text-sm">
              Budget for {month}
            </Txt>
            <View className="flex-row items-center gap-1">
              <Txt weight="medium" className="text-sm">
                {formatPaise(budget)}
              </Txt>
              <Icon icon={editBudget ? ChevronUp : ChevronDown} size={14} tone="muted" />
            </View>
          </View>
        </Pressable>
        {editBudget ? <AmountStepper label="Budget" paise={budget} min={10000} step={100000} onChange={setBudget} /> : null}
        {plan.spent_month_paise != null ? <SumRow label="Spent so far" value={`− ${formatPaise(plan.spent_month_paise)}`} /> : null}
        {heldBack != null ? <SumRow label="Set aside" value={`− ${formatPaise(Math.max(heldBack, 0))}`} /> : null}
      </View>

      {/* Set aside: each item, with a question when its day has gone */}
      {items.length > 0 || (plan.trips ?? []).length > 0 ? (
        <View className="mt-3">
          {items.map(({ item, index, kept: k }) => {
            const decision = decisions[index];
            const spent = item.spent_paise ?? 0;
            const asking = needsAnswer(item, decision);
            const gone = k === null;
            return (
              <View key={index} className="py-2">
                <View className="flex-row items-center gap-3" style={{ opacity: gone ? 0.45 : 1 }}>
                  <CategoryBadge name={item.category_id != null ? categories.get(item.category_id)?.name : null} size={32} />
                  <View className="flex-1">
                    <Txt weight="medium" style={gone ? { textDecorationLine: "line-through" } : undefined}>
                      {item.description}
                    </Txt>
                    <Txt tone={asking ? "warn" : "muted"} className="text-xs">
                      {[
                        item.due_on ? (item.passed ? `was for ${shortDate(item.due_on)}` : shortDate(item.due_on)) : null,
                        spent > 0 ? `${formatPaise(spent)} spent` : null,
                        decision === "done" ? "done" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "this month"}
                    </Txt>
                  </View>
                  <Txt weight="semibold">{formatPaise(k?.amount_paise ?? item.amount_paise)}</Txt>
                  {gone || decision !== undefined ? (
                    <Pressable onPress={() => decide(index, undefined)} hitSlop={10} accessibilityRole="button">
                      <Txt tone="accent" className="text-sm">
                        Undo
                      </Txt>
                    </Pressable>
                  ) : !asking ? (
                    <Pressable onPress={() => decide(index, "drop")} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${item.description}`}>
                      <Icon icon={X} size={16} tone="faint" />
                    </Pressable>
                  ) : null}
                </View>
                {asking ? (
                  <View className="ml-11 mt-2 rounded-2xl bg-warn-bg px-3 py-2.5">
                    <Txt tone="warn" className="text-sm leading-5">
                      {spent > 0
                        ? `Its day has gone. ${formatPaise(spent)} is logged for it, and ${formatPaise(item.amount_paise - spent)} is still set aside. Did it cost more?`
                        : `Its day has gone and nothing is logged for it, so ${formatPaise(item.amount_paise)} is still set aside. Did it happen?`}
                    </Txt>
                    <View className="mt-2 flex-row flex-wrap gap-2">
                      {(spent > 0
                        ? [
                            { label: "No, it's done", decision: "done" as const },
                            { label: `Keep ${formatPaise(item.amount_paise - spent)} aside`, decision: "keep" as const },
                          ]
                        : [
                            { label: "Didn't happen", decision: "drop" as const },
                            { label: "Still coming", decision: "keep" as const },
                          ]
                      ).map((a) => (
                        <Pressable
                          key={a.label}
                          onPress={() => decide(index, a.decision)}
                          accessibilityRole="button"
                          className="rounded-full border border-line bg-bg px-3.5 py-2 active:opacity-70"
                        >
                          <Txt className="text-sm">{a.label}</Txt>
                        </Pressable>
                      ))}
                    </View>
                    {spent === 0 ? (
                      <Txt tone="muted" className="mt-2 text-xs leading-4">
                        Bought it but logged it under another category? Log or move it, then it counts here.
                      </Txt>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
          {(plan.trips ?? []).map((trip) => (
            <Pressable
              key={`t${trip.id}`}
              onPress={() => router.push({ pathname: "/trip/[id]", params: { id: String(trip.id) } })}
              accessibilityRole="button"
              className="flex-row items-center gap-3 py-2 active:opacity-70"
            >
              <View className="h-8 w-8 items-center justify-center rounded-full bg-surface">
                <Icon icon={Luggage} size={16} tone="muted" />
              </View>
              <View className="flex-1">
                <Txt weight="medium">{trip.name}</Txt>
                <Txt tone="muted" className="text-xs">
                  {tripDates(trip.starts_on, trip.ends_on)} · its own budget, still to come
                </Txt>
              </View>
              <Txt weight="semibold">{formatPaise(trip.left_paise)}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}

      {available <= 0 ? (
        <View className="mt-3 rounded-2xl bg-warn-bg px-3 py-3">
          <Txt weight="medium" tone="warn" className="text-sm">
            Nothing is left for everyday spending
          </Txt>
          <Txt tone="warn" className="mt-1 text-sm leading-5">
            What&apos;s spent and set aside already uses up {formatPaise(budget)}. Remove something set aside above, or raise the
            budget, and Finlyt will suggest limits that fit.
          </Txt>
        </View>
      ) : (
        <>
          {/* Ways to spend what's left */}
          <Txt weight="semibold" className="mt-5 text-base">
            How do you want to spend it?
          </Txt>
          <Txt tone="muted" className="mb-2 text-sm">
            Each of these fits the {formatPaise(available)}.
          </Txt>
          <View className="gap-2">
            {choices.map((option) => (
              <Option
                key={option.key}
                option={option}
                selected={!own && sameLimits(shown, option)}
                onPress={() => {
                  setOwn(false);
                  setLimits({ daily: option.daily, bigDays: option.bigDays, big: option.big });
                }}
              />
            ))}
          </View>

          {/* The week, as a picture */}
          <View className="mt-5">
            <Txt weight="semibold" className="mb-3 text-base">
              Your week
            </Txt>
            <WeekBars limits={shown} startDay={plan.check_in_weekday ?? 6} />
            <Txt tone="muted" className="mt-2 text-xs leading-4">
              {shown.bigDays > 0
                ? `Any day can be a bigger one: a day you go past ${formatPaise(shown.daily)} uses one up, while the week has one left.`
                : "The same limit every day. What you don't spend is kept aside for surprises."}
            </Txt>
          </View>

          {/* My own numbers */}
          <Pressable onPress={() => setOwn((v) => !v)} hitSlop={8} className="mt-4 flex-row items-center gap-1 self-start" accessibilityRole="button">
            <Txt weight="medium" tone="accent" className="text-sm">
              {own ? "Hide my own numbers" : "Set my own numbers"}
            </Txt>
            <Icon icon={own ? ChevronUp : ChevronDown} size={14} tone="accent" />
          </Pressable>
          {own ? (
            <View className="mt-1">
              <AmountStepper label="A normal day" hint="most days: food, autos, chai" paise={shown.daily} min={1000} step={1000} onChange={changeDaily} />
              <CountStepper
                label="Days that cost more"
                hint="an outing, a movie: how many a week"
                value={shown.bigDays}
                max={6}
                onChange={(bigDays) => setLimits({ ...shown, bigDays, big: shown.big > shown.daily ? shown.big : shown.daily * 2 })}
              />
              {shown.bigDays > 0 ? (
                <AmountStepper
                  label="On those days, up to"
                  paise={shown.big}
                  min={shown.daily + 1000}
                  step={5000}
                  onChange={(big) => setLimits({ ...shown, big })}
                />
              ) : null}
            </View>
          ) : null}

          {/* Does it fit? */}
          <View className="mt-4">
            <Meter ratio={available > 0 ? total / available : 1} />
            <Txt weight="medium" tone={spare < 0 ? "warn" : "fg"} className="mt-2 text-sm leading-5">
              About {formatPaise(weekly(shown))} a week, {formatPaise(total)} to the end of {month}.{" "}
              {spare >= 0 ? `${formatPaise(spare)} to spare.` : `That's ${formatPaise(-spare)} more than is left.`}
            </Txt>
          </View>
        </>
      )}

      {issues.map((issue, i) => (
        <Txt key={i} tone="warn" className="mt-2 text-sm leading-5">
          {issue}
        </Txt>
      ))}

      <Button
        label="Use this plan"
        icon={Check}
        disabled={!canUse}
        onPress={() =>
          onUse({
            ...plan,
            monthly_budget_paise: budget,
            daily_limit_paise: shown.daily,
            big_day_limit_paise: shown.bigDays > 0 ? shown.big : null,
            big_days_per_week: shown.bigDays,
            planned_items: kept,
          })
        }
        loading={saving}
        className="mt-4"
      />
      <Txt tone="faint" className="mt-2 text-center text-xs leading-4">
        {unanswered.length > 0
          ? `Answer the question about ${unanswered[0].item.description} first.`
          : available <= 0
            ? "Make some room first."
            : "Change anything here, or keep chatting to change the plan."}
      </Txt>
    </View>
  );
}
