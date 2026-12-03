// One trip's budget: what's left of it, every part with its limit against what's been paid and
// spent, and the things Finlyt still has to be told (asked here with answers to tap, never
// guessed). Tap a part to change it (what it is, its day, its name, its limit); tap an entry to
// say which part it belongs to; the pencil changes the trip itself (components/trip-edit.tsx).
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Pencil, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { Meter } from "@/components/charts";
import { DayChips } from "@/components/day-picker";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { AmountStepper } from "@/components/steppers";
import { TripSheet } from "@/components/trip-edit";
import { Button, Chip, Field, IconButton, Sheet, Txt } from "@/components/ui";
import { askSheet, confirmDelete } from "@/lib/ask-sheet";
import { isoDate, moveToDay, whenLabel } from "@/lib/dates";
import { type TripItemEdit, useEditTripItem } from "@/lib/edit-setup";
import { formatPaise } from "@/lib/money";
import {
  useAddTripItem,
  useDeleteTrip,
  useDeleteTripItem,
  useLogTripPaid,
  useMeta,
  useSetExpenseTrip,
  useTrip,
  useUpdateTripItem,
} from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import { groupItems, itemNote, KIND_LABELS, KINDS, tripDates, tripDay, tripDays } from "@/lib/trips";
import type { Trip, TripEntry, TripItem, TripKind, TripQuestion } from "@/lib/types";

