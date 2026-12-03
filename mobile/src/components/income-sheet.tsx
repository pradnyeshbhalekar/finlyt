// Your monthly take-home income and its note ("after tax, salary on the 1st"), to change by hand.
// Used by What Finlyt remembers and the saving plan. A change can move a commitment that follows
// your income (its rule): the server says so, and `onSaved` passes that on to show. Forgetting it
// closes the sheet and is the screen's to confirm and do (`onForget`).
import { useState } from "react";
import { ScrollView } from "react-native";

import { useSaveIncome } from "@/lib/edit-plan";
import { parseRupees } from "@/lib/money";
import type { MemoryUpdate } from "@/lib/types";

import { Button, Field, Sheet, Txt } from "./ui";

export function IncomeSheet({
  visible,
  onClose,
  income,
  note,
  onSaved,
  onForget,
}: {
  visible: boolean;
  onClose: () => void;
  income: number | null;
  note: string | null;
  onSaved?: (updates: MemoryUpdate[]) => void;
  onForget?: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {visible ? <IncomeForm income={income} note={note} onClose={onClose} onSaved={onSaved} onForget={onForget} /> : null}
    </Sheet>
  );
}

function IncomeForm({
  income,
  note,
  onClose,
  onSaved,
  onForget,
}: {
  income: number | null;
  note: string | null;
  onClose: () => void;
  onSaved?: (updates: MemoryUpdate[]) => void;
  onForget?: () => void;
}) {
  const save = useSaveIncome();
  const [amountText, setAmountText] = useState(income ? String(income / 100) : "");
  const [noteText, setNoteText] = useState(note ?? "");
  const [error, setError] = useState<string | null>(null);
  const amount = parseRupees(amountText);
  const changed = amount !== income || noteText.trim() !== (note ?? "");

  async function submit() {
    if (!amount) return;
    setError(null);
    try {
      // The note is always sent, so clearing the box clears it.
      const data = await save.mutateAsync({ monthly_income_paise: amount, note: noteText.trim() });
      onSaved?.(data.updates ?? []);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="text-lg">
        Your income
      </Txt>
      <Txt tone="muted" className="mb-4 mt-1 text-sm leading-5">
        What you take home a month. Finlyt uses it for your saving target and commitments that follow your income.
      </Txt>
      <Field label="A month (₹)" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="50000" autoFocus={!income} />
      <Field
        label="Note (optional)"
        value={noteText}
        onChangeText={setNoteText}
        placeholder="After tax, salary on the 1st"
        maxLength={200}
      />
      {error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button label="Save" onPress={() => void submit()} loading={save.isPending} disabled={!amount || !changed} className="mt-1" />
      {income && onForget ? (
        <Button
          label="Forget my income"
          variant="ghost"
          onPress={() => {
            onClose();
            onForget();
          }}
          className="mt-1"
        />
      ) : null}
    </ScrollView>
  );
}
