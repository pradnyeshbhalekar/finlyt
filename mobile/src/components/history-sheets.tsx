// What tapping a payback, money you owe or a set-aside bank payment in History opens: a sheet to
// change it, delete it, or put it back to log. Picking a date swaps the sheet for the date sheet
// and back (one sheet at a time), so each editor keeps its state outside its sheet and is mounted
// for as long as its row is open.
import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";

import { askSheet, confirmDelete } from "@/lib/ask-sheet";
import { dateTimeLabel } from "@/lib/dates";
import {
  rupeeInput,
  TO_LOG_DAYS,
  useDeleteDebt,
  useDeletePayback,
  useEditDebt,
  useEditPayback,
  useSetAside,
  type DebtItem,
  type PaybackItem,
  type SetAsideItem,
  type SetAsideStatus,
} from "@/lib/edit-money";
import { formatPaise, parseRupees } from "@/lib/money";
import type { Account, Category, Person } from "@/lib/types";

import { categoryIcon } from "./category-icon";
import { Button, Chip, Field, Row, SectionLabel, Sheet, Txt } from "./ui";
import { WhenSheet } from "./when-sheet";

/** After a sheet has closed for a confirm, a failure is said in its own sheet. */
function sayFailed(title: string, e: unknown) {
  askSheet({ title, message: (e as Error).message, actions: [], cancelLabel: "OK" });
}

const sameTime = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();
const daysAgo = (iso: string) => (Date.now() - new Date(iso).getTime()) / 86_400_000;

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <Txt tone="danger" className="mt-2 text-sm">
      {error}
    </Txt>
  ) : null;
}

function WhenRow({ at, locked, onPress }: { at: string; locked?: string; onPress: () => void }) {
  return (
    <View className="-mx-3">
      <Row
        title={dateTimeLabel(at)}
        subtitle={locked ?? "Tap to change the day or time"}
        onPress={locked ? undefined : onPress}
      />
    </View>
  );
}

// ── Someone paid you back ────────────────────────────────────────────────────

export function PaybackSheet({ item, onClose }: { item: PaybackItem | null; onClose: () => void }) {
  if (!item) return null;
  return <PaybackEditor key={(item.settlement_ids ?? []).join(",") + item.at} item={item} onClose={onClose} />;
}

