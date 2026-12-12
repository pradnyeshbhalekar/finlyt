// Going over, and what to do about it. The user chose (2026-12-12): Finlyt offers choices and
// nothing changes until one is tapped. Over the month's limits so far (the buffer below zero): make
// it up with a lower daily limit for the rest of the month, take it from savings (a bigger budget),
// or leave it. Over only today's limit while the month is still under: the "under your limits"
// money covers it, and it says so. "Leave it" / "Got it" hides it until the amount changes.
import * as SecureStore from "expo-secure-store";
import { CircleAlert } from "lucide-react-native";
import { useEffect, useState } from "react";
import { View } from "react-native";

import type { EditablePlanStatus } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";

import { Chip, Icon, Txt } from "./ui";

const KEY = "finlyt.over-dismissed";

/** A lower usual day that makes `over` up by the month's end (never below ₹10). */
export function makeUpDaily(st: EditablePlanStatus, over: number): number | null {
  const daily = st.plan?.daily_limit_paise;
  if (!daily) return null;
  const lower = Math.floor((daily - over / Math.max(st.days_left, 1)) / 1000) * 1000;
  return Math.max(lower, 1000);
}

export function OverCard({
  st,
  onLimits,
  onBudget,
}: {
  st: EditablePlanStatus;
  onLimits: (daily: number) => void;
  onBudget: (budget: number) => void;
}) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    void SecureStore.getItemAsync(KEY).then(setDismissed);
  }, []);
  if (!st.plan) return null;
  const monthOver = st.buffer_paise < 0 ? -st.buffer_paise : 0;
  const todayOver = st.today_left_paise != null && st.today_left_paise < 0 ? -st.today_left_paise : 0;
  if (!monthOver && !todayOver) return null;
  const key = `${st.today}:${monthOver}:${todayOver}`;
  if (dismissed === key) return null;

  function hide() {
    setDismissed(key);
    void SecureStore.setItemAsync(KEY, key);
  }

  const daily = monthOver ? makeUpDaily(st, monthOver) : null;
  return (
    <View className="mt-3 rounded-3xl border border-line px-4 py-3">
      <View className="flex-row items-center gap-2">
        <Icon icon={CircleAlert} size={16} tone={monthOver ? "danger" : "muted"} />
        <Txt weight="semibold" className="flex-1 text-sm">
          {monthOver ? `${formatPaise(monthOver)} over your limits this month` : `${formatPaise(todayOver)} over today's limit`}
        </Txt>
      </View>
      <Txt tone="muted" className="mt-0.5 text-xs leading-4">
        {monthOver
          ? "It comes out of what's left for the rest of the month. What do you want to do? Nothing changes until you pick."
          : `Your under-your-limits money covers it: ${formatPaise(st.buffer_paise)} of it is left after today.`}
      </Txt>
      <View className="mt-2 flex-row flex-wrap">
        {monthOver ? (
          <>
            {daily && st.plan && daily < st.plan.daily_limit_paise ? (
              <Chip label={`Make it up: ${formatPaise(daily)} a day`} selected={false} onPress={() => onLimits(daily)} />
            ) : null}
            {st.budget_paise ? (
              <Chip label={`Take ${formatPaise(monthOver)} from savings`} selected={false} onPress={() => onBudget((st.budget_paise ?? 0) + monthOver)} />
            ) : null}
            <Chip label="Leave it" selected={false} onPress={hide} />
          </>
        ) : (
          <Chip label="Got it" selected={false} onPress={hide} />
        )}
      </View>
    </View>
  );
}
