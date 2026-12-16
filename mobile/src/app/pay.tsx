// Scan & pay: scan a UPI QR, type the amount, pick a payment app that's on the phone (GPay,
// PhonePe, Paytm, a bank's app), pay there, and come back to the entry ready to save. Finlyt
// never handles the money or the UPI PIN: it opens the app with the payee and amount filled in
// and reads what the app says afterwards.
//
// This page has the steps before paying, following lib/pay-draft:
//   amount      a QR was scanned: how much, and with which app
//   (waiting)   you're in the payment app; this page sits behind it
// Once the app hands back, the page closes and a half-height sheet over Home
// (components/pay-sheet) asks how it went if the app didn't say, and shows the entry to save.
// Opened from Home (the Scan & pay button, + → Scan & pay), the widget and the app-icon shortcut,
// all of which scan first and only come here once a QR was read.
import { Image } from "expo-image";
import { router } from "expo-router";
import { Check, ScanQrCode, ShieldCheck, Wallet } from "lucide-react-native";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Keyboard, Pressable, ScrollView, TextInput, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";

import { KeyboardAware } from "@/components/keyboard";
import { Button, Icon, SectionLabel, Txt, type IconType } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { formatPaise, parseRupees } from "@/lib/money";
import { MAX_PAISE, payeeLabel, rupeesText, tidyAmount, type UpiQr } from "@/lib/pay";
import { payDraft, usePayDraft } from "@/lib/pay-draft";
import { fonts, useTheme, WHITE } from "@/lib/theme";

import type { UpiApp } from "../../modules/upi-pay";

function close() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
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

  // Someone else's payment is never shown.
  useEffect(() => {
    void payDraft.restore(user?.id ?? null);
  }, [user?.id]);

  // Back from the payment app: the sheet over Home (components/pay-sheet) takes it from there,
  // so this page closes.
  const answered = flight !== null && flight.outcome !== "waiting";
  useEffect(() => {
    if (answered) close();
  }, [answered]);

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
          <Button
            label="How it works"
            variant="ghost"
            onPress={() => router.push({ pathname: "/guide", params: { ids: "pay" } })}
            className="mt-1"
          />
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
