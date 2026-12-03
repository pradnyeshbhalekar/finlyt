// Fix anything about a saved entry: when it was, what it was for, its category, how it was paid
// and how much, who owes you part of it, and the note. Opened by the pencil on an entry's sheet.
// A payment matched to a bank payment keeps its amount (and the entry keeps the bank's date and
// time), and once someone has paid part of their share back the split is locked until that
// payback is changed or deleted.
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Plus, X } from "lucide-react-native";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { categoryIcon } from "@/components/category-icon";
import { KeyboardAware } from "@/components/keyboard";
import { Button, Chip, Field, Icon, Row, SectionLabel, Txt } from "@/components/ui";
import { WhenSheet } from "@/components/when-sheet";
import { dateTimeLabel } from "@/lib/dates";
import { formatPaise, parseRupees } from "@/lib/money";
import { useExpense, useMeta, useUpdateExpense } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { Account, Category, Expense } from "@/lib/types";

type Owe = { name: string; amount: string };
type Pay = { account_id: number; amount: string; bank_txn_id: number | null };

/** 45000 → "450", 45050 → "450.50" (what goes in the amount box). */
function rupeeInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

export default function EditExpense() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const expense = useExpense(Number(id));
  const meta = useMeta();

  if (!expense.data || !meta.data) {
    return (
      <View className="flex-1 items-center justify-center bg-bg px-8">
        {expense.error ? (
          <Txt tone="muted" className="text-center">
            {expense.error.message}
          </Txt>
        ) : (
          <ActivityIndicator color={colors.muted} />
        )}
      </View>
    );
  }
  // The form seeds itself from the entry once it's loaded.
  return <Form entry={expense.data} accounts={meta.data.accounts} categories={meta.data.categories} />;
}

