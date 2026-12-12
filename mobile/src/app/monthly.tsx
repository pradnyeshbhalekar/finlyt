// Monthly things: what's paid every month (a recharge, Spotify, YouTube Premium). Each is set aside
// from the month's budget first, and an entry with one of its words in it is that thing, so it never
// counts against a day's or the week's limit. Everyone's list is their own: add, change, pause or
// remove them here; Finlyt also asks about entries that repeat about a month apart.
import { Plus, Repeat } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, ScrollView, Switch, View } from "react-native";

import { Group, GroupItem, GroupLabel } from "@/components/group";
import { MonthlyAsk } from "@/components/monthly-ask";
import { Button, Field, Sheet, Txt } from "@/components/ui";
import { formatPaise, parseRupees } from "@/lib/money";
import { useAddMonthly, useChangeMonthly, useDeleteMonthly, useMonthly, type MonthlyThing } from "@/lib/monthly";
import { useTheme } from "@/lib/theme";
import { confirmDelete } from "@/lib/ask-sheet";

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

function ThingForm({ thing, onClose }: { thing: MonthlyThing | null; onClose: () => void }) {
  const add = useAddMonthly();
  const change = useChangeMonthly();
  const remove = useDeleteMonthly();
  const [name, setName] = useState(thing?.name ?? "");
  const [amount, setAmount] = useState(thing ? String(thing.amount_paise / 100) : "");
  const [words, setWords] = useState(thing ? thing.words.join(", ") : "");
  const [day, setDay] = useState(thing?.day ? String(thing.day) : "");
  const [on, setOn] = useState(thing?.on ?? true);
  const [error, setError] = useState<string | null>(null);
  const busy = add.isPending || change.isPending;

  async function save() {
    const paise = parseRupees(amount);
    if (!name.trim()) return setError("What is it? Like “Spotify” or “Recharge”.");
    if (!paise) return setError("How much is it each month?");
    const dayNumber = day.trim() ? parseInt(day, 10) : null;
    if (dayNumber !== null && !(dayNumber >= 1 && dayNumber <= 31)) return setError("The day is a date of the month, 1 to 31.");
    const list = words
      .split(",")
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
    setError(null);
    try {
      if (thing) {
        await change.mutateAsync({ id: thing.id, name: name.trim(), amount_paise: paise, words: list, day: dayNumber, on });
      } else {
        await add.mutateAsync({ name: name.trim(), amount_paise: paise, words: list.length ? list : undefined, day: dayNumber });
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="mb-4 text-xl">
        {thing ? thing.name : "Add a monthly thing"}
      </Txt>
      <Field label="What it is" value={name} onChangeText={setName} placeholder="Spotify, Recharge, Netflix" autoFocus={!thing} />
      <Field label="Each month" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹" />
      <Field
        label="Words that spot it in an entry"
        value={words}
        onChangeText={setWords}
        placeholder={name.trim() ? `${name.trim().toLowerCase().split(/\s+/)[0]} (worked out from the name)` : "spotify"}
        autoCapitalize="none"
      />
      <Txt tone="muted" className="-mt-2 mb-3 text-xs leading-4">
        An entry with one of these words (like “spotify 119”) counts as this, not against the day. Separate them with
        commas.
      </Txt>
      <Field label="Day of the month (if you know)" value={day} onChangeText={setDay} keyboardType="number-pad" placeholder="Like 7" />
      {thing ? (
        <View className="mb-3 flex-row items-center justify-between rounded-2xl bg-surface px-4 py-3">
          <View className="flex-1 pr-3">
            <Txt weight="medium">Counted every month</Txt>
            <Txt tone="muted" className="text-xs">
              Off: kept here, but not set aside or kept off the days.
            </Txt>
          </View>
          <Switch value={on} onValueChange={setOn} />
        </View>
      ) : null}
      {error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button label="Save" onPress={() => void save()} loading={busy} />
      {thing ? (
        <Button
          label="Remove"
          variant="ghost"
          onPress={() => {
            onClose();
            confirmDelete("Remove this?", `${thing.name} · ${formatPaise(thing.amount_paise)} a month. Its entries count against their days again.`, () =>
              remove.mutate(thing.id),
            );
          }}
          className="mt-1"
        />
      ) : null}
    </ScrollView>
  );
}

export default function Monthly() {
  const { colors } = useTheme();
  const monthly = useMonthly();
  const [open, setOpen] = useState<MonthlyThing | "new" | null>(null);
  const data = monthly.data;

  if (!data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        {monthly.error ? (
          <Txt tone="muted" className="text-center">
            {monthly.error.message}
          </Txt>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  }

  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="px-5 pb-10 pt-2">
        <View className="rounded-3xl bg-surface p-5">
          <Txt tone="muted" className="text-sm">
            Every month
          </Txt>
          <Txt weight="bold" className="mt-1 text-4xl" style={{ letterSpacing: -1 }}>
            {formatPaise(data.total_paise)}
          </Txt>
          <Txt tone="muted" className="mt-1 text-sm leading-5">
            {data.left_paise > 0 ? `${formatPaise(data.left_paise)} still to pay this month, set aside from the budget. ` : ""}
            These never count against a day or the week.
          </Txt>
        </View>

        <MonthlyAsk />

        <GroupLabel>Your monthly things</GroupLabel>
        <Group>
          {data.items.map((t, i) => (
            <GroupItem
              key={t.id}
              first={i === 0}
              icon={Repeat}
              title={t.on ? t.name : `${t.name} (off)`}
              subtitle={[
                t.day ? `around the ${ordinal(t.day)}` : null,
                t.on ? (t.paid_paise > 0 ? `${formatPaise(t.paid_paise)} paid this month` : "not paid yet this month") : null,
                `spots “${t.words.join("”, “")}”`,
              ]
                .filter(Boolean)
                .join(" · ")}
              trailing={<Txt weight="semibold">{formatPaise(t.amount_paise)}</Txt>}
              onPress={() => setOpen(t)}
            />
          ))}
          <GroupItem
            first={data.items.length === 0}
            icon={Plus}
            title="Add a monthly thing"
            subtitle={data.items.length ? undefined : "A recharge, Spotify, YouTube Premium, Netflix, a gym"}
            onPress={() => setOpen("new")}
          />
        </Group>
      </ScrollView>
      <Sheet visible={open !== null} onClose={() => setOpen(null)}>
        {open !== null ? <ThingForm key={open === "new" ? "new" : open.id} thing={open === "new" ? null : open} onClose={() => setOpen(null)} /> : null}
      </Sheet>
    </View>
  );
}
