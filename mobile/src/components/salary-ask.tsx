// Salary month on Home. Around the turn of the month Finlyt asks whether the salary has come in
// (only if you log salary days): a tap starts the new month that day. The same sheet opens when
// you type "got my salary" in the box. Nothing is assumed: no answer, no new month.
import { Banknote } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { addDays, isoDate, shortDay } from "@/lib/dates";
import { useSalaryCameIn, useSalaryMonth } from "@/lib/queries";

import { Icon, Txt } from "./ui";
import { WhenSheet } from "./when-sheet";

/** The month a salary that came in on this day pays for, as the server works it out. */
export function monthFor(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const first = new Date(y, m - 1 + (d >= 16 ? 1 : 0), 1);
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}`;
}

export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long" });
}

// "Not yet" hides the question for the rest of the day (until the app is opened afresh).
let notYetOn: string | null = null;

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

/** "Has your January salary come in?" with answers to tap. */
export function SalaryAsk({ onError }: { onError: (message: string) => void }) {
  const salary = useSalaryMonth();
  const cameIn = useSalaryCameIn();
  const [picking, setPicking] = useState(false);
  const [hidden, setHidden] = useState(false);
  const today = isoDate(new Date());
  const ask = salary.data?.ask;
  if (!ask || hidden || notYetOn === today) return null;

  const save = (day: string) => cameIn.mutate(day, { onError: (e) => onError((e as Error).message) });
  return (
    <View className="mt-3 rounded-3xl border border-line px-4 py-3">
      <View className="flex-row items-center gap-3">
        <Icon icon={Banknote} size={20} tone="accent" />
        <View className="flex-1">
          <Txt weight="semibold" className="text-sm">
            Has your {ask.label} salary come in?
          </Txt>
          <Txt tone="muted" className="text-xs">
            {ask.label} starts the day it does. Until then you&apos;re still in the month before.
          </Txt>
        </View>
      </View>
      <View className="mt-3 flex-row flex-wrap gap-2">
        <Answer label="Yes, today" strong onPress={() => save(today)} />
        <Answer label="Yesterday" onPress={() => save(addDays(today, -1))} />
        <Answer label="Another day" onPress={() => setPicking(true)} />
        <Answer
          label="Not yet"
          onPress={() => {
            notYetOn = today;
            setHidden(true);
          }}
        />
      </View>
      <WhenSheet
        visible={picking}
        value={new Date().toISOString()}
        withTime={false}
        title="Which day did it come in?"
        onClose={() => setPicking(false)}
        onPick={(iso) => save(isoDate(new Date(iso)))}
      />
    </View>
  );
}

/**
 * The day picker for "my salary came in", starting from a day (today, or what you typed). The
 * title says which month that day starts as you'd expect it: a day from the 16th on starts the
 * next month.
 */
export function SalaryDaySheet({
  day,
  onClose,
  onSaved,
  onError,
}: {
  /** The day to start from (YYYY-MM-DD); null keeps the sheet closed. */
  day: string | null;
  onClose: () => void;
  onSaved?: (day: string) => void;
  onError: (message: string) => void;
}) {
  const cameIn = useSalaryCameIn();
  return (
    <WhenSheet
      visible={day !== null}
      value={new Date(`${day ?? isoDate(new Date())}T00:00:00`).toISOString()}
      withTime={false}
      title="Which day did your salary come in?"
      onClose={onClose}
      onPick={(iso) => {
        const picked = isoDate(new Date(iso));
        cameIn.mutate(picked, {
          onSuccess: () => onSaved?.(picked),
          onError: (e) => onError((e as Error).message),
        });
      }}
    />
  );
}

/** "December now runs from 30 Nov." */
export function startedLine(day: string): string {
  return `${monthName(monthFor(day))} now starts on ${shortDay(day)}. What you spent from that day counts in it.`;
}
