// "Is today a bigger day?" Once today's everyday spending goes past today's limit, Finlyt asks,
// once: yes raises today's limit to the plan's bigger-day limit (or, when the plan has one limit
// for every day, to an amount you give), no leaves the day over its limit. Finlyt never decides
// it, and either answer can be changed later in the weeks view.
import { router } from "expo-router";
import { CalendarRange } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useSetPlanDay } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { usePlan } from "@/lib/queries";
import type { BigDayAsk as Ask } from "@/lib/types";

import { RupeeBox } from "./savings-ask";
import { Button, Icon, Sheet, Txt } from "./ui";

function Answer({ label, onPress, strong = false, disabled = false }: { label: string; onPress: () => void; strong?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      className={`min-h-11 justify-center rounded-full px-4 active:opacity-60 ${strong ? "bg-brand" : "border border-line"} ${disabled ? "opacity-50" : ""}`}
    >
      <Txt weight="medium" tone={strong ? "onBrand" : "fg"} className="text-sm">
        {label}
      </Txt>
    </Pressable>
  );
}

/** What "yes" does, in a line. */
function yesLine(ask: Ask): string {
  const big = ask.big_limit_paise;
  if (big == null) return "Your plan has one limit for every day. Yes lets you say how much today can go up to.";
  const nth = ask.big_days_taken + 1;
  const count =
    nth > ask.big_days_per_week
      ? `It would be bigger day ${nth} this week; your plan has ${ask.big_days_per_week}.`
      : `That's bigger day ${nth} of this week's ${ask.big_days_per_week}.`;
  const still = ask.spent_paise > big ? ` You'd still be ${formatPaise(ask.spent_paise - big)} over.` : "";
  return `Yes raises today's limit to ${formatPaise(big)}. ${count}${still}`;
}

export function BigDayAsk({ onError, className = "mt-3" }: { onError?: (message: string) => void; className?: string }) {
  const plan = usePlan();
  const setDay = useSetPlanDay();
  const [own, setOwn] = useState(false);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ask = plan.data?.big_day_ask;
  if (!ask) return null;

  const fail = (e: unknown) => {
    const message = (e as Error).message;
    setError(message);
    onError?.(message);
  };
  const over = ask.spent_paise - ask.limit_paise;
  const ownPaise = Number(amount) * 100;

  return (
    <View className={`rounded-3xl border border-line px-4 py-3 ${className}`}>
      <View className="flex-row items-start gap-3">
        <Icon icon={CalendarRange} size={20} tone="accent" />
        <View className="flex-1">
          <Txt weight="semibold" className="text-sm">
            You&apos;re {formatPaise(over)} over today&apos;s {formatPaise(ask.limit_paise)}. Is today a bigger day?
          </Txt>
          <Txt tone="muted" className="mt-0.5 text-xs leading-4">
            {yesLine(ask)} No keeps today as over its limit.
          </Txt>
        </View>
      </View>
      <View className="mt-3 flex-row flex-wrap gap-2">
        <Answer
          label="Yes, a bigger day"
          strong
          disabled={setDay.isPending}
          onPress={() => {
            setError(null);
            if (ask.big_limit_paise == null) setOwn(true);
            else setDay.mutate({ day: ask.day, big: true }, { onError: fail });
          }}
        />
        <Answer
          label="No, I went over"
          disabled={setDay.isPending}
          onPress={() => {
            setError(null);
            setDay.mutate({ day: ask.day, big: false }, { onError: fail });
          }}
        />
        <Answer label="See the week" onPress={() => router.push("/plan/weeks")} />
      </View>
      {error && !own ? (
        <Txt tone="danger" className="mt-2 text-xs">
          {error}
        </Txt>
      ) : null}

      <Sheet visible={own} onClose={() => setOwn(false)}>
        <Txt weight="semibold" className="text-lg">
          How much can today go up to?
        </Txt>
        <Txt tone="muted" className="mt-1 text-sm leading-5">
          You&apos;ve spent {formatPaise(ask.spent_paise)} today. Your usual limit is {formatPaise(ask.limit_paise)}; only today changes.
        </Txt>
        {own ? <RupeeBox value={amount} onChange={setAmount} label="Today's limit in rupees" /> : null}
        {amount && ownPaise <= ask.limit_paise ? (
          <Txt tone="muted" className="mt-2 text-sm">
            It has to be more than {formatPaise(ask.limit_paise)}.
          </Txt>
        ) : null}
        {error ? (
          <Txt tone="danger" className="mt-2 text-sm">
            {error}
          </Txt>
        ) : null}
        <Button
          label="Save"
          className="mt-4"
          loading={setDay.isPending}
          disabled={!(ownPaise > ask.limit_paise)}
          onPress={() =>
            setDay.mutate({ day: ask.day, big: true, limit_paise: ownPaise }, { onSuccess: () => setOwn(false), onError: fail })
          }
        />
      </Sheet>
    </View>
  );
}
