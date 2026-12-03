// A commitment (money promised every month: an EMI, money to family) to add by hand or change: its
// name, the amount a month, the total if it pays something off, what was paid before Finlyt, the
// category and a note. Adding one with the name of one you have is asked about, not merged.
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { ApiError } from "@/lib/api";
import { useAddCommitment, useEditCommitment, type CommitmentFields, type EditableCommitment } from "@/lib/edit-plan";
import { formatPaise, parseRupees } from "@/lib/money";
import type { Category } from "@/lib/types";

import { categoryIcon } from "./category-icon";
import { Button, Chip, Field, Sheet, Txt } from "./ui";

/** "" is nothing (0); anything else has to read as rupees. */
function optionalRupees(text: string): number | null {
  return text.trim() === "" ? 0 : parseRupees(text);
}

export function CommitmentSheet({
  visible,
  onClose,
  commitment,
  categories,
  onOpen,
}: {
  visible: boolean;
  onClose: () => void;
  /** Null to add one. */
  commitment: EditableCommitment | null;
  categories: Category[];
  /** Adding one whose name you already have: open that one instead (its id). */
  onOpen: (id: number) => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {visible ? <CommitmentForm key={commitment?.id ?? "new"} c={commitment} categories={categories} onClose={onClose} onOpen={onOpen} /> : null}
    </Sheet>
  );
}

function CommitmentForm({
  c,
  categories,
  onClose,
  onOpen,
}: {
  c: EditableCommitment | null;
  categories: Category[];
  onClose: () => void;
  onOpen: (id: number) => void;
}) {
  const add = useAddCommitment();
  const edit = useEditCommitment();
  const [title, setTitle] = useState(c?.title ?? "");
  const [monthlyText, setMonthlyText] = useState(c ? String(c.monthly_paise / 100) : "");
  const [totalText, setTotalText] = useState(c?.total_paise ? String(c.total_paise / 100) : "");
  const paidBefore = c?.paid_before_paise ?? 0;
  const [paidText, setPaidText] = useState(paidBefore ? String(paidBefore / 100) : "");
  const [categoryId, setCategoryId] = useState<number | null>(c?.category_id ?? null);
  const [notes, setNotes] = useState(c?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [exists, setExists] = useState<{ id: number; message: string } | null>(null);

  const monthly = parseRupees(monthlyText);
  const total = optionalRupees(totalText);
  const paid = optionalRupees(paidText);
  const logged = c?.paid_logged_paise ?? 0;
  const ready = title.trim().length > 0 && !!monthly && total !== null && paid !== null;
  const fields: CommitmentFields | null = ready
    ? {
        title: title.trim(),
        monthly_paise: monthly,
        total_paise: total ?? 0,
        paid_before_paise: paid ?? 0,
        category_id: categoryId,
        notes: notes.trim() || null,
      }
    : null;

  async function submit() {
    if (!fields) return;
    setError(null);
    setExists(null);
    try {
      if (c) {
        // Only what changed is sent.
        const patch: Partial<CommitmentFields> = {};
        if (fields.title !== c.title) patch.title = fields.title;
        if (fields.monthly_paise !== c.monthly_paise) patch.monthly_paise = fields.monthly_paise;
        if (fields.total_paise !== (c.total_paise ?? 0)) patch.total_paise = fields.total_paise;
        if (fields.paid_before_paise !== paidBefore) patch.paid_before_paise = fields.paid_before_paise;
        if (fields.category_id !== c.category_id) patch.category_id = fields.category_id;
        if (fields.notes !== c.notes) patch.notes = fields.notes;
        if (Object.keys(patch).length) await edit.mutateAsync({ id: c.id, ...patch });
      } else {
        await add.mutateAsync(fields);
      }
      onClose();
    } catch (e) {
      const details = e instanceof ApiError ? (e.details as { id?: number } | undefined) : undefined;
      if (e instanceof ApiError && e.code === "commitment_exists" && details?.id != null) {
        setExists({ id: details.id, message: e.message });
      } else {
        setError((e as Error).message);
      }
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Txt weight="semibold" className="text-lg">
        {c ? c.title : "Something you pay every month"}
      </Txt>
      <Txt tone="muted" className="mb-4 mt-1 text-sm leading-5">
        {c
          ? "Every check-in sets this aside from your budget."
          : "An EMI, money to family, a subscription. Every check-in sets it aside from your budget."}
      </Txt>
      <Field label="Name" value={title} onChangeText={setTitle} placeholder="Phone EMI" autoFocus={!c} />
      <Field label="A month (₹)" value={monthlyText} onChangeText={setMonthlyText} keyboardType="decimal-pad" placeholder="2000" />
      {c?.rules.length ? (
        <Txt tone="muted" className="-mt-1 mb-3 text-xs leading-4">
          It follows your income: when your income changes, its rule sets the amount again.
        </Txt>
      ) : null}
      <Field
        label="In all, if it pays something off (₹)"
        value={totalText}
        onChangeText={setTotalText}
        keyboardType="decimal-pad"
        placeholder="Leave empty if it doesn't end"
      />
      <Field
        label="Already paid, before Finlyt (₹)"
        value={paidText}
        onChangeText={setPaidText}
        keyboardType="decimal-pad"
        placeholder="0"
      />
      {c && logged > 0 ? (
        <Txt tone="muted" className="-mt-1 mb-3 text-xs leading-4">
          Plus {formatPaise(logged)} from payments you logged: {formatPaise((paid ?? 0) + logged)} paid so far.
        </Txt>
      ) : null}
      {!!total && (paid ?? 0) + logged >= total ? (
        <Txt tone="muted" className="-mt-1 mb-3 text-xs leading-4">
          That&apos;s all of it paid, so it shows as paid off and isn&apos;t set aside any more.
        </Txt>
      ) : null}

      <Txt weight="medium" tone="muted" className="mb-2 text-sm">
        Category (optional)
      </Txt>
      <View className="flex-row flex-wrap">
        {categories.filter((cat) => !cat.hidden || cat.id === c?.category_id).map((cat) => (
          <Chip
            key={cat.id}
            label={cat.name}
            icon={categoryIcon(cat.name)}
            selected={categoryId === cat.id}
            onPress={() => setCategoryId(categoryId === cat.id ? null : cat.id)}
          />
        ))}
      </View>
      <Field label="Note (optional)" value={notes} onChangeText={setNotes} placeholder="Ends in June" maxLength={1000} className="mt-2" />

      {exists ? (
        <View className="mb-2 rounded-2xl bg-warn-bg px-3 py-2.5">
          <Txt tone="warn" className="text-sm leading-5">
            {exists.message} Is this the same thing?
          </Txt>
          <View className="mt-2 flex-row flex-wrap">
            <Chip label="Yes, change that one" selected={false} onPress={() => onOpen(exists.id)} />
          </View>
          <Txt tone="warn" className="text-xs leading-4">
            If it&apos;s something else, give it another name.
          </Txt>
        </View>
      ) : null}
      {error ? (
        <Txt tone="danger" className="mb-2 text-sm">
          {error}
        </Txt>
      ) : null}
      <Button label={c ? "Save" : "Add it"} onPress={() => void submit()} loading={add.isPending || edit.isPending} disabled={!ready} className="mt-2" />
    </ScrollView>
  );
}
