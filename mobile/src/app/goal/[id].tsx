// One savings goal: a ring for how far you've got, what a month it takes, money in and out, and
// what you've put towards it. Tap money in or out to change its amount, note or time, or delete it.
// Archiving takes a goal out of the list and the plan, and it can be brought back.
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Archive, ArchiveRestore, Minus, Pencil, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from "react-native";

import { Ring } from "@/components/charts";
import { GoalForm } from "@/components/goal-form";
import { Group, GroupItem, GroupLabel } from "@/components/group";
import { Button, Chip, Sheet, Txt } from "@/components/ui";
import { WhenSheet } from "@/components/when-sheet";
import { confirmDelete } from "@/lib/ask-sheet";
import { dateTimeLabel } from "@/lib/dates";
import { useArchiveGoal, useChangeDeposit, useDeleteDeposit } from "@/lib/edit-setup";
import { goalNote } from "@/lib/goals";
import { formatPaise, parseRupees } from "@/lib/money";
import { useDeleteGoal, useGoal, useGoalDeposit, useUpdateGoal } from "@/lib/queries";
import { fonts, useTheme } from "@/lib/theme";

type Deposit = { id: number; amount_paise: number; note: string | null; created_at: string };

/** Money in or out being changed: kept here, so it survives while the time is picked. */
type DepositDraft = { deposit: Deposit; direction: "in" | "out"; amount: string; note: string; at: string };

