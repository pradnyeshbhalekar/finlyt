// What Finlyt remembers about your money: monthly income, commitments (like money to family for
// something they paid for, with income rules and how much is paid off), and notes. Finlyt saves these when
// you tell it in Ask or a check-in; here you can see them and change any of it: the income and its note,
// each commitment (or add one), pause or delete, and the notes.
import { router } from "expo-router";
import { HandHeart, MessageSquareText, Plus, StickyNote, Trash2, Wallet } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { Meter } from "@/components/charts";
import { CommitmentSheet } from "@/components/commitment-sheet";
import { IncomeSheet } from "@/components/income-sheet";
import { Button, Field, Icon, IconButton, SectionLabel, Sheet, Txt } from "@/components/ui";
import { useAddNote, useEditNote, type EditableCommitment } from "@/lib/edit-plan";
import { formatPaise } from "@/lib/money";
import { useChangeCommitment, useDeleteCommitment, useDeleteNote, useMemory, useMeta, useSetIncome } from "@/lib/queries";
import { useTheme } from "@/lib/theme";
import type { Commitment, MemoryUpdate } from "@/lib/types";
import { confirmDelete as askDelete } from "@/lib/ask-sheet";

function rulesText(c: Commitment): string | null {
  if (!c.rules.length) return null;
  return c.rules
    .map((r) => (r.min_income_paise ? `${formatPaise(r.monthly_paise)} once income is ${formatPaise(r.min_income_paise)}` : `${formatPaise(r.monthly_paise)} to start`))
    .join(" · ");
}

