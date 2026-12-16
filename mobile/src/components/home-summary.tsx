// The parts of Home, made for someone opening Finlyt for the first time (the user's friend found
// the old Home hard to follow): one big number that answers "how much can I still spend today?",
// three big labelled ways to add, at most one question at a time, today's list, and one line for
// the month. Plain words everywhere; nothing that needs explaining.
import { router } from "expo-router";
import { ChevronRight, Ellipsis, Receipt, ScanQrCode, Target } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { formatPaise } from "@/lib/money";
import { todayWeekday, WEEKDAYS } from "@/lib/notifications";
import { useTheme } from "@/lib/theme";
import type { PlanStatus } from "@/lib/types";

import { Coin } from "./brand";
import { Icon, Txt, type IconType } from "./ui";

/**
 * The top card. With a plan: what's left to spend today, big, with the bar and what was spent
 * under it. Without one: what was spent today, and a button to set a daily limit.
 */
export function TodayHero({ spentPaise, plan }: { spentPaise: number; plan: PlanStatus | undefined }) {
  const { colors } = useTheme();
  const limit = plan?.today_limit_paise ?? null;
  const left = plan?.today_left_paise ?? null;

  if (limit === null || left === null) {
    return (
      <View className="mt-4 rounded-3xl bg-surface p-5">
        <Txt tone="muted" className="text-sm">
          Spent today
        </Txt>
        <Txt weight="bold" className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
          {formatPaise(spentPaise)}
        </Txt>
        <Pressable
          onPress={() => router.push("/plan")}
          accessibilityRole="button"
          className="mt-4 flex-row items-center gap-2 self-start rounded-full bg-accent-soft py-2.5 pl-3 pr-4 active:opacity-70"
        >
          <Icon icon={Target} size={16} tone="accent" />
          <Txt weight="semibold" tone="accent" className="text-sm">
            Set a daily limit
          </Txt>
        </Pressable>
      </View>
    );
  }

  const over = left < 0;
  const ratio = Math.min(spentPaise / limit, 1);
  return (
    <Pressable
      onPress={() => router.push("/plan")}
      accessibilityRole="button"
      accessibilityHint="Opens your plan"
      className="mt-4 rounded-3xl bg-surface p-5 active:opacity-80"
    >
      <View className="flex-row items-center justify-between">
        <Txt tone="muted" className="text-sm">
          {over ? "Over today's limit by" : "You can still spend today"}
        </Txt>
        <Icon icon={ChevronRight} size={16} tone="faint" />
      </View>
      <Txt weight="bold" tone={over ? "danger" : "fg"} className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
        {formatPaise(Math.abs(left))}
      </Txt>
      <View className="mt-4 h-2 overflow-hidden rounded-full" style={{ backgroundColor: colors.line }}>
        <View
          className="h-2 rounded-full"
          style={{ width: `${Math.max(ratio * 100, spentPaise > 0 ? 2 : 0)}%`, backgroundColor: over ? colors.danger : colors.chart }}
        />
      </View>
      <Txt tone="muted" className="mt-2 text-sm">
        Spent {formatPaise(spentPaise)} of {formatPaise(limit)}
        {plan?.today_is_big_day ? " (a bigger day)" : ""}
      </Txt>
    </Pressable>
  );
}

function Action({ icon, label, hint, onPress }: { icon: IconType; label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      className="flex-1 items-center rounded-3xl bg-surface px-2 pb-3.5 pt-4 active:opacity-70"
    >
      <View className="h-12 w-12 items-center justify-center rounded-full bg-accent-soft">
        <Icon icon={icon} size={24} tone="accent" />
      </View>
      <Txt weight="semibold" className="mt-2.5 text-center text-sm">
        {label}
      </Txt>
      <Txt tone="muted" className="mt-0.5 text-center text-xs" numberOfLines={1}>
        {hint}
      </Txt>
    </Pressable>
  );
}

/** "Add an expense": the ways besides typing, as three big buttons with words on them. */
export function QuickActions({ onPay, onScan, onMore }: { onPay: () => void; onScan: () => void; onMore: () => void }) {
  return (
    <View className="flex-row gap-3">
      <Action icon={ScanQrCode} label="Scan & pay" hint="Pay a UPI QR" onPress={onPay} />
      <Action icon={Receipt} label="Scan a bill" hint="Read a receipt" onPress={onScan} />
      <Action icon={Ellipsis} label="More" hint="SMS or a form" onPress={onMore} />
    </View>
  );
}

