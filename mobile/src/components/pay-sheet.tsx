// Scan & pay: the camera full screen, then the rest in a sheet over Home a little over half the
// screen (the user asked for both). One step at a time, following lib/pay-draft:
//   scan        the camera, full screen, looking for a UPI QR (builds before 0.1.10: Google's
//               full-screen scanner instead, and the sheet opens on the amount)
//   amount      who's being paid, how much, what for (optional), which payment app, Pay
//   waiting     you're in the payment app
//   did it go?  the app didn't say how it went (many don't), so Finlyt asks
//   failed      it didn't go through: try again, another app, or without the amount filled in
//   how much?   the amount was typed in the payment app, so Finlyt asks what was paid
//   paid        the entry Finlyt will log, the account it left, the note, Save
// Putting it away after paying keeps the payment: Home's button reads "Finish your ₹X payment"
// until it's logged or left out. Before paying, it drops the scan. Mounted once, by the tabs layout.
import { Image } from "expo-image";
import { router } from "expo-router";
import {
  Check,
  CircleAlert,
  LayoutGrid,
  CircleQuestionMark,
  CircleX,
  Flashlight,
  FlashlightOff,
  HandCoins,
  Pencil,
  ScanQrCode,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/lib/auth";
import { camera } from "@/lib/camera";
import { confirmDelete } from "@/lib/ask-sheet";
import { whenLabel } from "@/lib/dates";
import { entryCount, hasIssues, isUndoable, proposalToCommit, savedMessage } from "@/lib/log";
import { logDraft } from "@/lib/log-draft";
import { formatPaise, parseRupees } from "@/lib/money";
import { MAX_PAISE, payeeLabel, payNote, rupeesText, tidyAmount, type UpiQr } from "@/lib/pay";
import { OTHER_APP, payDraft, preselected, usePayDraft, type Flight } from "@/lib/pay-draft";
import { usePrefs } from "@/lib/prefs";
import { useCommitLog, useMeta, useProposeUpi } from "@/lib/queries";
import { fonts, useTheme, WHITE } from "@/lib/theme";
import type { Proposal } from "@/lib/types";

import type { UpiApp } from "../../modules/upi-pay";
import { Coin } from "./brand";
import { CategoryBadge } from "./category-icon";
import { Button, Chip, Icon, Sheet, Toggle, Txt, type IconType } from "./ui";


export function PaySheet() {
  const { flight, open, settled, scanning, qr } = usePayDraft();
  const visible = open && !settled && (scanning || qr !== null || flight !== null);

  // Logged or left out: forgotten once the sheet has faded (so it doesn't go blank on its way out).
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => payDraft.done(), 400);
    return () => clearTimeout(timer);
  }, [settled]);

  const scan = scanning && !flight;
  let body: ReactNode = null;
  if (flight?.outcome === "waiting") {
    body = <Waiting flight={flight} />;
  } else if (!flight && qr) {
    body = <Amount key={qr.link} qr={qr} />;
  } else if (flight?.outcome === "success") {
    body = flight.asScanned ? <HowMuch flight={flight} /> : <Paid key={flight.startedAt} flight={flight} />;
  } else if (flight?.outcome === "failed") {
    body = <Failed flight={flight} />;
  } else if (flight) {
    body = <DidItGo flight={flight} />;
  }

  return (
    <>
      <Scanner visible={visible && scan} />
      <Sheet visible={visible && !scan} onClose={payDraft.hide} minHeight={0.6}>
        {body}
      </Sheet>
    </>
  );
}

