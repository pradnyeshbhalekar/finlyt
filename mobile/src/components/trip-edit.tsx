// Changing a trip after it's saved: its name, place, dates, people and notes. Dates are picked on
// a month calendar of their own (tap the first day, then the last): trips are mostly ahead, and the
// shared WhenSheet stops at today since it's for things that already happened. When the start
// moves and some parts are on a day, Finlyt asks whether those move along; it never guesses.
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { isoDate } from "@/lib/dates";
import { type TripChange, useChangeTrip } from "@/lib/edit-setup";
import { tripDates } from "@/lib/trips";
import type { Trip } from "@/lib/types";

import { CountStepper } from "./steppers";
import { Button, Chip, Field, IconButton, Txt } from "./ui";

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const MAX_NIGHTS = 60; // the server's limit on ends_on - starts_on

function parse(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/** The first and last day of a trip on a month calendar, any day past or future. */
export function TripDates({
  startsOn,
  endsOn,
  onChange,
}: {
  startsOn: string;
  endsOn: string;
  onChange: (startsOn: string, endsOn: string) => void;
}) {
  const [month, setMonth] = useState(() => {
    const d = parse(startsOn);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [picking, setPicking] = useState<"first" | "last">("first");
  const today = isoDate(new Date());
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const blanks = (month.getDay() + 6) % 7; // Monday first
  const cells: (string | null)[] = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: daysIn }, (_, i) => isoDate(new Date(month.getFullYear(), month.getMonth(), i + 1))),
  ];

  function tap(day: string) {
    if (picking === "first" || day < startsOn) {
      onChange(day, day); // a one-day trip until the last day is tapped
      setPicking("last");
      return;
    }
    onChange(startsOn, day);
    setPicking("first");
  }

  const days = daysBetween(startsOn, endsOn) + 1;
  return (
    <View>
      <Txt tone="muted" className="mb-1 text-sm">
        {picking === "first" ? "Tap the first day, then the last." : "Now tap the last day."}
      </Txt>
      <View className="mb-1 flex-row items-center justify-between">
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
          const end = cell === startsOn || cell === endsOn;
          const inside = cell > startsOn && cell < endsOn;
          const tooLong = picking === "last" && cell > startsOn && daysBetween(startsOn, cell) > MAX_NIGHTS;
          return (
            <Pressable
              key={cell}
              disabled={tooLong}
              onPress={() => tap(cell)}
              accessibilityRole="button"
              accessibilityState={{ selected: end || inside, disabled: tooLong }}
              accessibilityLabel={parse(cell).toDateString()}
              style={{ width: `${100 / 7}%` }}
              className={`h-10 items-center justify-center ${inside ? "bg-surface" : ""}`}
            >
              <View className={`h-9 w-9 items-center justify-center rounded-full ${end ? "bg-brand" : ""}`}>
                <Txt
                  weight={end || cell === today ? "semibold" : "regular"}
                  tone={end ? "onBrand" : tooLong ? "faint" : cell === today ? "accent" : "fg"}
                >
                  {Number(cell.slice(8))}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
      <Txt weight="medium" className="mt-2 text-sm">
        {tripDates(startsOn, endsOn)} · {days} {days === 1 ? "day" : "days"}
      </Txt>
    </View>
  );
}

/** The sheet's contents for changing a trip's own details. */
export function TripSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const change = useChangeTrip(trip.id);
  const [name, setName] = useState(trip.name);
  const [place, setPlace] = useState(trip.place ?? "");
  const [startsOn, setStartsOn] = useState(trip.starts_on);
  const [endsOn, setEndsOn] = useState(trip.ends_on);
  const [people, setPeople] = useState(trip.people);
  const [notes, setNotes] = useState(trip.notes ?? "");
  const [pickingDates, setPickingDates] = useState(false);
  const [moveDays, setMoveDays] = useState<boolean | null>(null);

  // Parts on a day only need asking about when the start moves.
  const shift = daysBetween(trip.starts_on, startsOn);
  const mustAsk = shift !== 0 && trip.items.some((i) => i.day !== null);
  const ready = name.trim().length > 0 && (!mustAsk || moveDays !== null);
  const by = `${Math.abs(shift)} ${Math.abs(shift) === 1 ? "day" : "days"} ${shift > 0 ? "later" : "earlier"}`;

  async function save() {
    const body: TripChange = {};
    if (name.trim() !== trip.name) body.name = name.trim();
    if ((place.trim() || null) !== trip.place) body.place = place.trim() || null;
    if (startsOn !== trip.starts_on) body.starts_on = startsOn;
    if (endsOn !== trip.ends_on) body.ends_on = endsOn;
    if (people !== trip.people) body.people = people;
    if ((notes.trim() || null) !== trip.notes) body.notes = notes.trim() || null;
    if (mustAsk && moveDays) body.move_days = true;
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    const done = await change.mutateAsync(body).catch(() => null);
    if (done) onClose();
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <Txt weight="semibold" className="mb-3 text-lg">
        Change the trip
      </Txt>
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} />
      <Field label="Place (optional)" value={place} onChangeText={setPlace} placeholder="Alibaug" maxLength={80} />

      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        Dates
      </Txt>
      {pickingDates ? (
        <TripDates
          startsOn={startsOn}
          endsOn={endsOn}
          onChange={(first, last) => {
            setStartsOn(first);
            setEndsOn(last);
            setMoveDays(null); // a different shift is a different question
          }}
        />
      ) : (
        <Pressable
          onPress={() => setPickingDates(true)}
          accessibilityRole="button"
          className="h-12 flex-row items-center justify-between rounded-2xl bg-surface px-4 active:opacity-70"
        >
          <Txt className="text-base">{tripDates(startsOn, endsOn)}</Txt>
          <Txt weight="medium" tone="accent" className="text-sm">
            Change
          </Txt>
        </Pressable>
      )}
      {mustAsk ? (
        <View className="mt-3 rounded-2xl bg-surface p-4">
          <Txt className="text-base leading-6">
            The trip now starts {by}. Should each day&apos;s parts move {by} too?
          </Txt>
          <View className="mt-3 flex-row flex-wrap">
            <Chip label="Move them along" selected={moveDays === true} onPress={() => setMoveDays(true)} />
            <Chip label="Keep their days" selected={moveDays === false} onPress={() => setMoveDays(false)} />
          </View>
        </View>
      ) : null}

      <View className="mt-2">
        <CountStepper
          label="People"
          hint="you included; limits are your share"
          value={people}
          min={1}
          max={50}
          onChange={setPeople}
        />
      </View>
      <Field
        label="Notes (optional)"
        value={notes}
        onChangeText={setNotes}
        placeholder="Book the ferry by Thursday"
        multiline
        maxLength={500}
        className="mt-2"
        style={{ height: undefined, minHeight: 48, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" }}
      />
      {change.error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {change.error.message}
        </Txt>
      ) : null}
      <Button label="Save" onPress={() => void save()} disabled={!ready} loading={change.isPending} className="mt-2" />
    </ScrollView>
  );
}