function Line({ label, value, note, tone = "fg", onPress }: { label: string; value: string; note?: string; tone?: "fg" | "danger"; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" className="min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-70">
      <Txt className="flex-1 text-base">{label}</Txt>
      <View className="items-end">
        <Txt weight="semibold" tone={tone} className="text-base">
          {value}
        </Txt>
        {note ? (
          <Txt tone={tone === "danger" ? "danger" : "muted"} className="text-xs">
            {note}
          </Txt>
        ) : null}
      </View>
      <Icon icon={ChevronRight} size={16} tone="faint" />
    </Pressable>
  );
}

/** This month in one line (opens the report), and money owed only when there is some. */
export function MonthLine({
  monthPaise,
  monthLabel,
  budgetPaise,
  owedToMePaise,
  iOwePaise,
}: {
  monthPaise: number;
  /** The month's name when it isn't the calendar's (a salary month). */
  monthLabel?: string;
  budgetPaise: number | null;
  owedToMePaise: number;
  iOwePaise: number;
}) {
  const over = budgetPaise ? monthPaise - budgetPaise : 0;
  const month = monthLabel ?? new Date().toLocaleDateString("en-IN", { month: "long" });
  return (
    <View className="overflow-hidden rounded-3xl bg-surface">
      <Line
        label={`Spent in ${month}`}
        value={formatPaise(monthPaise)}
        note={budgetPaise ? (over > 0 ? `${formatPaise(over)} over budget` : `of ${formatPaise(budgetPaise)}`) : undefined}
        tone={over > 0 ? "danger" : "fg"}
        onPress={() => router.push("/report")}
      />
      {owedToMePaise > 0 ? (
        <>
          <View className="mx-4 h-px bg-line" />
          <Line label="Friends owe you" value={formatPaise(owedToMePaise)} onPress={() => router.push("/owed")} />
        </>
      ) : null}
      {iOwePaise > 0 ? (
        <>
          <View className="mx-4 h-px bg-line" />
          <Line label="You owe" value={formatPaise(iOwePaise)} onPress={() => router.push("/owed")} />
        </>
      ) : null}
    </View>
  );
}

/** A slim card when it's time for the weekly check-in (only once there's a plan; without one,
 *  the top card offers to set a daily limit). */
export function CheckInNudge({ plan }: { plan: PlanStatus | undefined }) {
  if (!plan?.plan || !plan.check_in_due) return null;
  const today = todayWeekday() === plan.check_in_weekday;
  return (
    <Pressable
      onPress={() => router.push("/plan/chat")}
      accessibilityRole="button"
      className="flex-row items-center gap-3 rounded-3xl border border-line px-4 py-3 active:opacity-70"
    >
      <Coin size={28} variant="bare" />
      <View className="flex-1">
        <Txt weight="semibold" className="text-sm">
          {today ? `${WEEKDAYS[plan.check_in_weekday]} check-in` : "Time to check in"}
        </Txt>
        <Txt tone="muted" className="text-xs">
          Tell Finlyt what&apos;s coming up this week
        </Txt>
      </View>
      <Icon icon={ChevronRight} size={16} tone="muted" />
    </Pressable>
  );
}

/** A payment made with Scan & pay that isn't logged yet (or whose app didn't say how it went). */
export function FinishPayment({ amountPaise, payee, onPress }: { amountPaise: number; payee: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className="flex-row items-center gap-3 rounded-3xl bg-brand px-4 py-3.5 active:opacity-80"
    >
      <View className="h-10 w-10 items-center justify-center rounded-full bg-white/20">
        <ScanQrCode size={20} color="#FFFFFF" strokeWidth={1.75} />
      </View>
      <View className="flex-1">
        <Txt weight="semibold" tone="onBrand" className="text-base">
          Finish your {formatPaise(amountPaise)} payment
        </Txt>
        <Txt tone="onBrand" className="text-xs opacity-80" numberOfLines={1}>
          To {payee}. Tap to log it.
        </Txt>
      </View>
      <ChevronRight size={18} color="#FFFFFF" strokeWidth={1.75} />
    </Pressable>
  );
}