/** "the payment app" → "The payment app", for the start of a sentence. */
function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** An icon and a title on one line, with a line under it: the top of each step. */
function Top({ icon, tone = "accent", title, children }: { icon: IconType; tone?: "accent" | "danger"; title: string; children?: ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <View className={`h-11 w-11 items-center justify-center rounded-full ${tone === "accent" ? "bg-accent-soft" : "bg-surface"}`}>
        <Icon icon={icon} size={22} tone={tone} />
      </View>
      <View className="flex-1">
        <Txt weight="semibold" className="text-lg leading-6">
          {title}
        </Txt>
        {children ? (
          <Txt tone="muted" className="mt-1 text-sm leading-5">
            {children}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

function Link({ label, onPress, tone = "accent" }: { label: string; onPress: () => void; tone?: "accent" | "muted" }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" className="mt-3 self-center py-1">
      <Txt weight="medium" tone={tone} className="text-sm">
        {label}
      </Txt>
    </Pressable>
  );
}

// ── The camera, full screen ─────────────────────────────────────────────────

/** Everything but the square to aim at is dimmed. */
const DIM = "rgba(0,0,0,0.62)";
const SOFT_WHITE = "rgba(255,255,255,0.78)";

/** A round button over the camera: close, the torch. */
function CameraButton({ icon, label, onPress }: { icon: IconType; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      className="h-11 w-11 items-center justify-center rounded-full active:opacity-70"
      style={{ backgroundColor: "rgba(255,255,255,0.16)" }}
    >
      <Icon icon={icon} size={22} color={WHITE} />
    </Pressable>
  );
}

/** A link in white, under the square. */
function CameraLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" className="px-2 py-1 active:opacity-70">
      <Txt weight="medium" className="text-sm" style={{ color: SOFT_WHITE }}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Its own full-screen window over everything; back closes it, as ✕ does. */
function Scanner({ visible }: { visible: boolean }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={payDraft.hide} statusBarTranslucent navigationBarTranslucent>
      {/* Only while it's up, so the camera is let go as soon as it closes. */}
      {visible ? <ScanScreen /> : <View className="flex-1 bg-black" />}
    </Modal>
  );
}

function ScanScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [error, setError] = useState<string | null>(null);
  const [torch, setTorch] = useState(false);
  const read = useRef(false);
  const permission = camera?.useCameraPermissions();
  const [status, ask] = permission ?? [null, null];
  const side = Math.min(width - 72, 290);

  // Ask for the camera the first time; after a "no", the screen offers settings or Google's scanner.
  useEffect(() => {
    if (status && !status.granted && status.canAskAgain) void ask?.();
  }, [status, ask]);

  function useFull() {
    void payDraft.fullScanner().then((r) => r.error && logDraft.notice(r.error));
  }

  if (!camera) return null;
  const { CameraView } = camera;
  const granted = status?.granted === true;
  const denied = status !== null && !status.granted && !status.canAskAgain;

  return (
    <View className="flex-1 bg-black">
      {granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => {
            if (read.current) return;
            const result = payDraft.scanned(data);
            if (result.error) {
              setError(result.error);
              // Give the next QR a chance after a moment.
              read.current = true;
              setTimeout(() => (read.current = false), 1500);
            } else {
              read.current = true;
            }
          }}
          onMountError={({ message }) => setError(message)}
        />
      ) : null}

      {/* The dimmed frame around the square, with what to do above it and the way out below. */}
      <View style={StyleSheet.absoluteFill}>
        <View className="flex-1 items-center justify-end px-8 pb-7" style={{ backgroundColor: DIM }}>
          <Txt weight="semibold" tone="onBrand" className="text-center text-xl">
            Scan the shop&apos;s UPI QR
          </Txt>
          <Txt className="mt-1 text-center text-sm leading-5" style={{ color: SOFT_WHITE }}>
            Fit the QR inside the square. Finlyt reads it and asks the amount.
          </Txt>
        </View>
        <View className="flex-row" style={{ height: side }}>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
          <View style={{ width: side }} className="items-center justify-center">
            {granted ? (
              // The corners of the square, just outside it.
              [
                { top: -3, left: -3, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 },
                { top: -3, right: -3, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 },
                { bottom: -3, left: -3, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 },
                { bottom: -3, right: -3, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 },
              ].map((corner, i) => (
                <View key={i} pointerEvents="none" style={{ position: "absolute", width: 40, height: 40, borderColor: WHITE, ...corner }} />
              ))
            ) : (
              <View className="items-center px-6">
                <Icon icon={ScanQrCode} size={36} color={WHITE} />
                <Txt tone="onBrand" className="mt-3 text-center text-sm leading-5">
                  {denied ? "Finlyt can't use the camera. Allow it in settings, or use Google's scanner." : "Allow the camera to scan."}
                </Txt>
              </View>
            )}
          </View>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
        </View>
        <View className="flex-1 items-center px-8 pt-6" style={{ backgroundColor: DIM, paddingBottom: insets.bottom + 20 }}>
          {error ? (
            <View className="rounded-full px-4 py-2" style={{ backgroundColor: "rgba(0,0,0,0.6)" }}>
              <Txt className="text-center text-sm" style={{ color: "#FF8A80" }}>
                {error}
              </Txt>
            </View>
          ) : null}
          {denied ? <Button label="Open settings" variant="secondary" onPress={() => void Linking.openSettings()} className="mt-4 self-stretch" /> : null}
          <View className="flex-1" />
          <View className="flex-row justify-center gap-4">
            <CameraLink label="Use Google's scanner" onPress={useFull} />
            <CameraLink
              label="How it works"
              onPress={() => {
                payDraft.hide();
                router.push({ pathname: "/guide", params: { ids: "pay" } });
              }}
            />
          </View>
        </View>
      </View>

      {/* Close and the torch, over the top. */}
      <View className="absolute flex-row justify-between" style={{ top: insets.top + 8, left: 16, right: 16 }}>
        <CameraButton icon={X} label="Close the scanner" onPress={payDraft.hide} />
        {granted ? (
          <CameraButton
            icon={torch ? FlashlightOff : Flashlight}
            label={torch ? "Turn the torch off" : "Turn the torch on"}
            onPress={() => setTorch((on) => !on)}
          />
        ) : null}
      </View>
    </View>
  );
}

