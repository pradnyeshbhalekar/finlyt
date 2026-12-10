// Money saved: a running count. It starts from what you say you already have; after that Finlyt
// asks, once each month is over, what went to savings from it, and you can add or take out
// money here any time. Every line can be changed or removed.
import { ArrowDownToLine, ArrowUpFromLine, CalendarCheck, Flag } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, View } from "react-native";

import { Coin } from "@/components/brand";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { RupeeBox, SavingsAsk } from "@/components/savings-ask";
import { Button, Field, Sheet, Txt } from "@/components/ui";
import { shortDay } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { useChangeSavingsEntry, useDeleteSavingsEntry, useMoveSavings, useSavings, useStartSavings } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { SavingsEntry } from "@/lib/types";

const ICON = { start: Flag, month: CalendarCheck, add: ArrowDownToLine, take_out: ArrowUpFromLine };

export default function SavingsScreen() {
  const { colors } = useTheme();
  const savings = useSavings();
  const start = useStartSavings();
  const move = useMoveSavings();
  const change = useChangeSavingsEntry();
  const remove = useDeleteSavingsEntry();
  // The sheet: adding, taking out, or one line being changed.
  const [moving, setMoving] = useState<"add" | "take_out" | null>(null);
  const [open, setOpen] = useState<SavingsEntry | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [had, setHad] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fail = (e: unknown) => setError((e as Error).message);

  if (savings.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  if (savings.error || !savings.data) {
    return (
      <View className="flex-1 bg-bg px-5 pt-6">
        <Txt tone="muted">Counting your savings needs the latest Finlyt server. {savings.error?.message ?? ""}</Txt>
      </View>
    );
  }
  const data = savings.data;
  const rupees = parseInt(amount, 10);

  if (!data.started) {
    return (
      <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-6 pb-12 pt-8" keyboardShouldPersistTaps="handled">
        <Coin size={56} variant="bare" mood="happy" />
        <Txt weight="bold" className="mt-5 text-2xl">
          How much have you saved so far?
        </Txt>
        <Txt tone="muted" className="mt-2 text-base leading-6">
          Everything you&apos;ve put away, wherever it is. Finlyt counts from there: when a month is over it asks what
          went to savings from it, and you can add or take out money any time. Put 0 if you&apos;re starting now.
        </Txt>
        <RupeeBox value={had} onChange={setHad} label="Money saved so far" />
        {error ? (
          <Txt tone="danger" className="mt-2 text-sm">
            {error}
          </Txt>
        ) : null}
        <Button
          label="Start counting"
          onPress={() => start.mutate((parseInt(had, 10) || 0) * 100, { onError: fail })}
          loading={start.isPending}
          disabled={had === ""}
          className="mt-4"
        />
      </ScrollView>
    );
  }

  function openMove(kind: "add" | "take_out") {
    setAmount("");
    setNote("");
    setError(null);
    setMoving(kind);
  }

  function openEntry(e: SavingsEntry) {
    setAmount(String(Math.round(Math.abs(e.amount_paise) / 100)));
    setNote(e.note ?? "");
    setError(null);
    setOpen(e);
  }

  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        contentContainerClassName="px-5 pb-12 pt-4"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={savings.isRefetching} onRefresh={() => void savings.refetch()} />}
      >
        <Txt tone="muted" className="text-sm">
          Saved in total
        </Txt>
        <Txt weight="bold" className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
          {formatPaise(data.total_paise)}
        </Txt>
        <Txt tone="muted" className="text-sm">
          What you told Finlyt you have, plus what you said each month saved.
        </Txt>

        <SavingsAsk later={false} />

        <View className="mt-5 flex-row gap-3">
          <View className="flex-1">
            <Button label="Add money" icon={ArrowDownToLine} onPress={() => openMove("add")} />
          </View>
          <View className="flex-1">
            <Button label="Take out" icon={ArrowUpFromLine} variant="secondary" onPress={() => openMove("take_out")} />
          </View>
        </View>

        <GroupLabel>History</GroupLabel>
        <Group>
          {data.entries.map((e, i) => (
            <GroupItem
              key={e.id}
              first={i === 0}
              icon={ICON[e.kind]}
              title={e.label}
              subtitle={[shortDay(e.day), e.note].filter(Boolean).join(" · ")}
              trailing={
                <Txt weight="semibold" tone={e.amount_paise < 0 ? "danger" : "fg"}>
                  {e.amount_paise < 0 ? "−" : e.kind === "start" ? "" : "+"}
                  {formatPaise(Math.abs(e.amount_paise))}
                </Txt>
              }
              onPress={() => openEntry(e)}
            />
          ))}
        </Group>
      </ScrollView>

      <Sheet visible={moving !== null} onClose={() => setMoving(null)}>
        <Txt weight="semibold" className="text-xl">
          {moving === "take_out" ? "Take out of savings" : "Add to savings"}
        </Txt>
        {moving ? <RupeeBox value={amount} onChange={setAmount} label="Amount" /> : null}
        <Field value={note} onChangeText={setNote} placeholder="A note, if you like" maxLength={200} className="mt-3" />
        {error ? (
          <Txt tone="danger" className="mt-2 text-sm">
            {error}
          </Txt>
        ) : null}
        <Button
          label={moving === "take_out" ? "Take it out" : "Add it"}
          loading={move.isPending}
          disabled={!(rupees > 0)}
          onPress={() =>
            move.mutate(
              { amount_paise: rupees * 100 * (moving === "take_out" ? -1 : 1), note: note.trim() || undefined },
              { onSuccess: () => setMoving(null), onError: fail },
            )
          }
          className="mt-4"
        />
      </Sheet>

      <Sheet visible={open !== null} onClose={() => setOpen(null)}>
        {open ? (
          <>
            <Txt weight="semibold" className="text-xl">
              {open.kind === "start" ? "What you already had" : open.label}
            </Txt>
            <RupeeBox value={amount} onChange={setAmount} label="Amount" autoFocus={false} />
            {open.kind === "add" || open.kind === "take_out" ? (
              <Field value={note} onChangeText={setNote} placeholder="A note, if you like" maxLength={200} className="mt-3" />
            ) : null}
            {error ? (
              <Txt tone="danger" className="mt-2 text-sm">
                {error}
              </Txt>
            ) : null}
            <Button
              label="Save"
              loading={change.isPending}
              disabled={amount === ""}
              onPress={() =>
                change.mutate(
                  { id: open.id, amount_paise: (rupees || 0) * 100, ...(open.kind === "add" || open.kind === "take_out" ? { note: note.trim() || null } : {}) },
                  { onSuccess: () => setOpen(null), onError: fail },
                )
              }
              className="mt-4"
            />
            {open.kind !== "start" ? (
              <Button
                label={open.kind === "month" ? "Remove, and ask me again" : "Remove"}
                variant="danger"
                loading={remove.isPending}
                onPress={() => remove.mutate(open.id, { onSuccess: () => setOpen(null), onError: fail })}
                className="mt-1"
              />
            ) : null}
          </>
        ) : null}
      </Sheet>
    </View>
  );
}
