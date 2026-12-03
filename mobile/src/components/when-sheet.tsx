// When something happened, as a sheet: any day (a month at a time, nothing after today) and,
// when it matters, the time. Used to fix the date or time of anything saved: an entry, a payback,
// something you owe. Plain JS (no native picker), so it ships over the air.
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { isoDate } from "@/lib/dates";

import { Button, Field, IconButton, Sheet, Txt } from "./ui";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** "7:30 pm", "7pm", "19:30" → hours and minutes. null if unreadable, or for "7:30" with no am/pm (7 am or 7 pm?). */
export function parseTime(text: string): { h: number; m: number } | null {
  const m = text
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const half = m[3]?.[0];
  if (min > 59) return null;
  if (half) {
    if (h < 1 || h > 12) return null;
    if (half === "p" && h !== 12) h += 12;
    if (half === "a" && h === 12) h = 0;
  } else if (h > 23 || (h >= 1 && h <= 12)) {
    return null; // "7:30" could be morning or evening: ask instead of guessing
  }
  return { h, m: min };
}

/** 19:30 → "7:30 pm" (what goes in the time box). */
function timeText(d: Date): string {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"}`;
}

export function WhenSheet({
  visible,
  value,
  withTime = true,
  title = "When was it?",
  onClose,
  onPick,
}: {
  visible: boolean;
  /** The current date-time, as an ISO string. */
  value: string;
  withTime?: boolean;
  title?: string;
  onClose: () => void;
  /** The picked date-time as an ISO string. Without the time, the old time of day is kept. */
  onPick: (iso: string) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {/* Mounted on each open, so it starts from the current value. */}
      {visible ? <WhenForm value={value} withTime={withTime} title={title} onClose={onClose} onPick={onPick} /> : null}
    </Sheet>
  );
}

function WhenForm({
  value,
  withTime,
  title,
  onClose,
  onPick,
}: {
  value: string;
  withTime: boolean;
  title: string;
  onClose: () => void;
  onPick: (iso: string) => void;
}) {
  const at = new Date(value);
  const [month, setMonth] = useState(() => new Date(at.getFullYear(), at.getMonth(), 1));
  const [day, setDay] = useState(() => isoDate(at));
  const [time, setTime] = useState(() => timeText(at));
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const today = isoDate(now);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const blanks = (first.getDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: daysIn }, (_, i) => isoDate(new Date(month.getFullYear(), month.getMonth(), i + 1))),
  ];
  const atThisMonth = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth();

  function done() {
    const [y, mo, d] = day.split("-").map(Number);
    const old = new Date(value);
    let h = old.getHours();
    let m = old.getMinutes();
    if (withTime) {
      const parsed = parseTime(time);
      if (!parsed) {
        setError("Write the time with am or pm, like 7:30 pm.");
        return;
      }
      ({ h, m } = parsed);
    }
    const picked = new Date(y, mo - 1, d, h, m);
    if (picked > new Date()) {
      setError(withTime ? "That's later than now." : "That day hasn't happened yet.");
      return;
    }
    onPick(picked.toISOString());
    onClose();
  }

  return (
    <>
      <Txt weight="semibold" className="mb-3 text-lg">
        {title}
      </Txt>

      <View className="mb-2 flex-row items-center justify-between">
        <IconButton
          icon={ChevronLeft}
          label="Month before"
          tone="muted"
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
        />
        <Txt weight="semibold">{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</Txt>
        <IconButton
          icon={ChevronRight}
          label="Month after"
          tone="muted"
          disabled={atThisMonth}
          onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        />
      </View>

      <View className="flex-row">
        {WEEKDAYS.map((w, i) => (
          <Txt key={i} tone="muted" className="flex-1 text-center text-xs">
            {w}
          </Txt>
        ))}
      </View>
      <View className="mt-1 flex-row flex-wrap">
        {cells.map((cell, i) => {
          if (!cell) return <View key={`b${i}`} style={{ width: `${100 / 7}%` }} className="h-10" />;
          const later = cell > today;
          const picked = cell === day;
          return (
            <Pressable
              key={cell}
              disabled={later}
              onPress={() => setDay(cell)}
              accessibilityRole="button"
              accessibilityState={{ selected: picked, disabled: later }}
              accessibilityLabel={new Date(`${cell}T12:00:00`).toDateString()}
              style={{ width: `${100 / 7}%` }}
              className="h-10 items-center justify-center"
            >
              <View className={`h-9 w-9 items-center justify-center rounded-full ${picked ? "bg-brand" : ""}`}>
                <Txt
                  weight={cell === today || picked ? "semibold" : "regular"}
                  tone={picked ? "onBrand" : later ? "faint" : cell === today ? "accent" : "fg"}
                >
                  {Number(cell.slice(8))}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>

      {withTime ? <Field label="Time" value={time} onChangeText={setTime} placeholder="7:30 pm" className="mt-3" /> : null}
      {error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button label="Done" onPress={done} className={withTime ? "" : "mt-3"} />
    </>
  );
}