// ── How much, what for, and with which app ──────────────────────────────────

function AppTile({ app, selected, isDefault, onPress }: { app: UpiApp; selected: boolean; isDefault: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Pay with ${app.name}`}
      className="mr-1 items-center rounded-2xl px-1 pb-2 pt-2.5 active:opacity-70"
      style={{ width: 76, backgroundColor: selected ? colors.accentSoft : "transparent" }}
    >
      <View>
        {app.icon ? (
          <Image source={{ uri: app.icon }} style={{ width: 44, height: 44, borderRadius: 13 }} contentFit="cover" />
        ) : (
          <View className="h-11 w-11 items-center justify-center rounded-2xl bg-surface">
            <Icon icon={app.id === OTHER_APP.id ? LayoutGrid : Wallet} size={20} tone="muted" />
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
      <Txt weight={selected ? "semibold" : "regular"} tone={selected ? "fg" : "muted"} className="mt-1 text-center text-xs" numberOfLines={1}>
        {app.name}
      </Txt>
      {isDefault ? (
        <Txt weight="medium" tone="accent" className="text-center" style={{ fontSize: 10 }}>
          Default
        </Txt>
      ) : null}
    </Pressable>
  );
}

function Amount({ qr }: { qr: UpiQr }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { apps, lastApp, defaultApp, amountPaise: before, notice, note } = usePayDraft();
  const fixed = qr.amountPaise != null;
  const [typed, setTyped] = useState(() => rupeesText(before));
  const [picked, setPicked] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (apps === null) void payDraft.findApps();
  }, [apps]);
  // The keyboard comes up by itself once the sheet has settled.
  useEffect(() => {
    if (fixed) return;
    const timer = setTimeout(() => input.current?.focus(), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the step opens
  }, []);

  const amountPaise = fixed ? qr.amountPaise : parseRupees(typed.replace(/\.$/, ""));
  const tooMuch = amountPaise != null && amountPaise > MAX_PAISE;
  const list = apps ?? [];
  // Your default, else the app used last, else the only one. With several and neither, you pick.
  const app = picked === OTHER_APP.id ? OTHER_APP : (list.find((a) => a.id === picked) ?? preselected(list, defaultApp, lastApp));
  const ready = amountPaise != null && !tooMuch && app != null;
  const initial = (qr.name ?? qr.vpa).trim().charAt(0).toUpperCase();

  function pay() {
    if (!ready || !app || amountPaise == null) return;
    Keyboard.dismiss();
    void payDraft.pay(user?.id ?? null, qr, amountPaise, app);
  }

  return (
    <View className="grow">
      {/* Who, and how much, on one line. */}
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-full bg-accent-soft">
          <Txt weight="bold" tone="accent" className="text-lg">
            {initial}
          </Txt>
        </View>
        <View className="flex-1">
          <Txt tone="muted" className="text-xs">
            Paying
          </Txt>
          <Txt weight="semibold" className="text-base" numberOfLines={1}>
            {payeeLabel(qr)}
          </Txt>
          {qr.name ? (
            <Txt tone="faint" className="text-xs" numberOfLines={1}>
              {qr.vpa}
            </Txt>
          ) : null}
        </View>
      </View>

      <Pressable
        onPress={() => input.current?.focus()}
        disabled={fixed}
        accessibilityLabel="Amount"
        className="mt-3 h-16 flex-row items-center justify-center rounded-2xl bg-surface"
      >
        <Txt weight="bold" tone={amountPaise != null ? "fg" : "faint"} style={{ fontSize: 28 }}>
          ₹
        </Txt>
        {fixed ? (
          <Txt weight="bold" className="ml-1" style={{ fontSize: 32, letterSpacing: -0.6 }}>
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
            selectionColor={colors.accent}
            className="ml-1 text-fg"
            style={{ fontFamily: fonts.bold, fontSize: 32, minWidth: 30, padding: 0, letterSpacing: -0.6 }}
          />
        )}
      </Pressable>
      {fixed ? (
        <Txt tone="faint" className="mt-1 text-center text-xs">
          This QR sets the amount.
        </Txt>
      ) : null}

      <TextInput
        value={note}
        onChangeText={payDraft.setNote}
        placeholder="What for? (optional) e.g. dinner, split with Rahul"
        placeholderTextColor={colors.faint}
        returnKeyType="done"
        maxLength={500}
        className="mt-3 h-12 rounded-2xl bg-surface px-4 text-base text-fg"
        style={{ fontFamily: fonts.regular }}
      />

      {apps === null ? (
        <View className="mt-3 h-20 flex-row items-center gap-3">
          <ActivityIndicator color={colors.muted} />
          <Txt tone="muted" className="text-sm">
            Finding your payment apps…
          </Txt>
        </View>
      ) : (
        // Every app Finlyt found, then "Other app": Android's own chooser, for one it can't see.
        // A ScrollView grows by default: in the taller sheet the row took the spare room and the
        // chosen tile stretched down to the switch. It keeps its own height.
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="-mx-1 mt-2"
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ alignItems: "flex-start" }}
        >
          {[...list, OTHER_APP].map((a) => (
            <AppTile key={a.id || "other"} app={a} selected={a.id === app?.id} isDefault={a.id !== "" && a.id === defaultApp} onPress={() => setPicked(a.id)} />
          ))}
        </ScrollView>
      )}
      {app && app.id !== OTHER_APP.id && list.length > 1 ? (
        <View className="mt-1 flex-row items-center justify-between px-1">
          <Txt tone="muted" className="flex-1 text-sm">
            Always pay with {app.name}
          </Txt>
          <Toggle
            value={defaultApp === app.id}
            onChange={(on) => payDraft.setDefaultApp(on ? app.id : null)}
            label={`Always pay with ${app.name}`}
          />
        </View>
      ) : null}

      {/* The sheet is a little over half the screen: Pay sits at its foot. */}
      <View className="grow" />
      {tooMuch ? (
        <Txt tone="danger" className="mt-2 text-sm">
          That&apos;s more than a UPI payment can be.
        </Txt>
      ) : notice ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {notice}
        </Txt>
      ) : null}
      <Button
        label={
          amountPaise != null && app
            ? `Pay ${formatPaise(amountPaise)} with ${app.name}`
            : amountPaise == null
              ? "Enter the amount"
              : "Pick a payment app"
        }
        onPress={pay}
        disabled={!ready}
        className="mt-3"
      />
      <View className="mt-2.5 flex-row items-center justify-center gap-1.5">
        <Icon icon={ShieldCheck} size={13} tone="faint" />
        <Txt tone="faint" className="text-xs">
          Your UPI PIN is entered in {app?.name ?? "the payment app"}. Finlyt never sees it.
        </Txt>
      </View>
    </View>
  );
}

// ── In the payment app ──────────────────────────────────────────────────────

function Waiting({ flight }: { flight: Flight }) {
  const { colors } = useTheme();
  const app = flight.app.name;
  return (
    <View className="grow items-center justify-center py-2">
      <ActivityIndicator color={colors.accent} />
      <Txt weight="semibold" className="mt-3 text-lg">
        Waiting for {app}…
      </Txt>
      <Txt tone="muted" className="mt-1 text-center text-sm">
        Finish paying {payeeLabel(flight.qr)} there. Finlyt picks it up when you&apos;re back.
      </Txt>
      <Link label={`I'm back from ${app}`} onPress={() => payDraft.answer("unknown")} />
    </View>
  );
}