function rupeesText(paise: number): string {
  const abs = Math.abs(paise);
  return abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
}

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const goalId = Number(id);
  const { colors } = useTheme();
  const goal = useGoal(goalId);
  const deposit = useGoalDeposit();
  const update = useUpdateGoal();
  const remove = useDeleteGoal();
  const archive = useArchiveGoal();
  const changeDeposit = useChangeDeposit(goalId);
  const removeDeposit = useDeleteDeposit(goalId);
  const [moving, setMoving] = useState<"in" | "out" | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [round, setRound] = useState(0);
  const [draft, setDraft] = useState<DepositDraft | null>(null);
  // Which sheet shows for the money being changed: its own, or the time picker in its place.
  const [draftSheet, setDraftSheet] = useState<"deposit" | "when" | null>(null);
  const g = goal.data;

  if (!g) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        {goal.error ? <Txt tone="danger">{goal.error.message}</Txt> : <ActivityIndicator color={colors.muted} />}
      </View>
    );
  }

  async function move() {
    const rupees = parseInt(amount.replace(/\D/g, ""), 10);
    if (!(rupees > 0)) return;
    const ok = await deposit
      .mutateAsync({ id: goalId, amount_paise: (moving === "out" ? -1 : 1) * rupees * 100, note: note.trim() || undefined })
      .then(() => true)
      .catch(() => false);
    if (ok) {
      setMoving(null);
      setAmount("");
      setNote("");
    }
  }

  function openDeposit(d: Deposit) {
    changeDeposit.reset();
    removeDeposit.reset();
    setDraft({
      deposit: d,
      direction: d.amount_paise > 0 ? "in" : "out",
      amount: rupeesText(d.amount_paise),
      note: d.note ?? "",
      at: d.created_at,
    });
    setDraftSheet("deposit");
  }

  async function saveDeposit() {
    if (!draft) return;
    const paise = parseRupees(draft.amount);
    if (paise === null) return;
    const signed = (draft.direction === "out" ? -1 : 1) * paise;
    const d = draft.deposit;
    const patch = {
      ...(signed !== d.amount_paise ? { amount_paise: signed } : {}),
      ...((draft.note.trim() || null) !== d.note ? { note: draft.note.trim() || null } : {}),
      ...(draft.at !== d.created_at ? { created_at: draft.at } : {}),
    };
    if (Object.keys(patch).length === 0) {
      setDraftSheet(null);
      return;
    }
    const ok = await changeDeposit
      .mutateAsync({ id: d.id, ...patch })
      .then(() => true)
      .catch(() => false);
    if (ok) setDraftSheet(null);
  }

  function deleteDeposit(d: Deposit) {
    setDraftSheet(null);
    const what = d.amount_paise > 0 ? "put in" : "taken out";
    confirmDelete(
      `Delete the ${formatPaise(Math.abs(d.amount_paise))} ${what}?`,
      `What's saved towards ${g!.name} changes with it.`,
      () => removeDeposit.mutate(d.id),
    );
  }

  const draftValid = draft !== null && parseRupees(draft.amount) !== null;

  return (
    <View className="flex-1 bg-bg">
      <Stack.Screen options={{ title: g.name }} />
      <ScrollView contentContainerClassName="px-5 pb-12 pt-4">
        {g.archived ? (
          <View className="mb-4 rounded-3xl bg-surface p-4">
            <Txt weight="semibold" className="text-base">
              Archived
            </Txt>
            <Txt tone="muted" className="mt-1 text-sm leading-5">
              It isn&apos;t in your goals list or your saving plan. Bring it back to save towards it again.
            </Txt>
            <Button
              label="Bring it back"
              icon={ArchiveRestore}
              variant="secondary"
              onPress={() => archive.mutate({ id: goalId, archived: false })}
              loading={archive.isPending}
              className="mt-3"
            />
          </View>
        ) : null}
        <View className="items-center">
          <Ring ratio={g.progress}>
            <Txt tone="muted" className="text-xs">
              Saved
            </Txt>
            <Txt weight="bold" className="mt-0.5 text-3xl" style={{ letterSpacing: -0.6 }}>
              {formatPaise(g.saved_paise)}
            </Txt>
            <Txt tone="muted" className="mt-0.5 text-xs">
              of {formatPaise(g.target_paise)}
            </Txt>
          </Ring>
          <Txt tone={g.done ? "accent" : "fg"} weight="medium" className="mt-4 text-center text-base">
            {goalNote(g)}
          </Txt>
          {g.saved_this_month_paise > 0 && !g.done ? (
            <Txt tone="muted" className="mt-1 text-sm">
              {formatPaise(g.saved_this_month_paise)} put in this month
            </Txt>
          ) : null}
        </View>

        <View className="mt-6 flex-row gap-3">
          <Button label="Add money" icon={Plus} onPress={() => setMoving("in")} className="flex-1" />
          <Button
            label="Take out"
            icon={Minus}
            variant="secondary"
            onPress={() => setMoving("out")}
            disabled={g.saved_paise === 0}
            className="flex-1"
          />
        </View>

        {g.deposits?.length ? (
          <>
            <GroupLabel>Money in and out</GroupLabel>
            <Group>
              {g.deposits.map((d, i) => (
                <GroupItem
                  key={d.id}
                  first={i === 0}
                  title={d.note ?? (d.amount_paise > 0 ? "Put in" : "Taken out")}
                  subtitle={dateTimeLabel(d.created_at)}
                  onPress={() => openDeposit(d)}
                  trailing={
                    <Txt weight="semibold" tone={d.amount_paise > 0 ? "accent" : "fg"}>
                      {d.amount_paise > 0 ? "+" : "−"}
                      {formatPaise(Math.abs(d.amount_paise))}
                    </Txt>
                  }
                />
              ))}
            </Group>
            {removeDeposit.error ? (
              <Txt tone="danger" className="mt-2 text-sm">
                {removeDeposit.error.message}
              </Txt>
            ) : null}
          </>
        ) : null}

        <GroupLabel>Goal</GroupLabel>
        <Group>
          <GroupItem
            first
            icon={Pencil}
            title="Change the goal"
            subtitle="Name, amount or date"
            onPress={() => {
              setRound((r) => r + 1);
              setEditing(true);
            }}
          />
          {g.archived ? null : (
            <GroupItem
              icon={Archive}
              title="Archive goal"
              subtitle="Out of your list and plan; the money stays"
              onPress={() => archive.mutate({ id: goalId, archived: true })}
            />
          )}
          <GroupItem
            icon={Trash2}
            title="Delete goal"
            danger
            onPress={() =>
              confirmDelete(`Delete “${g.name}”?`, "The goal and its history go. Your entries aren't touched.", () =>
                void remove.mutateAsync(goalId).then(() => router.back()),
              )
            }
          />
        </Group>
        {archive.error ? (
          <Txt tone="danger" className="mt-2 text-sm">
            {archive.error.message}
          </Txt>
        ) : null}
      </ScrollView>

      <Sheet visible={moving !== null} onClose={() => setMoving(null)}>
        <Txt weight="semibold" className="text-xl">
          {moving === "out" ? "Take money out" : `Put money towards ${g.name}`}
        </Txt>
        <View className="mt-4 h-14 flex-row items-center rounded-2xl bg-surface px-4">
          <Txt weight="semibold" className="text-2xl">
            ₹
          </Txt>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="number-pad"
            autoFocus
            placeholder="0"
            placeholderTextColor={colors.faint}
            className="ml-1 flex-1 text-2xl text-fg"
            style={{ fontFamily: fonts.semibold }}
          />
        </View>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="Note (optional)"
          placeholderTextColor={colors.faint}
          className="mt-3 h-12 rounded-2xl bg-surface px-4 text-base text-fg"
          style={{ fontFamily: fonts.regular }}
        />
        {deposit.error ? (
          <Txt tone="danger" className="mt-3 text-sm">
            {deposit.error.message}
          </Txt>
        ) : null}
        <Button
          label={moving === "out" ? "Take out" : "Add"}
          onPress={() => void move()}
          loading={deposit.isPending}
          disabled={!(parseInt(amount.replace(/\D/g, ""), 10) > 0)}
          className="mt-5"
        />
      </Sheet>

      <Sheet visible={draftSheet === "deposit"} onClose={() => setDraftSheet(null)}>
        {draft ? (
          <>
            <Txt weight="semibold" className="text-xl">
              Change this money
            </Txt>
            <View className="mt-4 flex-row">
              <Chip label="Put in" selected={draft.direction === "in"} onPress={() => setDraft({ ...draft, direction: "in" })} />
              <Chip
                label="Taken out"
                selected={draft.direction === "out"}
                onPress={() => setDraft({ ...draft, direction: "out" })}
              />
            </View>
            <View className="mt-2 h-14 flex-row items-center rounded-2xl bg-surface px-4">
              <Txt weight="semibold" className="text-2xl">
                ₹
              </Txt>
              <TextInput
                value={draft.amount}
                onChangeText={(text) => setDraft({ ...draft, amount: text })}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={colors.faint}
                accessibilityLabel="Amount"
                className="ml-1 flex-1 text-2xl text-fg"
                style={{ fontFamily: fonts.semibold }}
              />
            </View>
            <TextInput
              value={draft.note}
              onChangeText={(text) => setDraft({ ...draft, note: text })}
              placeholder="Note (optional)"
              placeholderTextColor={colors.faint}
              maxLength={120}
              className="mt-3 h-12 rounded-2xl bg-surface px-4 text-base text-fg"
              style={{ fontFamily: fonts.regular }}
            />
            <Pressable
              onPress={() => setDraftSheet("when")}
              accessibilityRole="button"
              className="mt-3 h-12 flex-row items-center justify-between rounded-2xl bg-surface px-4 active:opacity-70"
            >
              <Txt className="text-base">{dateTimeLabel(draft.at)}</Txt>
              <Txt weight="medium" tone="accent" className="text-sm">
                Change
              </Txt>
            </Pressable>
            {changeDeposit.error ? (
              <Txt tone="danger" className="mt-3 text-sm">
                {changeDeposit.error.message}
              </Txt>
            ) : null}
            <Button
              label="Save"
              onPress={() => void saveDeposit()}
              loading={changeDeposit.isPending}
              disabled={!draftValid}
              className="mt-5"
            />
            <Button label="Delete" variant="danger" onPress={() => deleteDeposit(draft.deposit)} className="mt-1" />
          </>
        ) : null}
      </Sheet>
      <WhenSheet
        visible={draftSheet === "when"}
        value={draft?.at ?? new Date().toISOString()}
        title="When was it?"
        onClose={() => setDraftSheet("deposit")}
        onPick={(iso) => setDraft((current) => (current ? { ...current, at: iso } : current))}
      />

      <GoalForm
        key={round}
        visible={editing}
        title="Change the goal"
        initial={{ name: g.name, target_paise: g.target_paise, due_on: g.due_on }}
        saving={update.isPending}
        error={update.error?.message ?? null}
        onClose={() => setEditing(false)}
        onSave={(next) => void update.mutateAsync({ id: goalId, ...next }).then(() => setEditing(false))}
      />
    </View>
  );
}
