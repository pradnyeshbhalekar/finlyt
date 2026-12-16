// Scan & pay: scan a UPI QR, type the amount, pick a payment app that's on the phone (GPay,
// PhonePe, Paytm, a bank's app), pay there, and come back to the entry ready to save. Finlyt
// never handles the money or the UPI PIN: it opens the app with the payee and amount filled in
// and reads what the app says afterwards.
//
// The steps follow lib/pay-draft, one in front at a time:
//   amount      a QR was scanned: how much, and with which app
//   (waiting)   you're in the payment app; this screen sits behind it
//   did it go?  the app didn't say how it went (many don't), so Finlyt asks
//   failed      it didn't go through: try again, another app, or without the amount filled in
//   paid        the entry Finlyt will log, the account it left, an optional note, Save
// Opened from Home (the Scan & pay button, + → Scan & pay), the widget and the app-icon shortcut,
// all of which scan first and only come here once a QR was read.
import { Image } from "expo-image";
import { router } from "expo-router";
import {
  Check,
  CircleAlert,
  CircleQuestionMark,
  CircleX,
  HandCoins,
  Pencil,
  ScanQrCode,
  ShieldCheck,
  Wallet,
} from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Pressable, ScrollView, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";

import { Coin } from "@/components/brand";
import { CategoryBadge } from "@/components/category-icon";
import { KeyboardAware } from "@/components/keyboard";
import { Button, Chip, Icon, SectionLabel, Txt, type IconType } from "@/components/ui";
import { confirmDelete } from "@/lib/ask-sheet";
import { useAuth } from "@/lib/auth";
import { whenLabel } from "@/lib/dates";
import { entryCount, hasIssues, isUndoable, proposalToCommit, savedMessage } from "@/lib/log";
import { logDraft } from "@/lib/log-draft";
import { formatPaise, parseRupees } from "@/lib/money";
import { MAX_PAISE, payeeLabel, payNote, type UpiQr } from "@/lib/pay";
import { payDraft, usePayDraft, type Flight } from "@/lib/pay-draft";
import { usePrefs } from "@/lib/prefs";
import { useCommitLog, useMeta, useProposeUpi } from "@/lib/queries";
import { fonts, useTheme, WHITE } from "@/lib/theme";
import type { Proposal } from "@/lib/types";

import type { UpiApp } from "../../modules/upi-pay";

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

/** Digits and one dot, two decimals at most: what an amount box should hold. */
function tidyAmount(typed: string): string {
  const [whole, ...rest] = typed.replace(/[^\d.]/g, "").split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

function rupeesText(paise: number | null): string {
  return paise == null ? "" : String(paise / 100);
}

/** One step of the flow: scrolling content, and what's pinned above the keyboard. */
function Step({ children, bottom, center = false }: { children: ReactNode; bottom?: ReactNode; center?: boolean }) {
  return (
    <View className="flex-1 bg-bg">
      <ScrollView
        className="flex-1"
        contentContainerClassName={`px-5 pb-8 pt-4 ${center ? "flex-grow justify-center" : ""}`}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      <KeyboardAware>
        <View className="px-5 pt-2">{bottom}</View>
      </KeyboardAware>
    </View>
  );
}

function Badge({ icon, tone = "accent" }: { icon: IconType; tone?: "accent" | "danger" | "muted" }) {
  return (
    <View className={`h-16 w-16 items-center justify-center self-center rounded-full ${tone === "accent" ? "bg-accent-soft" : "bg-surface"}`}>
      <Icon icon={icon} size={30} tone={tone} />
    </View>
  );
}

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <Txt weight="semibold" className="mt-5 text-center text-2xl" style={{ letterSpacing: -0.4 }}>
        {title}
      </Txt>
      {children ? (
        <Txt tone="muted" className="mt-2 text-center text-base leading-6">
          {children}
        </Txt>
      ) : null}
    </>
  );
}