// ── The app didn't say how it went ──────────────────────────────────────────

function DidItGo({ flight }: { flight: Flight }) {
  const app = flight.app.name;
  const payee = payeeLabel(flight.qr);
  return (
    <View className="grow">
      <Top
        icon={CircleQuestionMark}
        title={flight.asScanned ? `Did your payment reach ${payee}?` : `Did ${formatPaise(flight.amountPaise)} reach ${payee}?`}
      >
        {flight.outcome === "pending"
          ? `${cap(app)} says it's still going through. Check ${app} before you answer.`
          : `${cap(app)} didn't tell Finlyt how it went. Check ${app} if you're not sure.`}
      </Top>
      <View className="grow" />
      <Button label="Yes, it's paid" onPress={() => payDraft.answer("success")} className="mt-5" />
      <Button label="No, it didn't go through" variant="secondary" onPress={() => payDraft.answer("failed")} className="mt-2" />
    </View>
  );
}

// ── It didn't go through ────────────────────────────────────────────────────

function Failed({ flight }: { flight: Flight }) {
  const { user } = useAuth();
  const { apps } = usePayDraft();
  const app = apps?.find((a) => a.id === flight.app.id) ?? { ...flight.app, icon: null };
  // Finlyt filled the amount in. Some apps refuse that; the QR as scanned may still work.
  const canDropAmount = flight.qr.amountPaise == null && !flight.asScanned;

  // The sheet shows "Waiting for …" while the app is open.
  function retry(asScanned: boolean) {
    void payDraft.pay(user?.id ?? null, flight.qr, flight.amountPaise, app, asScanned);
  }

  return (
    <View className="grow">
      <Top icon={CircleX} tone="danger" title="That payment didn't go through">
        {flight.saidBy === "app" ? `${cap(app.name)} said it failed, so nothing is logged.` : "Nothing is logged."}
        {canDropAmount ? ` If ${app.name} refused straight away, try it without the amount and type ${formatPaise(flight.amountPaise)} there.` : ""}
      </Top>
      <View className="grow" />
      <Button label={`Try again with ${app.name}`} onPress={() => retry(flight.asScanned)} className="mt-5" />
      {canDropAmount ? (
        <Button label={`Open ${app.name} without the amount`} variant="secondary" onPress={() => retry(true)} className="mt-2" />
      ) : null}
      <Button label="Pay with another app" variant="secondary" onPress={payDraft.again} className="mt-2" />
      <Link label="It did go through" tone="muted" onPress={() => payDraft.answer("success")} />
    </View>
  );
}