/** Change one part: what it is, its day, its name, its limit, what's already paid, or mark it sorted. */
function ItemSheet({ trip, item, onClose }: { trip: Trip; item: TripItem; onClose: () => void }) {
  const update = useEditTripItem(trip.id);
  const remove = useDeleteTripItem(trip.id);
  const [kind, setKind] = useState(item.kind);
  const [day, setDay] = useState(item.day);
  const [label, setLabel] = useState(item.label);
  const [status, setStatus] = useState(item.status);
  const [limit, setLimit] = useState(item.limit_paise);
  const [paid, setPaid] = useState(item.paid_paise);
  const error = update.error?.message ?? remove.error?.message ?? null;

  function pickKind(next: TripKind) {
    // A name that was just the old kind's follows the new kind; one you wrote stays.
    if (label.trim() === KIND_LABELS[kind]) setLabel(KIND_LABELS[next]);
    setKind(next);
  }

  async function save() {
    const name = label.trim() || KIND_LABELS[kind];
    const change: TripItemEdit = {
      ...(kind !== item.kind ? { kind } : {}),
      ...(day !== item.day ? { day } : {}),
      ...(name !== item.label ? { label: name } : {}),
      status,
      ...(status === "to_spend" && (limit !== item.limit_paise || item.status === "sorted") ? { limit_paise: limit } : {}),
      ...(status === "to_spend" && paid !== item.paid_paise ? { paid_paise: paid } : {}),
    };
    const done = await update.mutateAsync({ itemId: item.id, change }).catch(() => null);
    if (done) onClose();
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <Txt weight="semibold" className="mb-3 text-lg">
        {item.label}
      </Txt>
      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        What is it?
      </Txt>
      <View className="flex-row flex-wrap">
        {KINDS.map((k) => (
          <Chip key={k} label={KIND_LABELS[k]} selected={kind === k} onPress={() => pickKind(k)} />
        ))}
      </View>
      <Txt weight="medium" tone="muted" className="mb-2 mt-2 text-sm">
        Which day?
      </Txt>
      <View className="flex-row flex-wrap">
        <Chip label="The whole trip" selected={day === null} onPress={() => setDay(null)} />
        {tripDays(trip.starts_on, trip.ends_on).map((d) => (
          <Chip key={d} label={tripDay(d)} selected={day === d} onPress={() => setDay(d)} />
        ))}
      </View>
      <Field
        label="Name"
        value={label}
        onChangeText={setLabel}
        placeholder={KIND_LABELS[kind]}
        maxLength={80}
        className="mt-2"
      />
      <View className="flex-row">
        <Chip label="I pay for this" selected={status === "to_spend"} onPress={() => setStatus("to_spend")} />
        <Chip label="Sorted, nothing to pay" selected={status === "sorted"} onPress={() => setStatus("sorted")} />
      </View>
      {status === "to_spend" ? (
        <>
          <AmountStepper label="Limit" hint="your share" paise={limit} min={0} step={5000} exact onChange={setLimit} />
          <AmountStepper label="Already paid" hint="an advance, a booking" paise={paid} min={0} step={10000} exact onChange={setPaid} />
        </>
      ) : null}
      {error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button label="Save" onPress={() => void save()} loading={update.isPending} className="mt-4" />
      {trip.items.length > 1 ? (
        <Button
          label="Remove this part"
          variant="danger"
          onPress={() =>
            void remove
              .mutateAsync(item.id)
              .then(onClose)
              .catch(() => undefined)
          }
          loading={remove.isPending}
          className="mt-1"
        />
      ) : null}
    </ScrollView>
  );
}

/** Add a part Finlyt wasn't told about: what it is, which day, and its limit. */
function AddSheet({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const add = useAddTripItem(trip.id);
  const [kind, setKind] = useState<TripKind | null>(null);
  const [day, setDay] = useState<string | null | undefined>(undefined);
  const [label, setLabel] = useState("");
  const [status, setStatus] = useState<"to_spend" | "sorted">("to_spend");
  const [limit, setLimit] = useState(0);
  const ready = kind !== null && day !== undefined && (status === "sorted" || limit > 0);

  async function save() {
    if (kind === null || day === undefined) return;
    const done = await add
      .mutateAsync({
        kind,
        day,
        label: label.trim() || KIND_LABELS[kind],
        status,
        limit_paise: status === "sorted" ? 0 : limit,
        paid_paise: 0,
        paid_logged: null,
        estimate: false,
      })
      .catch(() => null);
    if (done) onClose();
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled">
      <Txt weight="semibold" className="mb-3 text-lg">
        Add a part
      </Txt>
      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        What is it?
      </Txt>
      <View className="flex-row flex-wrap">
        {KINDS.map((k) => (
          <Chip key={k} label={KIND_LABELS[k]} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>
      <Txt weight="medium" tone="muted" className="mb-2 mt-2 text-sm">
        Which day?
      </Txt>
      <View className="flex-row flex-wrap">
        <Chip label="The whole trip" selected={day === null} onPress={() => setDay(null)} />
        {tripDays(trip.starts_on, trip.ends_on).map((d) => (
          <Chip key={d} label={tripDay(d)} selected={day === d} onPress={() => setDay(d)} />
        ))}
      </View>
      <Field label="Name (optional)" value={label} onChangeText={setLabel} placeholder={kind ? KIND_LABELS[kind] : "e.g. Water sports"} maxLength={80} className="mt-2" />
      <View className="flex-row">
        <Chip label="I pay for this" selected={status === "to_spend"} onPress={() => setStatus("to_spend")} />
        <Chip label="Sorted, nothing to pay" selected={status === "sorted"} onPress={() => setStatus("sorted")} />
      </View>
      {status === "to_spend" ? (
        <AmountStepper label="Limit" hint="your share" paise={limit} min={0} step={5000} exact onChange={setLimit} />
      ) : null}
      {add.error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {add.error.message}
        </Txt>
      ) : null}
      <Button label="Add" onPress={() => void save()} disabled={!ready} loading={add.isPending} className="mt-4" />
    </ScrollView>
  );
}

/** Log what was paid ahead as an entry: which account it left, and on which day. */
function LogPaidSheet({ trip, item, onClose }: { trip: Trip; item: TripItem; onClose: () => void }) {
  const meta = useMeta();
  const log = useLogTripPaid(trip.id);
  const accounts = meta.data?.accounts ?? [];
  const [accountId, setAccountId] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);

  async function save() {
    if (accountId === null || day === null) return;
    const done = await log
      .mutateAsync({ itemId: item.id, accountId, occurredAt: moveToDay(new Date().toISOString(), day) })
      .catch(() => null);
    if (done) onClose();
  }

  return (
    <>
      <Txt weight="semibold" className="text-lg">
        Log the {formatPaise(item.paid_paise)} you paid
      </Txt>
      <Txt tone="muted" className="mb-4 text-sm leading-5">
        For {item.label.toLowerCase()}. It becomes an entry, counted in the month you paid it, and isn&apos;t counted twice in the
        trip.
      </Txt>
      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        Paid from
      </Txt>
      <View className="flex-row flex-wrap">
        {accounts.map((a) => (
          <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
        ))}
      </View>
      <Txt weight="medium" tone="muted" className="mb-2 mt-2 text-sm">
        On which day?
      </Txt>
      <DayChips value={day ?? ""} onPick={setDay} />
      {log.error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {log.error.message}
        </Txt>
      ) : null}
      <Button label="Log it" onPress={() => void save()} disabled={accountId === null || day === null} loading={log.isPending} className="mt-5" />
    </>
  );
}

type Open = { kind: "item"; item: TripItem } | { kind: "paid"; item: TripItem } | { kind: "add" } | { kind: "trip" } | null;

export default function TripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tripId = Number(id);
  const { colors } = useTheme();
  const query = useTrip(tripId);
  const update = useUpdateTripItem(tripId);
  const setTrip = useSetExpenseTrip();
  const remove = useDeleteTrip();
  const [open, setOpen] = useState<Open>(null);
  const [round, setRound] = useState(0);
  const trip = query.data;

  function show(next: Open) {
    setRound((r) => r + 1);
    setOpen(next);
  }

  if (!trip) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        <Stack.Screen options={{ title: "Trip" }} />
        {query.isError ? <Txt tone="danger">{query.error.message}</Txt> : <ActivityIndicator color={colors.muted} />}
      </View>
    );
  }

  const byId = new Map(trip.items.map((i) => [i.id, i]));
  const used = trip.paid_paise + trip.spent_paise;

  /** Which part an entry belongs to: every part of its day and of the whole trip, to tap. */
  function place(entry: TripEntry) {
    const day = isoDate(new Date(entry.occurred_at));
    const parts = trip!.items.filter((i) => i.day === null || i.day === day);
    askSheet({
      title: `${entry.description} · ${formatPaise(entry.my_share_paise)}`,
      message: "Which part of the trip was it?",
      actions: [
        ...parts
          .filter((i) => i.id !== entry.trip_item_id)
          .map((i) => ({
            label: i.label,
            onPress: () => setTrip.mutate({ expenseId: entry.id, tripId: trip!.id, itemId: i.id }),
          })),
        { label: "Something else on the trip", onPress: () => setTrip.mutate({ expenseId: entry.id, tripId: trip!.id, itemId: null }) },
        { label: "Not the trip", onPress: () => setTrip.mutate({ expenseId: entry.id, tripId: null, itemId: null }) },
      ],
    });
  }

  function answers(q: TripQuestion) {
    const item = byId.get(q.item_id);
    if (!item) return null;
    if (q.kind === "paid_logged") {
      return (
        <>
          <Chip label="Yes, it's logged" selected={false} onPress={() => update.mutate({ itemId: item.id, change: { paid_logged: true } })} />
          <Chip label="No, log it now" selected={false} onPress={() => show({ kind: "paid", item })} />
        </>
      );
    }
    if (q.kind === "estimate") {
      return (
        <>
          <Chip label="That's right" selected={false} onPress={() => update.mutate({ itemId: item.id, change: { estimate: false } })} />
          <Chip label="Change it" selected={false} onPress={() => show({ kind: "item", item })} />
        </>
      );
    }
    return <Chip label="Set a limit" selected={false} onPress={() => show({ kind: "item", item })} />;
  }

  return (
    <View className="flex-1 bg-bg">
      <Stack.Screen
        options={{
          title: trip.name,
          headerRight: () => (
            <View className="flex-row">
              <IconButton icon={Pencil} label="Change the trip" tone="muted" onPress={() => show({ kind: "trip" })} />
              <IconButton
                icon={Trash2}
                label="Delete trip"
                tone="muted"
                onPress={() =>
                  confirmDelete(`Delete ${trip.name}?`, "Its entries stay, as ordinary entries.", () =>
                    remove.mutate(trip.id, { onSuccess: () => router.back() }),
                  )
                }
              />
            </View>
          ),
        }}
      />
      <ScrollView contentContainerClassName="px-5 pb-12 pt-2">
        <Txt tone="muted" className="text-sm">
          {tripDates(trip.starts_on, trip.ends_on)}
          {trip.place ? ` · ${trip.place}` : ""} · {trip.people} {trip.people === 1 ? "person" : "people"}
        </Txt>
        {trip.notes ? (
          <Txt tone="muted" className="mt-1 text-sm leading-5">
            {trip.notes}
          </Txt>
        ) : null}
        <Txt weight="bold" tone={trip.left_paise < 0 ? "danger" : "fg"} className="mt-1 text-4xl">
          {formatPaise(Math.abs(trip.left_paise))}
          <Txt tone="muted" className="text-base">
            {" "}
            {trip.left_paise < 0 ? "over" : trip.state === "done" ? "not spent" : "left"}
          </Txt>
        </Txt>
        <View className="mt-3">
          <Meter ratio={trip.limit_paise > 0 ? used / trip.limit_paise : 0} />
        </View>
        <Txt tone="muted" className="mt-2 text-sm leading-5">
          {formatPaise(trip.limit_paise)} in all, your share
          {trip.paid_paise > 0 ? ` · ${formatPaise(trip.paid_paise)} paid ahead` : ""}
          {trip.spent_paise > 0 ? ` · ${formatPaise(trip.spent_paise)} spent` : ""}
          {trip.other_spent_paise > 0 ? ` (${formatPaise(trip.other_spent_paise)} outside the parts)` : ""}
        </Txt>

        {trip.questions.length > 0 ? (
          <>
            <GroupLabel className="mt-6">Finlyt needs to know</GroupLabel>
            <View className="gap-3">
              {trip.questions.map((q) => (
                <View key={`${q.item_id}-${q.kind}`} className="rounded-3xl bg-surface p-4">
                  <Txt className="text-base leading-6">{q.text}</Txt>
                  <View className="mt-3 flex-row flex-wrap">{answers(q)}</View>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {groupItems(trip.items).map((group) => (
          <View key={group.day ?? "trip"}>
            <GroupLabel className="mt-6">{group.day ? tripDay(group.day) : "The whole trip"}</GroupLabel>
            <Group>
              {group.items.map((item, i) => (
                <GroupItem
                  key={item.id}
                  first={i === 0}
                  title={item.label}
                  subtitle={itemNote(item)}
                  onPress={() => show({ kind: "item", item })}
                  trailing={
                    item.status === "to_spend" ? (
                      <Txt weight="semibold" tone={item.left_paise < 0 ? "danger" : "fg"}>
                        {formatPaise(item.limit_paise)}
                      </Txt>
                    ) : null
                  }
                />
              ))}
            </Group>
          </View>
        ))}
        <Button label="Add a part" icon={Plus} variant="secondary" onPress={() => show({ kind: "add" })} className="mt-4" />

        {trip.entries.length > 0 ? (
          <>
            <GroupLabel className="mt-6">Entries on this trip</GroupLabel>
            <Group>
              {trip.entries.map((e, i) => (
                <GroupItem
                  key={e.id}
                  first={i === 0}
                  title={e.description}
                  subtitle={`${e.trip_prepaid ? "Paid ahead" : (byId.get(e.trip_item_id ?? -1)?.label ?? "Outside the parts")} · ${whenLabel(e.occurred_at)}`}
                  onPress={e.trip_prepaid ? undefined : () => place(e)}
                  trailing={<Txt weight="semibold">{formatPaise(e.my_share_paise)}</Txt>}
                />
              ))}
            </Group>
          </>
        ) : null}

        {trip.other_entries.length > 0 ? (
          <>
            <GroupLabel className="mt-6">Other entries on these days</GroupLabel>
            <Txt tone="muted" className="mb-2 ml-1 text-sm leading-5">
              Not counted in the trip. Tap one if it was part of it.
            </Txt>
            <Group>
              {trip.other_entries.map((e, i) => (
                <GroupItem
                  key={e.id}
                  first={i === 0}
                  title={e.description}
                  subtitle={whenLabel(e.occurred_at)}
                  onPress={() => place(e)}
                  trailing={<Txt weight="semibold">{formatPaise(e.my_share_paise)}</Txt>}
                />
              ))}
            </Group>
          </>
        ) : null}

        {setTrip.error || update.error ? (
          <Txt tone="danger" className="mt-3 text-sm">
            {(setTrip.error ?? update.error)?.message}
          </Txt>
        ) : null}
        <Pressable onPress={() => router.push("/trip/chat")} hitSlop={10} className="mt-6 self-center">
          <Txt tone="muted" className="text-sm">
            Plan another trip
          </Txt>
        </Pressable>
      </ScrollView>

      <Sheet visible={open !== null} onClose={() => setOpen(null)}>
        {open?.kind === "item" ? <ItemSheet key={round} trip={trip} item={open.item} onClose={() => setOpen(null)} /> : null}
        {open?.kind === "paid" ? <LogPaidSheet key={round} trip={trip} item={open.item} onClose={() => setOpen(null)} /> : null}
        {open?.kind === "add" ? <AddSheet key={round} trip={trip} onClose={() => setOpen(null)} /> : null}
        {open?.kind === "trip" ? <TripSheet key={round} trip={trip} onClose={() => setOpen(null)} /> : null}
      </Sheet>
    </View>
  );
}
