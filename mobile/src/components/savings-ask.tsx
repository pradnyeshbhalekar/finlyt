// Money saved: the question Finlyt asks once a month is over ("did the other ₹8,600 go to
// savings?"), and the small ₹ box the savings sheets share. Finlyt shows what the month left
// (income minus spending) but never counts it as saved until you say so.
import { PiggyBank } from "lucide-react-native";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { isoDate } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { useAnswerSavedMonth, useSavings } from "@/lib/queries";
import { fonts } from "@/lib/theme";

import { Button, Icon, Sheet, Txt } from "./ui";

export function RupeeBox({ value, onChange, label, autoFocus = true }: { value: string; onChange: (v: string) => void; label: string; autoFocus?: boolean }) {
  return (
    <View className="mt-4 h-14 flex-row items-center rounded-2xl bg-surface px-4">
      <Txt weight="semibold" className="text-2xl">
        ₹
      </Txt>
      <TextInput
        value={value}
        onChangeText={(v) => onChange(v.replace(/[^\d]/g, ""))}
        keyboardType="number-pad"
        autoFocus={autoFocus}
        accessibilityLabel={label}
        className="ml-1 flex-1 py-0 text-2xl text-fg"
        style={{ fontFamily: fonts.semibold }}
      />
    </View>
  );
}

function Answer({ label, onPress, strong = false }: { label: string; onPress: () => void; strong?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      className={`min-h-11 justify-center rounded-full px-4 active:opacity-60 ${strong ? "bg-brand" : "border border-line"}`}
    >
      <Txt weight="medium" tone={strong ? "onBrand" : "fg"} className="text-sm">
        {label}
      </Txt>
    </Pressable>
  );
}

// "Later" hides the question for the rest of the day (until the app is opened afresh).
let laterOn: string | null = null;

/** "November left ₹8,600. Did it go to savings?" Shown only once you count your savings in Finlyt. */
export function SavingsAsk({ later = true }: { later?: boolean }) {
  const savings = useSavings();
  const answer = useAnswerSavedMonth();
  const [own, setOwn] = useState(false);
  const [amount, setAmount] = useState("");
  const [hidden, setHidden] = useState(false);
  const today = isoDate(new Date());
  const ask = savings.data?.ask;
  if (!ask || (later && (hidden || laterOn === today))) return null;

  const left = ask.left_paise;
  const save = (amount_paise: number) => answer.mutate({ month: ask.month, amount_paise }, { onSuccess: () => setOwn(false) });
  return (
    <View className="mt-3 rounded-3xl border border-line px-4 py-3">
      <View className="flex-row items-start gap-3">
        <Icon icon={PiggyBank} size={20} tone="accent" />
        <View className="flex-1">
          <Txt weight="semibold" className="text-sm">
            {left ? `Did the other ${formatPaise(left)} from ${ask.label} go to savings?` : `How much of ${ask.label} went to savings?`}
          </Txt>
          <Txt tone="muted" className="text-xs">
            {ask.income_paise != null
              ? `You took home ${formatPaise(ask.income_paise)} and logged ${formatPaise(ask.spent_paise)} of spending.`
              : `You logged ${formatPaise(ask.spent_paise)} of spending in ${ask.label}.`}{" "}
            Finlyt only counts what you say.
          </Txt>
        </View>
      </View>
      <View className="mt-3 flex-row flex-wrap gap-2">
        {left ? <Answer label={`Yes, ${formatPaise(left)}`} strong onPress={() => save(left)} /> : null}
        <Answer
          label={left ? "A different amount" : "Say how much"}
          strong={!left}
          onPress={() => {
            setAmount("");
            setOwn(true);
          }}
        />
        <Answer label="Nothing saved" onPress={() => save(0)} />
        {later ? (
          <Answer
            label="Later"
            onPress={() => {
              laterOn = today;
              setHidden(true);
            }}
          />
        ) : null}
      </View>
      {answer.error ? (
        <Txt tone="danger" className="mt-2 text-xs">
          {answer.error.message}
        </Txt>
      ) : null}
      <Sheet visible={own} onClose={() => setOwn(false)}>
        <Txt weight="semibold" className="text-xl">
          Saved from {ask.label}
        </Txt>
        <Txt tone="muted" className="mt-1 text-sm">
          How much of {ask.label}&apos;s money went to your savings?
        </Txt>
        {own ? <RupeeBox value={amount} onChange={setAmount} label={`Saved from ${ask.label}`} /> : null}
        <Button
          label="Add to my savings"
          onPress={() => save(parseInt(amount, 10) * 100)}
          loading={answer.isPending}
          disabled={!(parseInt(amount, 10) > 0)}
          className="mt-4"
        />
      </Sheet>
    </View>
  );
}
