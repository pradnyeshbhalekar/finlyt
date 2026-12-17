// Plan, made simple (the user wanted the whole app easy for someone new, then "can you change the
// plan ui ux as well"): one card for the month (what's left, and a bar of where the month's money
// is: spent, set aside, for your days), today in two tiles, the plan and saving as grids of tiles
// with the number big, and a short list for the rest. Lists that used to sit here open their own pages: what's set aside
// (/plan/set-aside), trips (/trips), goals (/goals) and small habits (/habits). Talk to Finlyt to
// make or change the plan, or change the budget and limits directly (components/plan-edit.tsx).
import { router } from "expo-router";
import {
  Archive,
  BookmarkCheck,
  CalendarClock,
  CalendarRange,
  ChartColumn,
  ChevronRight,
  Gauge,
  Luggage,
  MessagesSquare,
  PiggyBank,
  Repeat,
  Sprout,
  Sun,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { BigDayAsk } from "@/components/big-day-ask";
import { Coin } from "@/components/brand";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { BudgetSheet, LimitsSheet, PlannedItemSheet } from "@/components/plan-edit";
import { TourTarget } from "@/components/tour";
import { WeekAhead, type SetAsideDraft } from "@/components/week-ahead";
import { MonthlyAsk } from "@/components/monthly-ask";
import { OverCard } from "@/components/over-card";
import { formatClock, TimePickerSheet } from "@/components/time-picker";
import { Button, Chip, Icon, Sheet, Txt, type IconType } from "@/components/ui";
import { useDeletePlannedItem, useSetSpareFor, type EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { DEFAULT_CHECK_IN, getCheckIn, saveCheckIn, WEEKDAYS, type CheckIn, type ReminderTime } from "@/lib/notifications";
import { useGoals, useHabits, useMemory, useMeta, usePlan, useSavingPlan, useTrips } from "@/lib/queries";
import { tripNote } from "@/lib/trips";
import type { PlannedItem } from "@/lib/types";
import { useTheme } from "@/lib/theme";

/** The month's money in one bar: spent, still set aside, and what's left for your days. */
function SplitBar({ parts }: { parts: { value: number; className: string }[] }) {
  const shown = parts.filter((p) => p.value > 0);
  return (
    <View className="h-3 flex-row gap-0.5 overflow-hidden rounded-full bg-line">
      {shown.map((p, i) => (
        <View key={i} className={`h-3 ${p.className}`} style={{ flex: p.value }} />
      ))}
    </View>
  );
}

function Legend({ className, text }: { className: string; text: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={`h-2.5 w-2.5 rounded-full ${className}`} />
      <Txt tone="muted" className="text-sm">
        {text}
      </Txt>
    </View>
  );
}

type TileProps = {
  icon: IconType;
  label: string;
  value: string;
  note?: string;
  tone?: "fg" | "accent" | "danger";
  onPress: () => void;
};

/** One number at a glance: what it is, the amount, a line under it. Tap to see or change it. */
function Tile({ icon, label, value, note, tone = "fg", onPress }: TileProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}${note ? `. ${note}` : ""}`}
      className="flex-1 rounded-3xl bg-surface p-4 active:opacity-80"
    >
      <View className="h-9 w-9 items-center justify-center rounded-full bg-accent-soft">
        <Icon icon={icon} size={18} tone="accent" />
      </View>
      <Txt tone="muted" className="mt-3 text-sm" numberOfLines={1}>
        {label}
      </Txt>
      <Txt weight="bold" tone={tone} className="mt-0.5 text-xl" style={{ letterSpacing: -0.4 }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Txt>
      {note ? (
        <Txt tone="muted" className="mt-1 text-xs leading-4" numberOfLines={2}>
          {note}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** Tiles two to a row; an odd one out keeps its half. */
function Tiles({ tiles }: { tiles: TileProps[] }) {
  const rows: TileProps[][] = [];
  for (let i = 0; i < tiles.length; i += 2) rows.push(tiles.slice(i, i + 2));
  return (
    <View className="gap-3">
      {rows.map((row, i) => (
        <View key={i} className="flex-row gap-3">
          {row.map((t) => (
            <Tile key={t.label} {...t} />
          ))}
          {row.length === 1 ? <View className="flex-1" /> : null}
        </View>
      ))}
    </View>
  );
}

const appear = (i: number) => FadeInDown.delay(80 * i).duration(400);

export default function PlanOverview() {
  const { colors } = useTheme();
  const plan = usePlan();
  const meta = useMeta();
  const [checkIn, setCheckIn] = useState<CheckIn>(DEFAULT_CHECK_IN);
  const [picking, setPicking] = useState(false);
  const [round, setRound] = useState(0);
  const [sheet, setSheet] = useState<"limits" | "buffer" | "budget" | null>(null);
  // The budget sheet opened with an amount to offer (the budget without its spare).
  const [budgetStart, setBudgetStart] = useState<number | null>(null);
  // The limits sheet opened with a lower usual day offered (to make up going over).
  const [limitsStart, setLimitsStart] = useState<number | null>(null);
  const setSpareFor = useSetSpareFor();
  // The set-aside item open in its sheet, or "new" to add one.
  const [item, setItem] = useState<PlannedItem | "new" | null>(null);
  // A new set-aside item filled in from the week's forecast.
  const [itemStart, setItemStart] = useState<SetAsideDraft | null>(null);
  const removeItem = useDeletePlannedItem();
  const memory = useMemory();
  const goals = useGoals();
  const goalItems = (goals.data?.items ?? []).filter((g) => !g.archived);
  const saving = useSavingPlan();
  const habits = useHabits();
  const trips = useTrips();

  useEffect(() => {
    void getCheckIn().then(setCheckIn);
  }, []);

  async function changeCheckIn(time: ReminderTime, weekday: number) {
    setPicking(false);
    const next = { ...time, weekday };
    setCheckIn(next);
    await saveCheckIn(next);
    void plan.refetch(); // the day decides when a check-in is due and where weeks start
  }

  const st = plan.data as EditablePlanStatus | undefined;
  // A set-aside item with an active commitment's own name is that commitment (as the check-in has it).
  const same = (a: string) => a.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  const commitmentFor = (i: PlannedItem | "new" | null) =>
    i && i !== "new" ? (memory.data?.commitments.find((c) => c.active && same(c.title) === same(i.description))?.title ?? null) : null;
  const month = st ? new Date(`${st.month}T00:00:00`).toLocaleDateString("en-IN", { month: "long" }) : "";
  // The report, the memory and the check-in day: shown with or without a plan.
  const links = (
    <Group>
      <GroupItem
        first
        icon={ChartColumn}
        title={`${month || new Date().toLocaleDateString("en-IN", { month: "long" })} report`}
        subtitle="Where your money went"
        onPress={() => router.push("/report")}
      />
      <GroupItem
        icon={BookmarkCheck}
        title="What Finlyt remembers"
        subtitle="Income, commitments, notes"
        onPress={() => router.push("/memory")}
      />
      <GroupItem
        icon={CalendarClock}
        title={`Check-in every ${WEEKDAYS[checkIn.weekday]}`}
        subtitle={formatClock(checkIn)}
        onPress={() => {
          setRound((r) => r + 1);
          setPicking(true);
        }}
      />
    </Group>
  );
  // Saving, goals, trips and small habits: one row each, shown with or without a plan.
  const sp = saving.data;
  const nextTrip = (trips.data?.trips ?? []).find((t) => t.state !== "done");
  const tripCount = trips.data?.trips.length ?? 0;
  const goalSaved = goalItems.reduce((sum, g) => sum + g.saved_paise, 0);
  const savingTiles: TileProps[] = [];
  if (sp) {
    savingTiles.push({
      icon: PiggyBank,
      label: "Save each month",
      value: sp.needs_income ? "Set it up" : formatPaise(sp.target_paise ?? 0),
      tone: sp.fits === false ? "danger" : "fg",
      note: sp.needs_income
        ? "Tell Finlyt your income"
        : sp.fits === false
          ? `${formatPaise(sp.short_paise ?? 0)} more than your spending leaves`
          : sp.fits
            ? `Fits, with ${formatPaise((sp.room_paise ?? 0) - (sp.target_paise ?? 0))} to spare`
            : sp.target_is_set
              ? "Your own target"
              : "20% of what's left after commitments",
      onPress: () => router.push("/saving"),
    });
  }
  savingTiles.push({
    icon: Target,
    label: "Goals",
    value: goalItems.length ? formatPaise(goalSaved) : "None yet",
    note: goalItems.length
      ? `saved for ${goalItems.length === 1 ? goalItems[0].name : `${goalItems.length} goals`}`
      : "A trip, a phone, an emergency fund",
    onPress: () => router.push(goalItems.length ? "/goals" : { pathname: "/goals", params: { new: "1" } }),
  });
  if (trips.data) {
    savingTiles.push({
      icon: Luggage,
      label: "Trips",
      value: nextTrip ? nextTrip.name : "None yet",
      note: nextTrip ? tripNote(nextTrip) : "A budget for travel, the stay and meals",
      onPress: () => router.push(tripCount ? "/trips" : "/trip/chat"),
    });
  }
  if (habits.data) {
    savingTiles.push({
      icon: Sprout,
      label: "Small habits",
      value: habits.data.items.length ? formatPaise(habits.data.total_year_paise) : "None yet",
      note: habits.data.items.length ? "a year, all of them together" : "Little things bought most days",
      onPress: () => router.push("/habits"),
    });
  }
  const savingGroup = (
    <>
      <GroupLabel>Saving</GroupLabel>
      <Tiles tiles={savingTiles} />
    </>
  );

  const picker = (
    <TimePickerSheet
      key={round}
      visible={picking}
      initial={checkIn}
      initialWeekday={checkIn.weekday}
      onClose={() => setPicking(false)}
      onDone={(time, weekday) => void changeCheckIn(time, weekday)}
    />
  );
  const editSheets = st ? (
    <>
      <BudgetSheet
        visible={sheet === "budget"}
        onClose={() => {
          setSheet(null);
          setBudgetStart(null);
        }}
        st={st}
        start={budgetStart}
      />
      <LimitsSheet
        visible={sheet === "limits"}
        onClose={() => {
          setSheet(null);
          setLimitsStart(null);
        }}
        st={st}
        startDaily={limitsStart}
      />
      <PlannedItemSheet
        visible={item !== null}
        onClose={() => {
          setItem(null);
          setItemStart(null);
        }}
        st={st}
        item={item === "new" ? null : item}
        start={itemStart}
        categories={meta.data?.categories ?? []}
        commitment={commitmentFor(item)}
        onDelete={(id) => removeItem.mutate(id)}
      />
    </>
  ) : null;
  const footer = (
    <View className="px-5 pb-3 pt-2">
      <Button
        label={st?.plan ? "Change my plan with Finlyt" : "Make a plan with Finlyt"}
        icon={MessagesSquare}
        onPress={() => router.push("/plan/chat")}
      />
    </View>
  );

  if (plan.isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }

  if (!st || (!st.plan && !st.budget_paise)) {
    return (
      <View className="flex-1 bg-bg">
        <ScrollView contentContainerClassName="px-8 pb-8 pt-10">
          <TourTarget id="plan-main">
          <Animated.View entering={appear(0)}>
            <Coin size={64} variant="bare" />
          </Animated.View>
          <Animated.View entering={appear(1)}>
            <Txt weight="bold" className="mt-6 text-3xl" style={{ letterSpacing: -0.5 }}>
              No plan yet
            </Txt>
          </Animated.View>
          <Animated.View entering={appear(2)}>
            <Txt tone="muted" className="mt-3 text-base leading-6">
              {plan.error
                ? plan.error.message
                : "Tell Finlyt how much you want to spend this month. It works out a daily limit for you, so you always know how much you can still spend today."}
            </Txt>
          </Animated.View>
          {st && !plan.error ? (
            <Animated.View entering={appear(2)}>
              <Button label="Set the budget myself" variant="secondary" onPress={() => setSheet("budget")} className="mt-5 self-start" />
            </Animated.View>
          ) : null}
          </TourTarget>
          <Animated.View entering={appear(3)}>{savingGroup}</Animated.View>
          <Animated.View entering={appear(4)}>
            <GroupLabel>More</GroupLabel>
            {links}
          </Animated.View>
        </ScrollView>
        {footer}
        {picker}
        {editSheets}
      </View>
    );
  }

  const budget = st.budget_paise ?? 0;
  const limit = st.today_limit_paise ?? st.plan?.daily_limit_paise ?? 0;
  const bigDays = st.plan?.big_days_per_week ?? 0;
  const left = st.today_left_paise ?? 0;
  const buffer = st.buffer_paise;
  const monthLeft = budget - st.spent_month_paise;
  const setAsideTotal = st.planned_items.reduce((sum, p) => sum + p.amount_paise, 0);
  // The month's money: spent, still set aside (bills, monthly things), and what's left for your days.
  const held = Math.max(0, st.planned_left_paise);
  const forDays = Math.max(0, budget - st.spent_month_paise - held);
  const fit = st.fit;
  // Budget the limits and set-aside items leave unused by the month's end: asked about from ₹500 up.
  const spare = fit && fit.spare_paise >= 50000 ? fit.spare_paise : null;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="px-5 pb-8 pt-2">
        <TourTarget id="plan-main">
          <Animated.View entering={appear(0)}>
            {/* The month at a glance: what's left, and where the month's money is. */}
            <Pressable
              onPress={() => router.push("/report")}
              accessibilityRole="button"
              accessibilityHint="Opens the month report"
              className="rounded-3xl bg-surface p-5 active:opacity-80"
            >
              <View className="flex-row items-center justify-between">
                <Txt tone="muted" className="text-sm">
                  {month} · {st.days_left} {st.days_left === 1 ? "day" : "days"} left
                </Txt>
                <Icon icon={ChevronRight} size={16} tone="faint" />
              </View>
              {budget ? (
                <>
                  <Txt weight="bold" tone={monthLeft < 0 ? "danger" : "fg"} className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
                    {formatPaise(Math.abs(monthLeft))}
                  </Txt>
                  <Txt tone={monthLeft < 0 ? "danger" : "muted"} className="text-sm">
                    {monthLeft >= 0 ? `left of ${formatPaise(budget)} this month` : `over this month's ${formatPaise(budget)}`}
                  </Txt>
                  <View className="mt-4">
                    {monthLeft < 0 ? (
                      <SplitBar parts={[{ value: 1, className: "bg-danger" }]} />
                    ) : (
                      <SplitBar
                        parts={[
                          { value: st.spent_month_paise, className: "bg-brand" },
                          { value: held, className: "bg-tint" },
                          { value: forDays, className: "bg-line" },
                        ]}
                      />
                    )}
                  </View>
                  <View className="mt-3 flex-row flex-wrap gap-x-4 gap-y-1">
                    <Legend className="bg-brand" text={`Spent ${formatPaise(st.spent_month_paise)}`} />
                    {held > 0 && monthLeft >= 0 ? <Legend className="bg-tint" text={`Set aside ${formatPaise(held)}`} /> : null}
                    {monthLeft >= 0 ? <Legend className="border border-faint bg-line" text={`For your days ${formatPaise(forDays)}`} /> : null}
                  </View>
                </>
              ) : (
                <>
                  <Txt weight="bold" className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
                    {formatPaise(st.spent_month_paise)}
                  </Txt>
                  <Txt tone="muted" className="text-sm">
                    spent this month
                  </Txt>
                </>
              )}
            </Pressable>

            {/* Today, and what days under the limit have kept so far. */}
            {st.plan ? (
              <View className="mt-3">
                <Tiles
                  tiles={[
                    {
                      icon: Sun,
                      label: st.today_is_big_day ? "Today, a bigger day" : "Today",
                      value: left >= 0 ? `${formatPaise(left)} left` : `${formatPaise(-left)} over`,
                      tone: left < 0 ? "danger" : "fg",
                      note:
                        `of ${formatPaise(limit)}` +
                        (bigDays > 0 && st.plan.big_day_limit_paise && st.big_days_left != null
                          ? st.big_days_left === 0
                            ? ". No bigger days left this week"
                            : `. ${st.big_days_left} bigger ${st.big_days_left === 1 ? "day" : "days"} left this week`
                          : ""),
                      onPress: () => setSheet("limits"),
                    },
                    {
                      icon: buffer < 0 ? TrendingDown : TrendingUp,
                      label: buffer < 0 ? "Over your limits" : "Under your limits",
                      value: formatPaise(Math.abs(buffer)),
                      tone: buffer < 0 ? "danger" : buffer > 0 ? "accent" : "fg",
                      note: buffer < 0 ? "Going over takes from it" : "Days under the limit add up here",
                      onPress: () => setSheet("buffer"),
                    },
                  ]}
                />
              </View>
            ) : null}
            {st.plan ? (
              <>
                <BigDayAsk />
                <OverCard
                  st={st}
                  onLimits={(daily) => {
                    setLimitsStart(daily);
                    setSheet("limits");
                  }}
                  onBudget={(amount) => {
                    setBudgetStart(amount);
                    setSheet("budget");
                  }}
                />
              </>
            ) : null}
          </Animated.View>
        </TourTarget>

        <Animated.View entering={appear(1)}>
          <GroupLabel>Your plan</GroupLabel>
          <Tiles
            tiles={[
              {
                icon: Wallet,
                label: "Money to spend",
                value: budget ? formatPaise(budget) : "Not set",
                note: budget
                  ? st.income_paise
                    ? `From your ${formatPaise(st.income_paise)} pay` +
                      (st.outside_budget_paise ? `, ${formatPaise(st.outside_budget_paise)} kept for saving` : "")
                    : `For ${month}`
                  : "Tap to set it",
                onPress: () => setSheet("budget"),
              },
              {
                icon: Gauge,
                label: "Daily limit",
                value: st.plan ? formatPaise(st.plan.daily_limit_paise) : "Not set",
                note: st.plan
                  ? bigDays > 0 && st.plan.big_day_limit_paise
                    ? `Up to ${formatPaise(st.plan.big_day_limit_paise)} on ${bigDays} ${bigDays === 1 ? "day" : "days"} a week`
                    : "Every day"
                  : "Tap to set it",
                onPress: () => setSheet("limits"),
              },
              {
                icon: Archive,
                label: "Set aside",
                value: setAsideTotal ? formatPaise(setAsideTotal) : "Nothing yet",
                note: st.planned_items.length
                  ? st.planned_items[0].description + (st.planned_items.length > 1 ? ` and ${st.planned_items.length - 1} more` : "")
                  : "Rent, a bill, a gift",
                onPress: () => router.push("/plan/set-aside"),
              },
              {
                icon: Repeat,
                label: "Monthly things",
                value: st.monthly_total_paise ? formatPaise(st.monthly_total_paise) : "None yet",
                note: st.monthly_total_paise
                  ? st.monthly_left_paise
                    ? `${formatPaise(st.monthly_left_paise)} still to pay`
                    : "All paid this month"
                  : "Recharge, subscriptions",
                onPress: () => router.push("/monthly"),
              },
            ]}
          />
          {st.plan ? (
            <View className="mt-3">
              <Group>
                <GroupItem
                  first
                  icon={CalendarRange}
                  title="Day by day"
                  subtitle="This week, the next ones, and your bigger days"
                  onPress={() => router.push("/plan/weeks")}
                />
              </Group>
            </View>
          ) : null}
          <MonthlyAsk />
          {spare != null && st.spare_for == null ? (
            <View className="mt-3 rounded-3xl border border-line px-4 py-3">
              <Txt weight="semibold" className="text-sm">
                {formatPaise(spare)} left over
              </Txt>
              <Txt tone="muted" className="mt-0.5 text-xs">
                Your daily limit won&apos;t use all of it by the end of {month}.
              </Txt>
              <View className="mt-3 flex-row flex-wrap">
                <Chip label="Raise my daily limit" selected={false} onPress={() => setSheet("limits")} />
                <Chip
                  label="Save it"
                  selected={false}
                  onPress={() => {
                    // Only offered: the budget sheet opens with the smaller budget, nothing is saved yet.
                    setBudgetStart(Math.max(Math.floor((budget - spare) / 10000) * 10000, 10000));
                    setSheet("budget");
                  }}
                />
                <Chip label="Leave it" selected={false} onPress={() => setSpareFor.mutate("cushion")} />
              </View>
              {setSpareFor.error ? (
                <Txt tone="danger" className="text-xs">
                  {setSpareFor.error.message}
                </Txt>
              ) : null}
            </View>
          ) : null}
          {fit && fit.spare_paise < 0 ? (
            <Pressable onPress={() => setSheet("limits")} accessibilityRole="button" className="mt-2 px-1 active:opacity-70">
              <Txt tone="warn" className="text-sm leading-5">
                {fit.room_paise <= 0
                  ? `You've used up the ${month} money to spend. Tap to change your daily limit.`
                  : `Your daily limit needs ${formatPaise(-fit.spare_paise)} more than you have left to spend. Tap to lower it.`}
              </Txt>
            </Pressable>
          ) : null}
        </Animated.View>

        {st.plan ? (
          <Animated.View entering={appear(2)}>
            <WeekAhead
              onSetAside={(draft) => {
                setItemStart(draft);
                setItem("new");
              }}
              onLimits={() => setSheet("limits")}
              onDays={() => router.push("/plan/weeks")}
            />
          </Animated.View>
        ) : null}

        <Animated.View entering={appear(3)}>{savingGroup}</Animated.View>

        <Animated.View entering={appear(4)}>
          <GroupLabel>More</GroupLabel>
          {links}
        </Animated.View>
      </ScrollView>
      {footer}
      {picker}

      <Sheet visible={sheet === "buffer"} onClose={() => setSheet(null)}>
        <Txt weight="semibold" className="text-lg">
          {buffer >= 0 ? `${formatPaise(buffer)} under your limits` : `${formatPaise(-buffer)} over your limits`}
        </Txt>
        <Txt tone="muted" className="mt-2 text-base leading-6">
          Each day you spend less than the limit, the difference adds up here. Going over takes it back out. Use it
          for surprises: it doesn&apos;t raise later days&apos; limits.
        </Txt>
        <Button label="Got it" variant="secondary" onPress={() => setSheet(null)} className="mt-5" />
      </Sheet>

      {editSheets}
    </View>
  );
}