function PaybackEditor({ item, onClose }: { item: PaybackItem; onClose: () => void }) {
  const edit = useEditPayback();
  const remove = useDeletePayback();
  const [amount, setAmount] = useState(rupeeInput(item.amount_paise));
  const [at, setAt] = useState(item.at);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = item.settlement_ids;
  const fromBank = item.method === "txn";
  const treat = item.method === "treat";
  const how = fromBank ? "UPI" : item.method === "import" ? "From an import" : treat ? "A treat instead of the money" : "Cash";

  async function save() {
    if (!ids) return;
    const paise = parseRupees(amount);
    if (!paise) {
      setError(treat ? "Enter how much the treat clears." : "Enter how much they paid back.");
      return;
    }
    const body: Parameters<typeof edit.mutateAsync>[0] = { settlement_ids: ids };
    if (paise !== item.amount_paise) body.amount_paise = paise;
    if (!sameTime(at, item.at)) body.settled_at = at;
    if (body.amount_paise === undefined && body.settled_at === undefined) return onClose();
    setError(null);
    try {
      await edit.mutateAsync(body);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function askDelete() {
    if (!ids) return;
    onClose();
    const toLog = fromBank && daysAgo(item.at) < TO_LOG_DAYS ? " The bank payment goes back to To log." : "";
    confirmDelete(
      treat ? "Delete this treat?" : "Delete this payback?",
      `${item.person} · ${formatPaise(item.amount_paise)}. What it paid off is owed again.${toLog}`,
      () => remove.mutate(ids, { onError: (e) => sayFailed("Couldn't delete the payback", e) }),
    );
  }

  return (
    <>
      <Sheet visible={!picking} onClose={onClose}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Txt weight="semibold" className="text-xl">
            {treat ? `${item.person} treated you instead` : `${item.person} paid you back`}
          </Txt>
          <Txt tone="muted" className="mt-1 text-sm">
            {how}
            {item.for.length ? ` · for ${item.for.join(", ")}` : ""}
          </Txt>
          {ids ? (
            <>
              <Field
                label="How much"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="₹"
                className="mt-5"
              />
              <Txt tone="muted" className="-mt-1 mb-2 text-xs">
                It pays off what {item.person} owes you, oldest first.
              </Txt>
              <WhenRow
                at={at}
                locked={fromBank ? "From the bank payment, so it stays as it is" : undefined}
                onPress={() => setPicking(true)}
              />
              <ErrorLine error={error} />
              <Button label="Save changes" onPress={() => void save()} loading={edit.isPending} className="mt-4" />
              <Button label="Delete payback" variant="danger" onPress={askDelete} className="mt-1" />
            </>
          ) : (
            <Txt tone="muted" className="mt-4 text-sm leading-5">
              Your Finlyt server can&apos;t change paybacks yet. It needs a backend deploy.
            </Txt>
          )}
        </ScrollView>
      </Sheet>
      <WhenSheet
        visible={picking}
        value={at}
        title="When did they pay you back?"
        onClose={() => setPicking(false)}
        onPick={setAt}
      />
    </>
  );
}

// ── You owe someone ──────────────────────────────────────────────────────────

export function DebtSheet({
  item,
  categories,
  people,
  onClose,
}: {
  item: DebtItem | null;
  categories: Category[];
  people: Person[];
  onClose: () => void;
}) {
  if (!item) return null;
  return <DebtEditor key={item.id} item={item} categories={categories} people={people} onClose={onClose} />;
}

function DebtEditor({
  item,
  categories,
  people,
  onClose,
}: {
  item: DebtItem;
  categories: Category[];
  people: Person[];
  onClose: () => void;
}) {
  const edit = useEditDebt();
  const remove = useDeleteDebt();
  // Paid back: who and how much stay as they are (the repayment entry was made for exactly that).
  const settled = item.status === "settled";
  const repayment = item.expense_id;
  const treated = settled && item.settled_by === "treat";
  const [name, setName] = useState(item.person);
  const [amount, setAmount] = useState(rupeeInput(item.amount_paise));
  const [description, setDescription] = useState(item.description);
  const [categoryId, setCategoryId] = useState(item.category_id);
  const [at, setAt] = useState(item.at);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = name.trim().replace(/\s+/g, " ");
  const someoneNew = who.length > 0 && !people.some((p) => p.name.toLowerCase() === who.toLowerCase());

  async function save() {
    const patch: Parameters<typeof edit.mutateAsync>[0] = { id: item.id };
    if (!description.trim()) {
      setError("What did they pay for?");
      return;
    }
    if (description.trim() !== item.description) patch.description = description.trim();
    if (categoryId !== item.category_id) patch.category_id = categoryId;
    if (!sameTime(at, item.at)) patch.occurred_at = at;
    if (!settled) {
      const paise = parseRupees(amount);
      if (!who) {
        setError("Who paid for you?");
        return;
      }
      if (!paise) {
        setError("Enter how much you owe.");
        return;
      }
      if (who.toLowerCase() !== item.person.toLowerCase()) patch.person_name = who;
      if (paise !== item.amount_paise) patch.amount_paise = paise;
    }
    if (Object.keys(patch).length === 1) return onClose();
    setError(null);
    try {
      await edit.mutateAsync(patch);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function askDelete() {
    onClose();
    confirmDelete(
      "Delete this?",
      treated
        ? `You owed ${item.person} ${formatPaise(item.amount_paise)} and treated them instead. It's forgotten, not owed again.`
        : settled
        ? `You owed ${item.person} ${formatPaise(item.amount_paise)}. Paying them back stays as an entry, ` +
            "since that money did leave your account."
        : `You owe ${item.person} ${formatPaise(item.amount_paise)} for ${item.description}.`,
      () => remove.mutate(item.id, { onError: (e) => sayFailed("Couldn't delete it", e) }),
    );
  }

  function openRepayment(id: number) {
    onClose();
    router.push({ pathname: "/expense/[id]", params: { id: String(id) } });
  }

  return (
    <>
      <Sheet visible={!picking} onClose={onClose}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Txt weight="semibold" className="text-xl">
            {treated ? `You treated ${item.person} instead` : settled ? `You paid ${item.person} back` : `You owe ${item.person}`}
          </Txt>

          {settled ? (
            <View className="mt-4 rounded-2xl bg-surface px-4 py-3">
              <Txt weight="medium">
                {item.person} · {formatPaise(item.amount_paise)}
              </Txt>
              <Txt tone="muted" className="mt-1 text-sm leading-5">
                {treated
                  ? `${item.settled_at ? `Treated them ${dateTimeLabel(item.settled_at)}. ` : ""}Who and how much stay as they are. To change them, delete this and add it again.`
                  : `${item.settled_at ? `Paid back ${dateTimeLabel(item.settled_at)}. ` : ""}Who and how much stay as they are. To change them, delete the repayment entry first; then it's owed again.`}
              </Txt>
              {repayment ? (
                <Button
                  label="Open the repayment"
                  variant="secondary"
                  onPress={() => openRepayment(repayment)}
                  className="mt-3"
                />
              ) : null}
            </View>
          ) : (
            <>
              <Field label="Who paid for you" value={name} onChangeText={setName} placeholder="Name" className="mt-5" />
              {someoneNew && who.toLowerCase() !== item.person.toLowerCase() ? (
                <Txt tone="muted" className="-mt-1 mb-2 text-xs">
                  Finlyt will add {who} as someone new.
                </Txt>
              ) : null}
              <Field
                label="How much"
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="₹"
              />
            </>
          )}

          <Field
            label="What for?"
            value={description}
            onChangeText={setDescription}
            placeholder="Movie ticket"
            maxLength={200}
            className={settled ? "mt-4" : ""}
          />
          <WhenRow at={at} onPress={() => setPicking(true)} />

          <SectionLabel className="mb-3 mt-3">Category</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {categories.filter((c) => !c.hidden || c.id === item.category_id).map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                icon={categoryIcon(c.name)}
                selected={categoryId === c.id}
                onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
              />
            ))}
          </ScrollView>

          <ErrorLine error={error} />
          <Button label="Save changes" onPress={() => void save()} loading={edit.isPending} className="mt-4" />
          <Button label="Delete" variant="danger" onPress={askDelete} className="mt-1" />
        </ScrollView>
      </Sheet>
      <WhenSheet
        visible={picking}
        value={at}
        title="When did they pay for you?"
        onClose={() => setPicking(false)}
        onPick={setAt}
      />
    </>
  );
}

// ── A bank payment set aside ─────────────────────────────────────────────────

/** What a set-aside payment can be, by direction. Money in can't be a purchase, money out can't be income. */
function choices(item: SetAsideItem): { status: SetAsideStatus; label: string }[] {
  return item.direction === "credit"
    ? [
        { status: "income", label: "Income" },
        { status: "transfer", label: "From my own account" },
        { status: "ignored", label: "Ignore it" },
      ]
    : [
        { status: "transfer", label: "To my own account" },
        { status: "ignored", label: "Not spending" },
      ];
}

export function SetAsideSheet({
  item,
  accounts,
  onClose,
}: {
  item: SetAsideItem | null;
  accounts: Map<number, Account>;
  onClose: () => void;
}) {
  if (!item) return null;
  return <SetAsideEditor key={item.id} item={item} accounts={accounts} onClose={onClose} />;
}

function SetAsideEditor({
  item,
  accounts,
  onClose,
}: {
  item: SetAsideItem;
  accounts: Map<number, Account>;
  onClose: () => void;
}) {
  const change = useSetAside();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<SetAsideStatus | "pending" | null>(null);
  const credit = item.direction === "credit";
  const tooOld = daysAgo(item.at) >= TO_LOG_DAYS;

  async function set(status: SetAsideStatus | "pending") {
    if (status === item.status) return onClose();
    setError(null);
    setBusy(status);
    try {
      await change.mutateAsync({ id: item.id, status });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet visible onClose={onClose}>
      <Txt weight="semibold" className="text-xl">
        {formatPaise(item.amount_paise)} {credit ? "from" : "to"} {item.name}
      </Txt>
      <Txt tone="muted" className="mt-1 text-sm">
        {[dateTimeLabel(item.at), accounts.get(item.account_id)?.name].filter(Boolean).join(" · ")}
      </Txt>

      <SectionLabel className="mb-3 mt-5">What was it?</SectionLabel>
      <View className="flex-row flex-wrap">
        {choices(item).map((c) => (
          <Chip
            key={c.status}
            label={busy === c.status ? "Saving…" : c.label}
            selected={item.status === c.status}
            onPress={() => void set(c.status)}
          />
        ))}
      </View>

      {tooOld ? (
        <Txt tone="muted" className="mt-3 text-sm leading-5">
          To log only shows the last {TO_LOG_DAYS} days, so this one can&apos;t go back there. If it was{" "}
          {credit ? "a payback" : "spending"}, log it from Home and leave this as it is.
        </Txt>
      ) : (
        <>
          <Button
            label="Put it back to log"
            variant="secondary"
            loading={busy === "pending"}
            disabled={busy !== null}
            onPress={() => void set("pending")}
            className="mt-4"
          />
          <Txt tone="muted" className="mt-2 text-center text-xs">
            It goes back to To log on Home, to log as {credit ? "a payback" : "spending"}.
          </Txt>
        </>
      )}
      <ErrorLine error={error} />
    </Sheet>
  );
}