export default function Pay() {
  const { user } = useAuth();
  const { flight, qr } = usePayDraft();

  // Someone else's payment is never shown; one cut off by a restart becomes a question.
  useEffect(() => {
    void payDraft.restore(user?.id ?? null);
  }, [user?.id]);
  // Logged or left out: forgotten once this screen has gone (so it doesn't blank on the way out).
  useEffect(
    () => () => {
      if (payDraft.get().settled) payDraft.done();
    },
    [],
  );

  if (flight?.outcome === "success") {
    return flight.asScanned ? <AmountCheck flight={flight} /> : <Paid key={flight.startedAt} flight={flight} />;
  }
  if (flight?.outcome === "failed") return <Failed flight={flight} />;
  if (flight && flight.outcome !== "waiting") return <DidItGo flight={flight} />;
  if (qr) return <Amount key={qr.link} qr={qr} waitingFor={flight?.app.name ?? null} />;
  return <Idle />;
}

// ── Nothing scanned yet ─────────────────────────────────────────────────────

function Idle() {
  const [error, setError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  async function scan() {
    if (scanning) return;
    setScanning(true);
    setError(null);
    const result = await payDraft.scan();
    setScanning(false);
    if (result.error) setError(result.error);
  }

  return (
    <Step
      center
      bottom={
        <>
          <Button label="Scan a QR" icon={ScanQrCode} onPress={() => void scan()} loading={scanning} />
          <Button label="How it works" variant="ghost" onPress={() => router.push("/pay-guide")} className="mt-1" />
        </>
      }
    >
      <Badge icon={ScanQrCode} />
      <Heading title="Scan & pay">
        Scan a shop&apos;s UPI QR and pay with the app you already use. Finlyt logs it when you&apos;re back.
      </Heading>
      {error ? (
        <Txt tone="danger" className="mt-4 text-center text-sm">
          {error}
        </Txt>
      ) : null}
    </Step>
  );
}

// ── How much, and with which app ────────────────────────────────────────────

function Payee({ qr }: { qr: UpiQr }) {
  const initial = (qr.name ?? qr.vpa).trim().charAt(0).toUpperCase();
  return (
    <View className="items-center">
      <View className="h-14 w-14 items-center justify-center rounded-full bg-accent-soft">
        <Txt weight="bold" tone="accent" className="text-xl">
          {initial}
        </Txt>
      </View>
      <Txt tone="muted" className="mt-3 text-sm">
        Paying
      </Txt>
      <Txt weight="semibold" className="mt-0.5 text-center text-xl" numberOfLines={2}>
        {payeeLabel(qr)}
      </Txt>
      {qr.name ? (
        <Txt tone="faint" className="mt-0.5 text-sm" numberOfLines={1}>
          {qr.vpa}
        </Txt>
      ) : null}
    </View>
  );
}

function AppTile({ app, selected, onPress }: { app: UpiApp; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Pay with ${app.name}`}
      className="mr-1 items-center rounded-2xl px-1 pb-2 pt-3 active:opacity-70"
      style={{ width: 80, backgroundColor: selected ? colors.accentSoft : "transparent" }}
    >
      <View>
        {app.icon ? (
          <Image source={{ uri: app.icon }} style={{ width: 48, height: 48, borderRadius: 14 }} contentFit="cover" />
        ) : (
          <View className="h-12 w-12 items-center justify-center rounded-2xl bg-surface">
            <Icon icon={Wallet} size={22} tone="muted" />
          </View>
        )}
        {selected ? (
          <View
            className="absolute h-5 w-5 items-center justify-center rounded-full bg-brand"
            style={{ right: -6, top: -6, borderWidth: 2, borderColor: colors.accentSoft }}
          >
            <Check size={11} color={WHITE} strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Txt weight={selected ? "semibold" : "regular"} tone={selected ? "fg" : "muted"} className="mt-1.5 text-center text-xs" numberOfLines={1}>
        {app.name}
      </Txt>
    </Pressable>
  );
}

function Amount({ qr, waitingFor }: { qr: UpiQr; waitingFor: string | null }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { apps, lastApp, amountPaise: before, notice } = usePayDraft();
  const fixed = qr.amountPaise != null;
  const [typed, setTyped] = useState(() => rupeesText(before));
  const [picked, setPicked] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const waiting = waitingFor !== null;

  useEffect(() => {
    if (apps === null) void payDraft.findApps();
  }, [apps]);
  // The keyboard comes up by itself once the screen has settled.
  useEffect(() => {
    if (fixed || waiting) return;
    const timer = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the step opens
  }, []);

  const amountPaise = fixed ? qr.amountPaise : parseRupees(typed.replace(/\.$/, ""));
  const tooMuch = amountPaise != null && amountPaise > MAX_PAISE;
  const list = apps ?? [];
  // The app used last time, or the only one there is. With several and none used yet, you pick.
  const app = list.find((a) => a.id === (picked ?? lastApp)) ?? (list.length === 1 ? list[0] : null);
  const ready = amountPaise != null && !tooMuch && app != null;

  function pay() {
    if (!ready || !app || amountPaise == null) return;
    Keyboard.dismiss();
    void payDraft.pay(user?.id ?? null, qr, amountPaise, app);
  }

  const label =
    amountPaise != null && app
      ? `Pay ${formatPaise(amountPaise)} with ${app.name}`
      : amountPaise == null
        ? "Enter the amount"
        : "Pick a payment app";

  return (
    <Step
      bottom={
        <>
          {tooMuch ? (
            <Txt tone="danger" className="mb-2 text-sm">
              That&apos;s more than a UPI payment can be.
            </Txt>
          ) : notice ? (
            <Txt tone="danger" className="mb-2 text-sm">
              {notice}
            </Txt>
          ) : null}
          {waiting ? (
            <View className="items-center">
              <View className="h-12 flex-row items-center gap-3">
                <ActivityIndicator color={colors.muted} />
                <Txt weight="medium" className="text-base">
                  Waiting for {waitingFor}…
                </Txt>
              </View>
              <Txt tone="faint" className="text-center text-xs">
                Finish paying there. Finlyt picks it up when you&apos;re back.
              </Txt>
              <Pressable onPress={() => payDraft.answer("unknown")} hitSlop={8} className="mt-2 py-1" accessibilityRole="button">
                <Txt weight="medium" tone="accent" className="text-sm">
                  I&apos;m back from {waitingFor}
                </Txt>
              </Pressable>
            </View>
          ) : (
            <>
              <Button label={label} onPress={pay} disabled={!ready} />
              <View className="mt-3 flex-row items-center justify-center gap-1.5">
                <Icon icon={ShieldCheck} size={14} tone="faint" />
                <Txt tone="faint" className="text-xs">
                  Your UPI PIN is entered in {app?.name ?? "the payment app"}. Finlyt never sees it.
                </Txt>
              </View>
            </>
          )}
        </>
      }
    >
      <Animated.View entering={FadeInDown.duration(280)}>
        <Payee qr={qr} />

        <Pressable
          onPress={() => input.current?.focus()}
          disabled={fixed || waiting}
          accessibilityLabel="Amount"
          className="mt-6 flex-row items-center justify-center"
        >
          <Txt weight="bold" tone={amountPaise != null ? "fg" : "faint"} style={{ fontSize: 34, lineHeight: 56 }}>
            ₹
          </Txt>
          {fixed ? (
            <Txt weight="bold" className="ml-1" style={{ fontSize: 48, lineHeight: 56, letterSpacing: -1 }}>
              {formatPaise(qr.amountPaise ?? 0).replace("₹", "")}
            </Txt>
          ) : (
            <TextInput
              ref={input}
              value={typed}
              onChangeText={(v) => setTyped(tidyAmount(v))}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.faint}
              maxLength={10}
              editable={!waiting}
              selectionColor={colors.accent}
              className="ml-1 text-fg"
              style={{ fontFamily: fonts.bold, fontSize: 48, height: 56, minWidth: 34, padding: 0, letterSpacing: -1 }}
            />
          )}
        </Pressable>
        {fixed ? (
          <Txt tone="faint" className="mt-1 text-center text-sm">
            This QR sets the amount.
          </Txt>
        ) : null}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(60).duration(280)}>
        <SectionLabel className="mb-1 mt-8">Pay with</SectionLabel>
        {apps === null ? (
          <View className="h-24 flex-row items-center gap-3">
            <ActivityIndicator color={colors.muted} />
            <Txt tone="muted" className="text-sm">
              Finding your payment apps…
            </Txt>
          </View>
        ) : list.length === 0 ? (
          <Txt tone="muted" className="mt-2 text-sm leading-5">
            No UPI app was found on this phone. Install GPay, PhonePe, Paytm or your bank&apos;s app, then come back.
          </Txt>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            className="-mx-5"
            contentContainerClassName="px-4"
          >
            {list.map((a) => (
              <AppTile key={a.id} app={a} selected={a.id === app?.id} onPress={() => !waiting && setPicked(a.id)} />
            ))}
          </ScrollView>
        )}
      </Animated.View>
    </Step>
  );
}

// ── Back from the payment app ───────────────────────────────────────────────

function DidItGo({ flight }: { flight: Flight }) {
  const app = flight.app.name;
  const payee = payeeLabel(flight.qr);
  return (
    <Step
      center
      bottom={
        <>
          <Button label="Yes, it's paid" onPress={() => payDraft.answer("success")} />
          <Button label="No, it didn't go through" variant="secondary" onPress={() => payDraft.answer("failed")} className="mt-2" />
        </>
      }
    >
      <Animated.View entering={FadeIn.duration(220)}>
        <Badge icon={CircleQuestionMark} />
        <Heading title={flight.asScanned ? `Did your payment reach ${payee}?` : `Did ${formatPaise(flight.amountPaise)} reach ${payee}?`}>
          {flight.outcome === "pending"
            ? `${app} says the payment is still going through. Check ${app} before you answer.`
            : `${app} didn't tell Finlyt how it went. Check ${app} if you're not sure.`}
        </Heading>
        <Txt tone="faint" className="mt-3 text-center text-sm">
          Started {whenLabel(flight.startedAt)} · {app}
        </Txt>
      </Animated.View>
    </Step>
  );
}

function Failed({ flight }: { flight: Flight }) {
  const { user } = useAuth();
  const { apps } = usePayDraft();
  const app = apps?.find((a) => a.id === flight.app.id) ?? { ...flight.app, icon: null };
  // Finlyt filled the amount in. Some apps refuse that; the QR as scanned may still work.
  const canDropAmount = flight.qr.amountPaise == null && !flight.asScanned;

  function retry(asScanned: boolean) {
    void payDraft.pay(user?.id ?? null, flight.qr, flight.amountPaise, app, asScanned);
  }

  function leave() {
    payDraft.settle();
    close();
  }

  return (
    <Step
      bottom={
        <>
          <Button label={`Try again with ${app.name}`} onPress={() => retry(flight.asScanned)} />
          <Button label="Pay with another app" variant="secondary" onPress={payDraft.again} className="mt-2" />
          <Button label="Close" variant="ghost" onPress={leave} className="mt-1" />
        </>
      }
    >
      <Animated.View entering={FadeIn.duration(220)} className="pt-6">
        <Badge icon={CircleX} tone="danger" />
        <Heading title="That payment didn't go through">
          {flight.saidBy === "app" ? `${app.name} said it failed, so nothing is logged.` : "Nothing is logged."}
        </Heading>
      </Animated.View>

      {canDropAmount ? (
        <Animated.View entering={FadeInDown.delay(80).duration(280)} className="mt-7 rounded-3xl bg-surface p-4">
          <Txt weight="semibold" className="text-base">
            Refused straight away?
          </Txt>
          <Txt tone="muted" className="mt-1 text-sm leading-5">
            Some payment apps won&apos;t take an amount filled in by another app. Open the QR without it and type{" "}
            {formatPaise(flight.amountPaise)} in {app.name} yourself.
          </Txt>
          <Pressable onPress={() => retry(true)} hitSlop={8} accessibilityRole="button" className="mt-3 self-start py-1">
            <Txt weight="semibold" tone="accent">
              Open {app.name} without the amount
            </Txt>
          </Pressable>
        </Animated.View>
      ) : null}

      <Pressable onPress={() => payDraft.answer("success")} hitSlop={8} accessibilityRole="button" className="mt-6 self-center py-1">
        <Txt weight="medium" tone="muted" className="text-sm underline">
          It did go through
        </Txt>
      </Pressable>
    </Step>
  );
}

/** The amount was typed in the payment app, so what was typed here is only a first answer. */
function AmountCheck({ flight }: { flight: Flight }) {
  const { colors } = useTheme();
  const [typed, setTyped] = useState(() => rupeesText(flight.amountPaise));
  const amountPaise = parseRupees(typed.replace(/\.$/, ""));
  const ok = amountPaise != null && amountPaise <= MAX_PAISE;
  return (
    <Step
      center
      bottom={<Button label="That's what I paid" onPress={() => ok && payDraft.confirmAmount(amountPaise)} disabled={!ok} />}
    >
      <Badge icon={CircleQuestionMark} />
      <Heading title="How much did you pay?">
        You typed the amount in {flight.app.name} yourself, so Finlyt checks before logging it.
      </Heading>
      <View className="mt-6 flex-row items-center justify-center">
        <Txt weight="bold" tone={amountPaise != null ? "fg" : "faint"} style={{ fontSize: 34, lineHeight: 56 }}>
          ₹
        </Txt>
        <TextInput
          value={typed}
          onChangeText={(v) => setTyped(tidyAmount(v))}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={colors.faint}
          maxLength={10}
          selectionColor={colors.accent}
          className="ml-1 text-fg"
          style={{ fontFamily: fonts.bold, fontSize: 48, height: 56, minWidth: 34, padding: 0, letterSpacing: -1 }}
        />
      </View>
    </Step>
  );
}

// ── Paid: the entry to save ─────────────────────────────────────────────────

/** The payment left the account you say it did, whatever the reading was made with. */
function settleOn(p: Proposal, accountId: number | null, categoryId: number | null): Proposal {
  let out = p;
  if (accountId != null) {
    out = {
      ...out,
      expenses: out.expenses.map((e) => ({ ...e, payments: e.payments.map((x) => ({ ...x, account_id: accountId })) })),
      repayments: out.repayments?.map((r) => (r.treat ? r : { ...r, account_id: accountId })),
    };
  }
  if (categoryId != null && out.expenses.length === 1) {
    out = { ...out, expenses: [{ ...out.expenses[0], category_id: categoryId }] };
  }
  return out;
}

/** More than this card can show or fix (someone unnamed owes part, a payback from a note): the
 *  full check screen takes it. */
function needsFullCheck(p: Proposal): boolean {
  return (
    p.expenses.length + (p.repayments?.length ?? 0) === 0 ||
    entryCount(p) !== p.expenses.length + (p.repayments?.length ?? 0) ||
    p.expenses.some((e) => e.dues.some((d) => !d.person_name.trim()))
  );
}

function Paid({ flight }: { flight: Flight }) {
  const { colors } = useTheme();
  const prefs = usePrefs();
  const { accounts: remembered } = usePayDraft();
  const meta = useMeta();
  const read = useProposeUpi();
  const commit = useCommitLog();

  const app = flight.app.name;
  const payee = payeeLabel(flight.qr);
  const all = meta.data?.accounts ?? [];
  const banks = all.filter((a) => a.kind === "bank");
  // UPI pays from a bank account. (Without one set up, any account can be picked.)
  const choices = banks.length ? banks : all;
  // Asked once per payment app, then remembered; with one bank account there's nothing to ask.
  const account = choices.find((a) => a.id === remembered[flight.app.id]) ?? (choices.length === 1 ? choices[0] : null);
  const usual = all.find((a) => a.is_primary) ?? all[0] ?? null;
  const categories = new Map((meta.data?.categories ?? []).map((c) => [c.id, c]));

  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState("");
  const [reading, setReading] = useState<{ proposal: Proposal; note: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  // A note was just read: the entry changed, so it's shown before it's saved.
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

  type Answer = { proposal: Proposal } | { error: string };

  /** Ask the server what to log for this payment, with or without a note. Nothing is saved. */
  function ask(words: string): Promise<Answer> {
    const from = account ?? usual;
    if (!from) return Promise.resolve({ error: "Add an account in Settings first." });
    return read
      .mutateAsync({
        amount_paise: flight.amountPaise,
        payee_vpa: flight.qr.vpa,
        payee_name: flight.qr.name,
        merchant_code: flight.qr.merchantCode,
        account_id: from.id,
        note: words || undefined,
        paid_at: flight.startedAt,
      })
      .then(
        (proposal): Answer => ({ proposal }),
        (e: Error): Answer => ({ error: e.message }),
      );
  }

  /** Show an answer, unless a newer one was asked for meanwhile. */
  function show(mine: number, words: string, answer: Answer): Proposal | null {
    if (mine !== turn.current) return null;
    if ("error" in answer) {
      setReadError(answer.error);
      return null;
    }
    setReadError(null);
    setReading({ proposal: answer.proposal, note: words });
    setCategoryId(null);
    return answer.proposal;
  }

  async function readPayment(words: string): Promise<Proposal | null> {
    turn.current += 1;
    const mine = turn.current;
    return show(mine, words, await ask(words));
  }

  // As soon as the accounts are known, work out the entry so it's there to look at.
  const ready = usual !== null;
  useEffect(() => {
    if (!ready) return;
    turn.current += 1;
    const mine = turn.current;
    void ask("").then((answer) => {
      show(mine, "", answer);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per payment
  }, [ready]);

  const words = note.trim();
  const shown = reading ? settleOn(reading.proposal, account?.id ?? null, categoryId) : null;
  const expense = shown?.expenses.length === 1 ? shown.expenses[0] : null;
  const askCategory = Boolean(reading?.proposal.ask_category && expense);
  const issues = shown ? [...shown.expenses.flatMap((e) => e.issues), ...(shown.repayments ?? []).flatMap((r) => r.issues)] : [];
  const full = shown ? needsFullCheck(shown) : false;

  function noteLine(text: string): string {
    return payNote({ payee, vpa: flight.qr.vpa, app, ref: flight.ref }, text);
  }

  function openFullCheck(proposal: Proposal, text: string) {
    logDraft.hold({ proposal, input: noteLine(text) });
    payDraft.settle();
    router.replace("/log/review");
  }

  async function readNote() {
    if (!reading || reading.note === words) return;
    setFresh(false);
    const proposal = await readPayment(words);
    if (proposal && words) setFresh(true);
  }

  async function save() {
    setError(null);
    if (!account) {
      setError(`Pick the account ${app} pays from.`);
      return;
    }
    let current = reading;
    let picked = categoryId;
    if (!current || current.note !== words) {
      Keyboard.dismiss();
      setFresh(false);
      const proposal = await readPayment(words);
      if (!proposal) return;
      current = { proposal, note: words };
      picked = null;
      // What a note changed is shown first, unless you've turned the check off and nothing's odd.
      if (words && (prefs.reviewBeforeSave || hasIssues(proposal))) {
        setFresh(true);
        return;
      }
    }
    const proposal = settleOn(current.proposal, account.id, picked);
    if (needsFullCheck(proposal)) {
      openFullCheck(proposal, current.note);
      return;
    }
    const body = proposalToCommit(proposal, noteLine(current.note));
    try {
      const result = await commit.mutateAsync(body);
      payDraft.settle();
      close();
      logDraft.saved({
        message: savedMessage(body),
        expenseIds: result.expense_ids,
        input: "",
        questions: proposal.questions,
        undoable: isUndoable(body),
        habits: result.habits,
        trip: result.trip,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function leaveOut() {
    confirmDelete(
      "Leave this payment out?",
      `${formatPaise(flight.amountPaise)} to ${payee} won't be logged in Finlyt.`,
      () => {
        payDraft.settle();
        close();
      },
      "Leave it out",
    );
  }

  const busy = read.isPending || commit.isPending;

  return (
    <Step
      bottom={
        <>
          {error ? (
            <Txt tone="danger" className="mb-2 text-sm">
              {error}
            </Txt>
          ) : null}
          {readError && !reading ? (
            <Button label="Try again" onPress={() => void readPayment("")} loading={read.isPending} />
          ) : (
            <Button
              label={full ? "Check the details" : `Save ${formatPaise(flight.amountPaise)}`}
              onPress={() => void save()}
              loading={busy}
              disabled={!reading && !readError}
            />
          )}
        </>
      }
    >
      <Animated.View entering={FadeInDown.duration(320)} className="items-center pt-2">
        <Coin size={56} mood="happy" variant="bare" />
        <Txt weight="bold" className="mt-3 text-3xl" style={{ letterSpacing: -0.6 }}>
          Paid {formatPaise(flight.amountPaise)}
        </Txt>
        <Txt tone="muted" className="mt-1 text-center text-base">
          to {payee} · {app}
        </Txt>
        {flight.ref ? (
          <Txt tone="faint" className="mt-0.5 text-xs">
            UPI ref {flight.ref}
          </Txt>
        ) : null}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(80).duration(320)} className="mt-6 rounded-3xl bg-surface p-4">
        <Txt weight="semibold" className="text-base">
          {fresh ? "Here's your note read. Look right?" : "Finlyt will log"}
        </Txt>

        {!shown && !readError ? (
          <View className="mt-3 flex-row items-center gap-3">
            <ActivityIndicator color={colors.muted} />
            <Txt tone="muted" className="text-sm">
              Working out the entry…
            </Txt>
          </View>
        ) : null}

        {readError ? (
          <View className="mt-3 flex-row gap-2">
            <Icon icon={CircleAlert} size={16} tone="muted" />
            <Txt tone="warn" className="flex-1 text-sm leading-5">
              {reading ? `Your note wasn't read: ${readError}` : `${readError} Your payment is kept here until it's logged.`}
            </Txt>
          </View>
        ) : null}

        {shown?.expenses.map((e, i) => {
          const category = e.category_id != null ? categories.get(e.category_id)?.name : undefined;
          const owed = e.dues.filter((d) => d.person_name.trim());
          return (
            <View key={i} className="mt-3 flex-row gap-3">
              <CategoryBadge name={category} size={40} />
              <View className="flex-1">
                <View className="flex-row items-baseline gap-2">
                  <Txt weight="medium" className="flex-1 text-base" numberOfLines={2}>
                    {e.description}
                  </Txt>
                  <Txt weight="semibold" className="text-base">
                    {formatPaise(e.total_paise)}
                  </Txt>
                </View>
                <Txt tone="muted" className="mt-0.5 text-sm">
                  {[whenLabel(e.occurred_at), askCategory && categoryId == null ? null : category].filter(Boolean).join(" · ")}
                </Txt>
                {owed.map((d) => (
                  <Txt key={d.person_name} tone="accent" weight="medium" className="mt-0.5 text-sm">
                    {d.person_name} owes you {formatPaise(d.amount_paise)}
                  </Txt>
                ))}
                {owed.length ? (
                  <Txt tone="muted" className="mt-0.5 text-sm">
                    Your share {formatPaise(e.my_share_paise)}
                  </Txt>
                ) : null}
              </View>
            </View>
          );
        })}

        {(shown?.repayments ?? []).map((r, i) => (
          <View key={`r${i}`} className="mt-3 flex-row gap-3">
            <View className="h-10 w-10 items-center justify-center rounded-full bg-bg">
              <Icon icon={HandCoins} size={18} tone="muted" />
            </View>
            <View className="flex-1">
              <View className="flex-row items-baseline gap-2">
                <Txt weight="medium" className="flex-1 text-base" numberOfLines={2}>
                  Paying {r.person_name} back
                </Txt>
                <Txt weight="semibold" className="text-base">
                  {formatPaise(r.amount_paise)}
                </Txt>
              </View>
              <Txt tone="muted" className="mt-0.5 text-sm">
                {r.owed_paise > 0 ? `You owe ${r.person_name} ${formatPaise(r.owed_paise)}. Not counted as spending.` : "Not counted as spending."}
              </Txt>
            </View>
          </View>
        ))}

        {issues.map((issue, i) => (
          <View key={`i${i}`} className="mt-2 flex-row gap-2">
            <Icon icon={CircleAlert} size={16} tone="muted" />
            <Txt tone="warn" className="flex-1 text-sm leading-5">
              {issue}
            </Txt>
          </View>
        ))}
        {(shown?.questions ?? []).map((question, i) => (
          <View key={`q${i}`} className="mt-2 flex-row gap-2">
            <Icon icon={CircleQuestionMark} size={16} tone="muted" />
            <Txt tone="muted" className="flex-1 text-sm leading-5">
              {question}
            </Txt>
          </View>
        ))}
        {full && shown ? (
          <Txt tone="muted" className="mt-3 text-sm leading-5">
            There&apos;s more here than this card can show. Check the details to finish it.
          </Txt>
        ) : null}

        {shown ? (
          <Pressable
            onPress={() => openFullCheck(shown, reading?.note ?? "")}
            accessibilityRole="button"
            hitSlop={8}
            className="mt-3 flex-row items-center gap-1.5 self-start py-1"
          >
            <Icon icon={Pencil} size={15} tone="accent" />
            <Txt weight="medium" tone="accent" className="text-sm">
              Something&apos;s off? Edit details
            </Txt>
          </Pressable>
        ) : null}
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(140).duration(320)}>
        {account && !changing ? (
          <View className="mt-4 flex-row items-center gap-3 px-1">
            <Icon icon={Wallet} size={18} tone="muted" />
            <Txt className="flex-1 text-base">
              Paid from <Txt weight="semibold">{account.name}</Txt>
            </Txt>
            {choices.length > 1 ? (
              <Pressable onPress={() => setChanging(true)} hitSlop={10} accessibilityRole="button" className="py-1">
                <Txt weight="medium" tone="accent" className="text-sm">
                  Change
                </Txt>
              </Pressable>
            ) : null}
          </View>
        ) : choices.length ? (
          <>
            <Txt weight="semibold" className="mb-3 mt-6 text-base">
              Which account does {app} pay from?
            </Txt>
            <View className="flex-row flex-wrap">
              {choices.map((a) => (
                <Chip
                  key={a.id}
                  label={a.name}
                  selected={a.id === account?.id}
                  onPress={() => {
                    payDraft.rememberAccount(flight.app.id, a.id);
                    setChanging(false);
                    setError(null);
                  }}
                />
              ))}
            </View>
            <Txt tone="faint" className="text-sm">
              Finlyt remembers this for {app}. You can change it on any payment.
            </Txt>
          </>
        ) : null}

        {askCategory ? (
          <>
            <Txt weight="semibold" className="mb-1 mt-6 text-base">
              What was it for?
            </Txt>
            <Txt tone="faint" className="mb-3 text-sm">
              Pick one, or say it in the note. Left alone, it goes in {categories.get(expense?.category_id ?? -1)?.name ?? "Other"}.
            </Txt>
            <View className="flex-row flex-wrap">
              {(meta.data?.categories ?? [])
                .filter((c) => !c.hidden)
                .map((c) => (
                  <Chip key={c.id} label={c.name} selected={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
                ))}
            </View>
          </>
        ) : null}

        <Txt weight="semibold" className="mb-3 mt-6 text-base">
          Add a note <Txt tone="faint">(optional)</Txt>
        </Txt>
        <TextInput
          value={note}
          onChangeText={(v) => {
            setNote(v);
            setError(null);
          }}
          onSubmitEditing={() => void readNote()}
          placeholder="dinner, split with Rahul"
          placeholderTextColor={colors.faint}
          returnKeyType="done"
          maxLength={500}
          className="h-12 rounded-2xl bg-surface px-4 text-base text-fg"
          style={{ fontFamily: fonts.regular }}
        />
        <Txt tone="faint" className="mt-2 text-sm">
          What it was for, or who owes you part of it.
        </Txt>

        <Pressable onPress={leaveOut} hitSlop={8} accessibilityRole="button" className="mt-7 self-center py-1">
          <Txt weight="medium" tone="muted" className="text-sm underline">
            Don&apos;t log this payment
          </Txt>
        </Pressable>
      </Animated.View>
    </Step>
  );
}