export default function Memory() {
  const { colors } = useTheme();
  const memory = useMemory();
  const meta = useMeta();
  const setIncome = useSetIncome();
  const change = useChangeCommitment();
  const removeCommitment = useDeleteCommitment();
  const removeNote = useDeleteNote();
  const addNote = useAddNote();
  const editNote = useEditNote();
  const [editingIncome, setEditingIncome] = useState(false);
  const [incomeUpdates, setIncomeUpdates] = useState<MemoryUpdate[]>([]);
  // The commitment open in its sheet: an id, "new" to add one, or null.
  const [open, setOpen] = useState<number | "new" | null>(null);
  // The note open in its sheet: an id, "new" to add one, or null; and its text.
  const [noteFor, setNoteFor] = useState<number | "new" | null>(null);
  const [noteText, setNoteText] = useState("");
  // The words a commitment's payments are counted by: asked for, never made up from its name.
  const [wordsFor, setWordsFor] = useState<Commitment | null>(null);
  const [words, setWords] = useState("");
  const m = memory.data;

  function askWords(c: Commitment) {
    setWords(c.match_words.join(", "));
    setWordsFor(c);
  }

  function saveWords() {
    if (!wordsFor) return;
    const list = words.split(",").map((w) => w.trim()).filter(Boolean).slice(0, 8);
    change.mutate({ id: wordsFor.id, match_words: list }, { onSuccess: () => setWordsFor(null) });
  }

  function forgetIncome() {
    if (!m?.monthly_income_paise) return;
    askDelete(
      `Forget ${formatPaise(m.monthly_income_paise)} a month?`,
      "Finlyt stops using it for your saving target until you tell it again.",
      () => setIncome.mutate(null, { onSuccess: () => setIncomeUpdates([]) }),
      "Forget it",
    );
  }

  function confirmDelete(c: Commitment) {
    askDelete(`Forget “${c.title}”?`, "Finlyt stops setting it aside in your check-ins.", () => removeCommitment.mutate(c.id), "Forget it");
  }

  function openNote(id: number | "new", text = "") {
    setNoteText(text);
    addNote.reset();
    editNote.reset();
    setNoteFor(id);
  }

  function saveNote() {
    const text = noteText.trim();
    if (!text || noteFor === null) return;
    const done = { onSuccess: () => setNoteFor(null) };
    if (noteFor === "new") addNote.mutate(text, done);
    else editNote.mutate({ id: noteFor, text }, done);
  }

  function forgetNote(id: number) {
    setNoteFor(null);
    askDelete("Forget this note?", undefined, () => removeNote.mutate(id), "Forget it");
  }

  if (memory.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }

  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-12 pt-2" keyboardShouldPersistTaps="handled">
      <Txt tone="muted" className="text-base leading-6">
        Finlyt uses this in your check-ins and when you ask about your money. Tap anything to change it, or just tell
        Finlyt, like “I give my sister ₹3,000 a month for the laptop”.
      </Txt>
      {memory.error ? (
        <Txt tone="danger" className="mt-4 text-sm">
          {memory.error.message}
        </Txt>
      ) : null}

      <SectionLabel className="mb-2 mt-8">Income</SectionLabel>
      <Pressable
        onPress={() => setEditingIncome(true)}
        accessibilityRole="button"
        accessibilityHint="Change your income and its note"
        className="rounded-3xl bg-surface p-4 active:opacity-80"
      >
        <View className="flex-row items-center gap-3">
          <Icon icon={Wallet} size={20} tone="muted" />
          <View className="flex-1">
            <Txt weight="semibold" className="text-xl">
              {m?.monthly_income_paise ? `${formatPaise(m.monthly_income_paise)} a month` : "Not known yet"}
            </Txt>
            <Txt tone="muted" className="text-xs">
              {m?.income_note ? `${m.income_note} · ` : ""}tap to change
            </Txt>
          </View>
        </View>
        {m?.after_commitments_paise != null ? (
          <Txt tone="muted" className="mt-3 text-sm">
            {formatPaise(m.after_commitments_paise)} a month left after commitments.
          </Txt>
        ) : null}
      </Pressable>
      {incomeUpdates.length ? (
        <Txt tone="muted" className="mt-2 text-sm leading-5">
          {incomeUpdates.map((u) => u.text).join("\n")}
        </Txt>
      ) : null}
      {setIncome.error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {setIncome.error.message}
        </Txt>
      ) : null}

      <SectionLabel className="mb-2 mt-8">Every month</SectionLabel>
      {m?.commitments.length ? (
        <View className="gap-3">
          {m.commitments.map((c) => (
            <View key={c.id} className="rounded-3xl bg-surface p-4" style={{ opacity: c.active ? 1 : 0.6 }}>
              <View className="flex-row items-start gap-3">
                <Icon icon={HandHeart} size={20} tone="muted" />
                <Pressable
                  onPress={() => setOpen(c.id)}
                  accessibilityRole="button"
                  accessibilityHint="Change it"
                  className="flex-1 active:opacity-70"
                >
                  <Txt weight="semibold" className="text-base">
                    {c.title}
                  </Txt>
                  <Txt className="mt-0.5">
                    {formatPaise(c.monthly_paise)} a month
                    {c.active ? "" : " · paused"}
                    {c.done ? " · paid off" : ""}
                    {c.category ? ` · ${c.category}` : ""}
                  </Txt>
                  {rulesText(c) ? (
                    <Txt tone="muted" className="mt-1 text-xs leading-4">
                      {rulesText(c)}
                    </Txt>
                  ) : null}
                  {c.notes ? (
                    <Txt tone="muted" className="mt-1 text-xs leading-4">
                      {c.notes}
                    </Txt>
                  ) : null}
                </Pressable>
                <IconButton icon={Trash2} label={`Forget ${c.title}`} tone="muted" onPress={() => confirmDelete(c)} />
              </View>
              {c.total_paise ? (
                <View className="mt-3">
                  <Meter ratio={c.paid_paise / c.total_paise} />
                  <Txt tone="muted" className="mt-1.5 text-xs">
                    {formatPaise(c.paid_paise)} of {formatPaise(c.total_paise)} paid
                    {c.done ? "" : c.months_left ? ` · about ${c.months_left} ${c.months_left === 1 ? "month" : "months"} left` : ""}
                  </Txt>
                </View>
              ) : null}
              <Pressable onPress={() => askWords(c)} hitSlop={6} className="mt-3 self-start">
                <Txt tone={c.match_words.length ? "muted" : "warn"} className="text-sm leading-5">
                  {c.match_words.length
                    ? `Payments counted when you log: ${c.match_words.join(", ")}`
                    : "What do you write when you log paying this? Until you say, its payments aren't counted."}
                </Txt>
              </Pressable>
              <View className="mt-3 flex-row gap-5">
                <Pressable onPress={() => setOpen(c.id)} hitSlop={6}>
                  <Txt weight="medium" tone="accent" className="text-sm">
                    Change it
                  </Txt>
                </Pressable>
                <Pressable onPress={() => change.mutate({ id: c.id, active: !c.active })} hitSlop={6}>
                  <Txt weight="medium" tone="accent" className="text-sm">
                    {c.active ? "Pause it" : "Start it again"}
                  </Txt>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : (
        <Txt tone="muted" className="text-sm">
          Nothing yet. Money you give or pay every month (family, an EMI, rent) goes here.
        </Txt>
      )}
      <Button label="Add one" icon={Plus} variant="ghost" onPress={() => setOpen("new")} className="mt-2 self-start" />

      <SectionLabel className="mb-2 mt-8">Notes</SectionLabel>
      {m?.notes.length ? (
        <View className="-mx-1">
          {m.notes.map((n) => (
            <View key={n.id} className="flex-row items-center gap-3 px-1 py-1.5">
              <Icon icon={StickyNote} size={18} tone="muted" />
              <Pressable onPress={() => openNote(n.id, n.text)} accessibilityRole="button" accessibilityHint="Change this note" className="flex-1">
                <Txt className="text-sm leading-5">{n.text}</Txt>
              </Pressable>
              <IconButton icon={Trash2} label="Forget this note" tone="muted" onPress={() => removeNote.mutate(n.id)} />
            </View>
          ))}
        </View>
      ) : (
        <Txt tone="muted" className="text-sm">
          Nothing yet.
        </Txt>
      )}
      <Button label="Add a note" icon={Plus} variant="ghost" onPress={() => openNote("new")} className="mt-2 self-start" />

      <Button label="Tell Finlyt something" icon={MessageSquareText} variant="secondary" onPress={() => router.push("/ask")} className="mt-10" />
      <Sheet visible={wordsFor !== null} onClose={() => setWordsFor(null)}>
        <Txt weight="semibold" className="text-lg">
          {wordsFor?.title}
        </Txt>
        <Txt tone="muted" className="mb-4 mt-1 text-sm leading-5">
          Which words do you use when you log paying this? An entry with one of them counts as a payment. Separate them
          with commas.
        </Txt>
        <Field value={words} onChangeText={setWords} placeholder="sister, didi" autoCapitalize="none" autoFocus />
        {change.error ? (
          <Txt tone="danger" className="mb-2 text-sm">
            {change.error.message}
          </Txt>
        ) : null}
        <Button label="Save" onPress={saveWords} loading={change.isPending} />
      </Sheet>

      <IncomeSheet
        visible={editingIncome}
        onClose={() => setEditingIncome(false)}
        income={m?.monthly_income_paise ?? null}
        note={m?.income_note ?? null}
        onSaved={setIncomeUpdates}
        onForget={forgetIncome}
      />
      <CommitmentSheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        commitment={open === null || open === "new" ? null : ((m?.commitments.find((c) => c.id === open) as EditableCommitment | undefined) ?? null)}
        categories={meta.data?.categories ?? []}
        onOpen={setOpen}
      />
      <Sheet visible={noteFor !== null} onClose={() => setNoteFor(null)}>
        <Txt weight="semibold" className="mb-1 text-lg">
          {noteFor === "new" ? "Something to remember" : "Change this note"}
        </Txt>
        <Txt tone="muted" className="mb-4 text-sm leading-5">
          About your money, like “Salary comes on the 1st”. Finlyt reads it in your check-ins and when you ask.
        </Txt>
        <Field value={noteText} onChangeText={setNoteText} placeholder="Salary comes on the 1st" maxLength={300} autoFocus />
        {addNote.error || editNote.error ? (
          <Txt tone="danger" className="mb-2 text-sm">
            {(addNote.error ?? editNote.error)?.message}
          </Txt>
        ) : null}
        <Button label="Save" onPress={saveNote} loading={addNote.isPending || editNote.isPending} disabled={!noteText.trim()} />
        {typeof noteFor === "number" ? (
          <Button label="Forget it" variant="ghost" onPress={() => forgetNote(noteFor)} className="mt-1" />
        ) : null}
      </Sheet>
    </ScrollView>
  );
}