function Form({ entry, accounts, categories }: { entry: Expense; accounts: Account[]; categories: Category[] }) {
  const update = useUpdateExpense();
  // A payment matched to a bank payment keeps its amount and account; the others can change.
  const linked = entry.payments.some((p) => p.bank_txn_id);
  // Once a friend has paid some of their share back, who owes what can't change any more.
  const locked = entry.dues.some((d) => d.settled_paise > 0 || d.status !== "open");
  const before = entry.dues.map((d) => ({ name: d.person_name, amount: rupeeInput(d.amount_paise) }));
  const [owes, setOwes] = useState<Owe[]>(before);

  const paidBefore = entry.payments.map((p) => ({
    account_id: p.account_id,
    amount: rupeeInput(p.amount_paise),
    bank_txn_id: p.bank_txn_id,
  }));
  const [pays, setPays] = useState<Pay[]>(paidBefore);
  const [occurredAt, setOccurredAt] = useState(entry.occurred_at);
  const [pickingWhen, setPickingWhen] = useState(false);
  const [description, setDescription] = useState(entry.description);
  const [categoryId, setCategoryId] = useState<number | null>(entry.category_id);
  const [note, setNote] = useState(entry.note_raw ?? "");
  const [error, setError] = useState<string | null>(null);
  const cash = accounts.find((a) => a.kind === "cash");
  const accountName = (id: number) => accounts.find((a) => a.id === id)?.name ?? "Account";
  const setPay = (i: number, change: Partial<Pay>) => setPays(pays.map((p, j) => (j === i ? { ...p, ...change } : p)));

  async function save() {
    if (!description.trim()) {
      setError("What was it for?");
      return;
    }
    const patch: Parameters<typeof update.mutateAsync>[0] = {
      id: entry.id,
      description: description.trim(),
      category_id: categoryId,
    };
    if (occurredAt !== entry.occurred_at) patch.occurred_at = occurredAt;
    if (note.trim() !== (entry.note_raw ?? "").trim()) patch.note_raw = note.trim() || null;

    const payments = pays.map((p) => ({ account_id: p.account_id, amount_paise: parseRupees(p.amount) ?? 0, bank_txn_id: p.bank_txn_id }));
    if (payments.some((p) => !p.amount_paise)) {
      setError(payments.length === 1 ? "Enter the amount you paid." : "Each payment needs an amount.");
      return;
    }
    const total = payments.reduce((sum, p) => sum + p.amount_paise, 0);
    const dues: { person_name: string; amount_paise: number }[] = [];
    for (const owe of owes) {
      if (!owe.name.trim() && !owe.amount.trim()) continue;
      const paise = parseRupees(owe.amount);
      if (!owe.name.trim() || !paise) {
        setError("Each person who owes you needs a name and an amount.");
        return;
      }
      dues.push({ person_name: owe.name.trim(), amount_paise: paise });
    }
    const owed = dues.reduce((sum, d) => sum + d.amount_paise, 0);
    if (owed > total) {
      setError(`Friends can't owe you more than the ${formatPaise(total)} you paid.`);
      return;
    }
    const changedSplit =
      dues.length !== before.length ||
      dues.some((d, i) => d.person_name !== before[i].name || d.amount_paise !== parseRupees(before[i].amount));
    if (changedSplit && !locked) patch.dues = dues;
    const changedPayments =
      payments.length !== paidBefore.length ||
      payments.some(
        (p, i) =>
          p.account_id !== paidBefore[i].account_id ||
          p.amount_paise !== parseRupees(paidBefore[i].amount) ||
          p.bank_txn_id !== paidBefore[i].bank_txn_id,
      );
    if (changedPayments) patch.payments = payments;
    setError(null);
    try {
      await update.mutateAsync(patch);
      router.back();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <View className="flex-1 bg-bg">
      <ScrollView className="flex-1" contentContainerClassName="px-5 pb-8 pt-2" keyboardShouldPersistTaps="handled">
        <Field label="What for?" value={description} onChangeText={setDescription} placeholder="Lunch with Rahul" maxLength={200} />

        <SectionLabel className="mb-1 mt-1">When</SectionLabel>
        <View className="-mx-3 mb-1">
          <Row
            title={dateTimeLabel(occurredAt)}
            subtitle={linked ? "From the bank payment, so it stays as it is" : "Tap to change the day or time"}
            onPress={linked ? undefined : () => setPickingWhen(true)}
          />
        </View>
        <WhenSheet visible={pickingWhen} value={occurredAt} onClose={() => setPickingWhen(false)} onPick={setOccurredAt} />

        <SectionLabel className="mb-3 mt-4">Category</SectionLabel>
        <View className="flex-row flex-wrap">
          {categories.filter((c) => !c.hidden || c.id === entry.category_id).map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              icon={categoryIcon(c.name)}
              selected={categoryId === c.id}
              onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
            />
          ))}
        </View>

        <SectionLabel className="mb-3 mt-4">Paid with</SectionLabel>
        {pays.map((p, i) =>
          p.bank_txn_id ? (
            <View key={i} className="mb-3 flex-row items-center justify-between rounded-2xl bg-surface p-4">
              <View className="flex-1">
                <Txt weight="medium">{accountName(p.account_id)}</Txt>
                <Txt tone="muted" className="text-xs">
                  Matched to a bank payment, so it stays as it is
                </Txt>
              </View>
              <Txt weight="semibold">{formatPaise(parseRupees(p.amount) ?? 0)}</Txt>
            </View>
          ) : (
            <View key={i} className="mb-1">
              <View className="flex-row flex-wrap">
                {accounts.map((a) => (
                  <Chip key={a.id} label={a.name} selected={p.account_id === a.id} onPress={() => setPay(i, { account_id: a.id })} />
                ))}
              </View>
              <View className="flex-row items-center gap-2">
                <Field
                  className="flex-1"
                  value={p.amount}
                  onChangeText={(amount) => setPay(i, { amount })}
                  keyboardType="decimal-pad"
                  placeholder="Amount (₹)"
                  accessibilityLabel="Amount paid"
                />
                {pays.length > 1 ? (
                  <Pressable
                    onPress={() => setPays(pays.filter((_, j) => j !== i))}
                    accessibilityLabel="Remove payment"
                    hitSlop={12}
                    className="mb-3 px-1"
                  >
                    <Icon icon={X} size={18} tone="muted" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ),
        )}
        {(cash ?? accounts[0]) ? (
          <Pressable
            onPress={() => setPays([...pays, { account_id: (cash ?? accounts[0]).id, amount: "", bank_txn_id: null }])}
            accessibilityRole="button"
            className="min-h-11 flex-row items-center gap-1.5 self-start"
          >
            <Icon icon={Plus} size={16} tone="accent" />
            <Txt weight="medium" tone="accent">
              Another payment
            </Txt>
          </Pressable>
        ) : null}

        <SectionLabel className="mb-3 mt-4">Someone owes you part of it?</SectionLabel>
        {locked ? (
          <Txt tone="muted" className="text-sm leading-5">
            {entry.dues.map((d) => `${d.person_name} ${formatPaise(d.amount_paise)}`).join(", ")}. Some of this has been
            paid back, so the split stays as it is.
          </Txt>
        ) : (
          <>
            {owes.map((owe, i) => (
              <View key={i} className="flex-row items-center gap-2">
                <Field
                  className="flex-1"
                  value={owe.name}
                  onChangeText={(name) => setOwes(owes.map((o, j) => (j === i ? { ...o, name } : o)))}
                  placeholder="Name"
                />
                <Field
                  className="w-28"
                  value={owe.amount}
                  onChangeText={(value) => setOwes(owes.map((o, j) => (j === i ? { ...o, amount: value } : o)))}
                  keyboardType="decimal-pad"
                  placeholder="₹"
                />
                <Pressable
                  onPress={() => setOwes(owes.filter((_, j) => j !== i))}
                  accessibilityLabel="Remove person"
                  hitSlop={12}
                  className="mb-3 px-1"
                >
                  <Icon icon={X} size={18} tone="muted" />
                </Pressable>
              </View>
            ))}
            <Pressable
              onPress={() => setOwes([...owes, { name: "", amount: "" }])}
              accessibilityRole="button"
              className="min-h-11 flex-row items-center gap-1.5 self-start"
            >
              <Icon icon={Plus} size={16} tone="accent" />
              <Txt weight="medium" tone="accent">
                Add a person
              </Txt>
            </Pressable>
          </>
        )}

        <SectionLabel className="mb-3 mt-4">Note</SectionLabel>
        <Field
          value={note}
          onChangeText={setNote}
          placeholder="Anything to remember about it"
          multiline
          maxLength={4000}
          style={{ height: undefined, minHeight: 48, paddingTop: 12, paddingBottom: 12, textAlignVertical: "top" }}
        />
      </ScrollView>

      {/* Save stays in reach, above the keyboard. */}
      <KeyboardAware>
        <View className="px-5 pt-2">
          {error ? (
            <Txt tone="danger" className="mb-2 text-sm">
              {error}
            </Txt>
          ) : null}
          <Button label="Save changes" onPress={() => void save()} loading={update.isPending} />
        </View>
      </KeyboardAware>
    </View>
  );
}