// ── How much was typed in the payment app ───────────────────────────────────

function HowMuch({ flight }: { flight: Flight }) {
  const { colors } = useTheme();
  const [typed, setTyped] = useState(() => rupeesText(flight.amountPaise));
  const amountPaise = parseRupees(typed.replace(/\.$/, ""));
  const ok = amountPaise != null && amountPaise <= MAX_PAISE;
  return (
    <View className="grow">
      <Top icon={CircleQuestionMark} title="How much did you pay?">
        You typed it in {flight.app.name}, so Finlyt checks before logging it.
      </Top>
      <View className="mt-4 h-16 flex-row items-center justify-center rounded-2xl bg-surface">
        <Txt weight="bold" tone={amountPaise != null ? "fg" : "faint"} style={{ fontSize: 28 }}>
          ₹
        </Txt>
        <TextInput
          value={typed}
          onChangeText={(v) => setTyped(tidyAmount(v))}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={colors.faint}
          maxLength={10}
          autoFocus
          selectionColor={colors.accent}
          className="ml-1 text-fg"
          style={{ fontFamily: fonts.bold, fontSize: 32, minWidth: 30, padding: 0 }}
        />
      </View>
      <View className="grow" />
      <Button
        label="That's what I paid"
        onPress={() => ok && amountPaise != null && payDraft.confirmAmount(amountPaise)}
        disabled={!ok}
        className="mt-4"
      />
    </View>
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

/** More than this sheet can show or fix (someone unnamed owes part, a payback from a note): the
 *  full check screen takes it. */
function needsFullCheck(p: Proposal): boolean {
  return (
    p.expenses.length + (p.repayments?.length ?? 0) === 0 ||
    entryCount(p) !== p.expenses.length + (p.repayments?.length ?? 0) ||
    p.expenses.some((e) => e.dues.some((d) => !d.person_name.trim()))
  );
}

type Answer = { proposal: Proposal } | { error: string };

function Paid({ flight }: { flight: Flight }) {
  const { colors } = useTheme();
  const prefs = usePrefs();
  const { accounts: remembered, note } = usePayDraft();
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
  const [reading, setReading] = useState<{ proposal: Proposal; note: string } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  // A note was just read: the entry changed, so it's shown before it's saved.
  const [fresh, setFresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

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

  // As soon as the accounts are known, work out the entry so it's there to look at. A note kept
  // from before the sheet was put away is read with it.
  const ready = usual !== null;
  useEffect(() => {
    if (!ready) return;
    turn.current += 1;
    const mine = turn.current;
    const words = payDraft.get().note.trim();
    void ask(words).then((answer) => {
      show(mine, words, answer);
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
    router.push("/log/review");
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
      logDraft.saved({
        message: savedMessage(body),
        expenseIds: result.expense_ids,
        input: "",
        questions: proposal.questions,
        undoable: isUndoable(body),
        habits: result.habits,
        trip: result.trip,
      });
      // Home is where the "Saved" toast and Undo are.
      router.dismissTo("/");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function leaveOut() {
    confirmDelete(
      "Leave this payment out?",
      `${formatPaise(flight.amountPaise)} to ${payee} won't be logged in Finlyt.`,
      () => payDraft.settle(),
      "Leave it out",
    );
  }

  const busy = read.isPending || commit.isPending;

  return (
    <View className="grow">
      {/* What happened, in one row. */}
      <View className="flex-row items-center gap-3">
        <Coin size={40} mood="happy" variant="bare" />
        <View className="flex-1">
          <Txt weight="bold" className="text-xl" style={{ letterSpacing: -0.4 }}>
            Paid {formatPaise(flight.amountPaise)}
          </Txt>
          <Txt tone="muted" className="text-sm" numberOfLines={1}>
            to {payee}
            {flight.app.id ? ` · ${app}` : ""}
          </Txt>
        </View>
      </View>

      {/* Everything else scrolls if a note made the entry long; the button stays put. */}
      <ScrollView
        style={{ maxHeight: 340, flexGrow: 0 }}
        className="mt-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View className="rounded-3xl bg-surface p-4">
          <Txt weight="semibold" tone="muted" className="text-xs uppercase" style={{ letterSpacing: 0.6 }}>
            {fresh ? "Your note, read. Look right?" : "Finlyt will log"}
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
                <CategoryBadge name={category} size={36} />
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
                </View>
              </View>
            );
          })}

          {(shown?.repayments ?? []).map((r, i) => (
            <View key={`r${i}`} className="mt-3 flex-row gap-3">
              <View className="h-9 w-9 items-center justify-center rounded-full bg-bg">
                <Icon icon={HandCoins} size={17} tone="muted" />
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
                  Not counted as spending.
                </Txt>
              </View>
            </View>
          ))}

          {[...issues, ...(shown?.questions ?? [])].map((line, i) => (
            <View key={`i${i}`} className="mt-2 flex-row gap-2">
              <Icon icon={CircleAlert} size={15} tone="muted" />
              <Txt tone="warn" className="flex-1 text-sm leading-5">
                {line}
              </Txt>
            </View>
          ))}
          {full && shown ? (
            <Txt tone="muted" className="mt-2 text-sm leading-5">
              There&apos;s more here than fits. Check the details to finish it.
            </Txt>
          ) : null}

          {shown ? (
            <Pressable
              onPress={() => openFullCheck(shown, reading?.note ?? "")}
              accessibilityRole="button"
              hitSlop={8}
              className="mt-2 flex-row items-center gap-1.5 self-start py-1"
            >
              <Icon icon={Pencil} size={14} tone="accent" />
              <Txt weight="medium" tone="accent" className="text-sm">
                Edit details
              </Txt>
            </Pressable>
          ) : null}
        </View>

        {/* The account: one line once known, chips the first time with an app. */}
        {account && !changing ? (
          <View className="mt-3 flex-row items-center gap-2.5 px-1">
            <Icon icon={Wallet} size={17} tone="muted" />
            <Txt className="flex-1 text-sm">
              Paid from <Txt weight="semibold" className="text-sm">{account.name}</Txt>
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
          <View className="mt-4">
            <Txt weight="semibold" className="mb-2 text-sm">
              Which account does {app} pay from? <Txt tone="faint" className="text-sm">Finlyt remembers it.</Txt>
            </Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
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
            </ScrollView>
          </View>
        ) : null}

        {/* Nothing said what it was for: one row of categories to tap. */}
        {askCategory ? (
          <View className="mt-3">
            <Txt weight="semibold" className="mb-2 text-sm">
              What was it for?{" "}
              <Txt tone="faint" className="text-sm">
                Else {categories.get(expense?.category_id ?? -1)?.name ?? "Other"}.
              </Txt>
            </Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {(meta.data?.categories ?? [])
                .filter((c) => !c.hidden)
                .map((c) => (
                  <Chip key={c.id} label={c.name} selected={categoryId === c.id} onPress={() => setCategoryId(categoryId === c.id ? null : c.id)} />
                ))}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>

      <TextInput
        value={note}
        onChangeText={(v) => {
          payDraft.setNote(v);
          setError(null);
        }}
        onSubmitEditing={() => void readNote()}
        placeholder="Add a note: dinner, split with Rahul"
        placeholderTextColor={colors.faint}
        returnKeyType="done"
        maxLength={500}
        className="mt-3 h-12 rounded-2xl bg-surface px-4 text-base text-fg"
        style={{ fontFamily: fonts.regular }}
      />

      <View className="grow" />
      {error ? (
        <Txt tone="danger" className="mt-2 text-sm">
          {error}
        </Txt>
      ) : null}
      {readError && !reading ? (
        <Button label="Try again" onPress={() => void readPayment(words)} loading={read.isPending} className="mt-3" />
      ) : (
        <Button
          label={full ? "Check the details" : `Save ${formatPaise(flight.amountPaise)}`}
          onPress={() => void save()}
          loading={busy}
          disabled={!reading && !readError}
          className="mt-3"
        />
      )}
      <Link label="Don't log this payment" tone="muted" onPress={leaveOut} />
    </View>
  );
}
