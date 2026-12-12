// Plan: this month's budget, today's limit and what's left, how far under the limits you are,
// the bigger spends set aside, and the Sunday check-in. Talk to Finlyt to make or change it, or
// change the budget, the limits and what's set aside here directly (components/plan-edit.tsx).
import { router } from "expo-router";
import { BookmarkCheck, CalendarClock, CalendarRange, ChartColumn, Check, ChevronRight, Gauge, Luggage, MessagesSquare, PiggyBank, Plus, Repeat, Target, Wallet } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { BigDayAsk } from "@/components/big-day-ask";
import { Coin } from "@/components/brand";
import { habitIcon } from "@/components/habit-sheet";
import { CategoryBadge } from "@/components/category-icon";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { BudgetSheet, LimitsSheet, PlannedItemSheet, shortDate } from "@/components/plan-edit";
import { TourTarget } from "@/components/tour";
import { WeekAhead, type SetAsideDraft } from "@/components/week-ahead";
import { MonthlyAsk } from "@/components/monthly-ask";
import { OverCard } from "@/components/over-card";
import { formatClock, TimePickerSheet } from "@/components/time-picker";
import { Button, Chip, Icon, Sheet, Txt } from "@/components/ui";
import { useDeletePlannedItem, useSetSpareFor, type EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { DEFAULT_CHECK_IN, getCheckIn, saveCheckIn, WEEKDAYS, type CheckIn, type ReminderTime } from "@/lib/notifications";
import { goalNote } from "@/lib/goals";
import { countNote, ruleNote, weekNote } from "@/lib/habits";
import { useGoals, useHabits, useMemory, useMeta, usePlan, useSavingPlan, useTrips } from "@/lib/queries";
import { tripNote } from "@/lib/trips";
import type { PlannedItem } from "@/lib/types";
import { useTheme } from "@/lib/theme";

function Bar({ ratio, danger = false }: { ratio: number; danger?: boolean }) {
  const pct = Math.max(0, Math.min(ratio, 1)) * 100;
  return (
    <View className="h-2 overflow-hidden rounded-full bg-line">
      <View className={`h-2 rounded-full ${danger ? "bg-danger" : "bg-brand"}`} style={{ width: `${pct}%` }} />
    </View>
  );
}

const appear = (i: number) => FadeInDown.delay(80 * i).duration(400);

/** A small figure in a quiet tile. */
function Stat({
  label,
  value,
  note,
  danger = false,
  accent = false,
  onPress,
}: {
  label: string;
  value: string;
  note?: string;
  danger?: boolean;
  accent?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      className="flex-1 rounded-3xl bg-surface px-4 py-3.5 active:opacity-80"
    >
      <View className="flex-row items-center justify-between">
        <Txt tone="muted" className="flex-1 text-xs" numberOfLines={1}>
          {label}
        </Txt>
        {onPress ? <Icon icon={ChevronRight} size={14} tone="faint" /> : null}
      </View>
      <Txt weight="semibold" tone={danger ? "danger" : accent ? "accent" : "fg"} className="mt-1 text-lg">
        {value}
      </Txt>
      {note ? (
        <Txt tone={danger ? "danger" : "muted"} className="text-xs" numberOfLines={1}>
          {note}
        </Txt>
      ) : null}
    </Pressable>
  );
}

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
  const categories = new Map((meta.data?.categories ?? []).map((c) => [c.id, c]));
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
  // How much to save, and the small habits that add up: shown with or without a plan.
  const sp = saving.data;
  const savingCard = sp ? (
    <Pressable
      onPress={() => router.push("/saving")}
      accessibilityRole="button"
      accessibilityHint="Opens your saving plan"
      className="flex-row items-center gap-3 rounded-3xl border border-line px-4 py-3.5 active:opacity-70"
    >
      <Icon icon={PiggyBank} size={22} tone="accent" />
      <View className="flex-1">
        <Txt weight="semibold">
          {sp.needs_income ? "How much should you save?" : `Save ${formatPaise(sp.target_paise ?? 0)} a month`}
        </Txt>
        <Txt tone={sp.fits === false ? "warn" : "muted"} className="text-sm" numberOfLines={2}>
          {sp.needs_income
            ? "Tell Finlyt your income and it suggests an amount"
            : sp.fits === false
              ? `${formatPaise(sp.short_paise ?? 0)} more than your spending leaves`
              : sp.fits
                ? `Fits, with ${formatPaise((sp.room_paise ?? 0) - (sp.target_paise ?? 0))} to spare`
                : sp.target_is_set
                  ? "Your own target"
                  : "20% of what's left after commitments"}
        </Txt>
      </View>
      <Icon icon={ChevronRight} size={16} tone="faint" />
    </Pressable>
  ) : null;
  // Trips: the ones coming up or on now, and the last one done. Hidden against an older server.
  const tripItems = (trips.data?.trips ?? []).filter((t, i, all) => t.state !== "done" || all.findIndex((x) => x.state === "done") === i).slice(0, 4);
  const tripGroup = trips.data ? (
    <>
      <GroupLabel>Trips</GroupLabel>
      <Group>
        {tripItems.map((t, i) => (
          <GroupItem
            key={t.id}
            first={i === 0}
            icon={Luggage}
            title={t.name}
            subtitle={t.question_count > 0 ? `${tripNote(t)} · ${t.question_count} to confirm` : tripNote(t)}
            onPress={() => router.push({ pathname: "/trip/[id]", params: { id: String(t.id) } })}
          />
        ))}
        <GroupItem
          first={tripItems.length === 0}
          icon={Plus}
          title={tripItems.length ? "Plan another trip" : "Plan a trip's budget"}
          subtitle={tripItems.length ? undefined : "A limit for travel, the stay and each meal. Finlyt asks, it doesn't guess"}
          onPress={() => router.push("/trip/chat")}
        />
      </Group>
    </>
  ) : null;
  const habitItems = habits.data?.items.filter((h) => h.rule?.status !== "keep").slice(0, 3) ?? [];
  const habitGroup = habits.data ? (
    <>
      <GroupLabel>Small habits</GroupLabel>
      <Group>
        {habitItems.map((h, i) => (
          <GroupItem
            key={h.key}
            first={i === 0}
            icon={habitIcon(h)}
            title={h.label}
            subtitle={`${countNote(h)} · ${weekNote(h) ?? ruleNote(h.rule, h)}`}
            trailing={
              <Txt weight="semibold" tone={h.over ? "warn" : "fg"}>
                {formatPaise(h.year_paise)}/yr
              </Txt>
            }
            onPress={() => router.push("/habits")}
          />
        ))}
        <GroupItem
          first={habitItems.length === 0}
          icon={Repeat}
          title={habitItems.length ? "See all" : "No small habits spotted"}
          subtitle={
            habitItems.length
              ? `About ${formatPaise(habits.data.total_year_paise)} a year together`
              : "Little things bought most days, like ice cream or a cold drink"
          }
          onPress={() => router.push("/habits")}
        />
      </Group>
    </>
  ) : null;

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
        label={st?.plan ? "Talk to Finlyt" : "Make a plan with Finlyt"}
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
                : `Tell Finlyt your budget for the month and what's coming up. You'll get limits that fit how you spend, and a short check-in every ${WEEKDAYS[checkIn.weekday]}.`}
            </Txt>
          </Animated.View>
          {st && !plan.error ? (
            <Animated.View entering={appear(2)}>
              <Button label="Set the budget myself" variant="secondary" onPress={() => setSheet("budget")} className="mt-5 self-start" />
            </Animated.View>
          ) : null}
          </TourTarget>
          {savingCard ? (
            <Animated.View entering={appear(3)} className="mt-8">
              {savingCard}
            </Animated.View>
          ) : null}
          <Animated.View entering={appear(3)}>{tripGroup}</Animated.View>
          <Animated.View entering={appear(3)}>{habitGroup}</Animated.View>
          <Animated.View entering={appear(4)} className="mt-8">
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
  const fit = st.fit;
  // Budget the limits and set-aside items leave unused by the month's end: asked about from ₹500 up.
  const spare = fit && fit.spare_paise >= 50000 ? fit.spare_paise : null;

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="px-5 pb-8 pt-2">
        <TourTarget id="plan-main">
        {st.plan ? (
          <Animated.View entering={appear(0)}>
            <Pressable
              onPress={() => setSheet("limits")}
              accessibilityRole="button"
              accessibilityHint="Shows and changes your limits"
              className="rounded-3xl bg-surface p-5 active:opacity-80"
            >
              <View className="flex-row items-center justify-between">
                <Txt tone="muted" className="text-sm">
                  Today{st.today_is_big_day ? " · a bigger day" : ""}
                </Txt>
                <Icon icon={ChevronRight} size={16} tone="faint" />
              </View>
              <Txt weight="bold" tone={left < 0 ? "danger" : "fg"} className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
                {formatPaise(Math.abs(left))}
              </Txt>
              <Txt tone="muted" className="text-sm">
                {left >= 0 ? `left of today's ${formatPaise(limit)}` : `over today's ${formatPaise(limit)}`}
              </Txt>
              <View className="mt-4">
                <Bar ratio={st.today_spent_paise / Math.max(limit, 1)} danger={left < 0} />
              </View>
              {bigDays > 0 && st.plan.big_day_limit_paise ? (
                <Txt tone="muted" className="mt-3 text-sm">
                  {st.big_days_left === 0
                    ? "No bigger days left this week"
                    : `${st.big_days_left} bigger ${st.big_days_left === 1 ? "day" : "days"} left this week`}
                </Txt>
              ) : null}
            </Pressable>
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
          </Animated.View>
        ) : null}

        <Animated.View entering={appear(1)} className="mt-3 flex-row gap-3">
          <Stat
            label={budget ? `${month} spending` : month}
            value={formatPaise(st.spent_month_paise)}
            note={
              budget
                ? st.spent_month_paise > budget
                  ? `${formatPaise(st.spent_month_paise - budget)} over`
                  : `of ${formatPaise(budget)}`
                : `${st.days_left} days left`
            }
            danger={budget > 0 && st.spent_month_paise > budget}
            onPress={() => router.push("/report")}
          />
          {st.plan ? (
            <Stat
              label={buffer >= 0 ? "Under your limits" : "Over your limits"}
              value={formatPaise(Math.abs(buffer))}
              note="so far this month"
              danger={buffer < 0}
              accent={buffer > 0}
              onPress={() => setSheet("buffer")}
            />
          ) : null}
        </Animated.View>
        </TourTarget>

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

        <Animated.View entering={appear(2)}>
          <GroupLabel>Your money in {month}</GroupLabel>
          <Group>
            <GroupItem
              first
              icon={Wallet}
              title="To spend"
              subtitle={
                budget
                  ? `${formatPaise(st.spent_month_paise)} spent so far${st.income_paise ? ` · from your ${formatPaise(st.income_paise)} pay` : ""}`
                  : "Not set yet"
              }
              trailing={budget ? <Txt weight="semibold">{formatPaise(budget)}</Txt> : undefined}
              onPress={() => setSheet("budget")}
            />
            {st.outside_budget_paise != null && st.outside_budget_paise > 0 ? (
              <GroupItem
                icon={PiggyBank}
                title="To save"
                subtitle="The rest of your pay. Not touched by your limits"
                trailing={<Txt weight="semibold">{formatPaise(st.outside_budget_paise)}</Txt>}
                onPress={() => router.push("/saving")}
              />
            ) : null}
            <GroupItem
              icon={Gauge}
              title="Daily limit"
              subtitle={
                st.plan
                  ? bigDays > 0 && st.plan.big_day_limit_paise
                    ? `${formatPaise(st.plan.daily_limit_paise)} most days, up to ${formatPaise(st.plan.big_day_limit_paise)} on ${bigDays} a week`
                    : `${formatPaise(st.plan.daily_limit_paise)} a day`
                  : "Not set yet"
              }
              onPress={() => setSheet("limits")}
            />
            <GroupItem
              icon={Repeat}
              title="Monthly things"
              subtitle={
                st.monthly_total_paise
                  ? `Recharge, subscriptions: kept off your days${st.monthly_left_paise ? ` · ${formatPaise(st.monthly_left_paise)} still to pay` : ""}`
                  : "Recharge, Spotify, YouTube: kept off your daily limit"
              }
              trailing={st.monthly_total_paise ? <Txt weight="semibold">{formatPaise(st.monthly_total_paise)}</Txt> : undefined}
              onPress={() => router.push("/monthly")}
            />
            {st.plan ? (
              <GroupItem
                icon={CalendarRange}
                title="Day by day"
                subtitle="This week and the next. Choose your bigger days"
                onPress={() => router.push("/plan/weeks")}
              />
            ) : null}
          </Group>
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

        <Animated.View entering={appear(2)}>
          <GroupLabel>Set aside this month</GroupLabel>
          <Group>
            {st.planned_items.map((p, i) => {
              const paid = (p.spent_paise ?? 0) >= p.amount_paise;
              return (
                <GroupItem
                  key={p.id ?? i}
                  first={i === 0}
                  leading={<CategoryBadge name={p.category_id != null ? categories.get(p.category_id)?.name : null} size={36} />}
                  title={p.description}
                  subtitle={[p.due_on ? shortDate(p.due_on) : null, paid ? "Paid" : null].filter(Boolean).join(" · ") || undefined}
                  trailing={
                    <View className="flex-row items-center gap-1.5">
                      {paid ? <Icon icon={Check} size={16} tone="accent" /> : null}
                      <Txt weight="semibold">{formatPaise(p.amount_paise)}</Txt>
                    </View>
                  }
                  onPress={() => setItem(p)}
                />
              );
            })}
            <GroupItem
              first={st.planned_items.length === 0}
              icon={Plus}
              title="Set something aside"
              subtitle={st.planned_items.length ? undefined : "Rent, a bill, a gift: bigger things this month"}
              onPress={() => setItem("new")}
            />
          </Group>
          {removeItem.error ? (
            <Txt tone="danger" className="mt-2 px-1 text-sm">
              {removeItem.error.message}
            </Txt>
          ) : null}
        </Animated.View>

        {savingCard ? (
          <Animated.View entering={appear(3)} className="mt-8">
            {savingCard}
          </Animated.View>
        ) : null}

        <Animated.View entering={appear(3)}>{tripGroup}</Animated.View>

        <Animated.View entering={appear(3)}>
          <GroupLabel>Savings goals</GroupLabel>
          <Group>
            {goalItems.map((g, i) => (
              <GroupItem
                key={g.id}
                first={i === 0}
                icon={Target}
                title={g.name}
                subtitle={`${formatPaise(g.saved_paise)} of ${formatPaise(g.target_paise)} · ${goalNote(g)}`}
                onPress={() => router.push({ pathname: "/goal/[id]", params: { id: String(g.id) } })}
              />
            ))}
            <GroupItem
              first={goalItems.length === 0}
              icon={Plus}
              title={goalItems.length ? "New goal" : "Start a savings goal"}
              subtitle={goalItems.length ? undefined : "A trip, a phone, an emergency fund"}
              onPress={() => router.push({ pathname: "/goals", params: { new: "1" } })}
            />
          </Group>
        </Animated.View>

        <Animated.View entering={appear(4)}>{habitGroup}</Animated.View>

        <Animated.View entering={appear(5)}>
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
