// The Scan & pay guide, as in 0.1.10: the Scan & pay tile on Home → the camera, full screen → the
// amount, what for and which app in a sheet a little over half the screen (components/pay-sheet.tsx)
// → the UPI PIN in the payment app → the "Paid" sheet. Drawn at a real phone's size (components/phone.tsx) after those screens, with a made-up
// shop, amount and account; payment apps are named, never drawn with their logos. Redraw when
// those screens change.
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleQuestionMark,
  Flashlight,
  Delete,
  Ellipsis,
  History as HistoryIcon,
  House,
  LayoutGrid,
  Mic,
  Pencil,
  Receipt,
  RefreshCw,
  ScanQrCode,
  ShieldCheck,
  Target,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { AskIcon } from "@/components/ask-icon";
import { Coin, Wordmark } from "@/components/brand";
import { CategoryBadge } from "@/components/category-icon";
import { MonthLine, TodayHero } from "@/components/home-summary";
import { SCREEN_H, STATUS_H, Tap } from "@/components/phone";
import { Button, Icon, SectionLabel, Txt, type IconType } from "@/components/ui";
import { BRAND, useTheme } from "@/lib/theme";
import type { PlanStatus } from "@/lib/types";

import { SHOP, SHOP_UPI } from "./share";
import type { Guide } from "./types";

const PAID = "₹120";
/** The Scan & pay sheet's least height: a little over half the screen, as pay-sheet sets it. */
const SHEET_MIN = Math.round(SCREEN_H * 0.6);

// ── Home ────────────────────────────────────────────────────────────────────

const TODAY: [string, string, string, string][] = [
  ["Chai", "Food", "9:10 am · Cash", "₹30"],
  ["Milk and bread", "Groceries", "8:05 am · UPI", "₹40"],
];

/** Today's limit and what's left, for the top card (only the fields it reads). */
const PLAN = { today_limit_paise: 65000, today_left_paise: 58000, today_is_big_day: false } as PlanStatus;

const ADD: [IconType, string, string][] = [
  [ScanQrCode, "Scan & pay", "Pay a UPI QR"],
  [Receipt, "Scan a bill", "Read a receipt"],
  [Ellipsis, "More", "SMS or a form"],
];

const TABS: [string, IconType][] = [
  ["Home", House],
  ["Ask", AskIcon],
  ["Plan", Target],
  ["History", HistoryIcon],
];

/** One of Home's three "Add an expense" buttons, as home-summary.tsx draws them. */
function AddTile({ icon, label, hint }: { icon: IconType; label: string; hint: string }) {
  return (
    <View className="items-center rounded-3xl bg-surface px-2 pb-3.5 pt-4">
      <View className="h-12 w-12 items-center justify-center rounded-full bg-accent-soft">
        <Icon icon={icon} size={24} tone="accent" />
      </View>
      <Txt weight="semibold" className="mt-2.5 text-center text-sm">
        {label}
      </Txt>
      <Txt tone="muted" className="mt-0.5 text-center text-xs" numberOfLines={1}>
        {hint}
      </Txt>
    </View>
  );
}

/** Finlyt's Home: what's left today, the three ways to add, today's list, the month, the box. */
function HomeScreen({ tap = true }: { tap?: boolean }) {
  const { colors } = useTheme();
  return (
    <View className="flex-1 bg-bg">
      <View className="flex-row items-center justify-between pl-5 pr-4 pt-2">
        <Wordmark height={30} />
        <View className="h-9 w-9 items-center justify-center rounded-full bg-accent-soft">
          <Txt weight="semibold" tone="accent" className="text-base">
            A
          </Txt>
        </View>
      </View>
      <View className="flex-1 overflow-hidden px-5">
        <TodayHero spentPaise={7000} plan={PLAN} />
        <SectionLabel className="mb-3 mt-7">Add an expense</SectionLabel>
        <View className="flex-row gap-3">
          {ADD.map(([icon, label, hint], i) => (
            <View key={label} className="flex-1">
              {tap && i === 0 ? (
                <Tap radius={30} gap={6}>
                  <AddTile icon={icon} label={label} hint={hint} />
                </Tap>
              ) : (
                <AddTile icon={icon} label={label} hint={hint} />
              )}
            </View>
          ))}
        </View>
        <View className="mt-8 flex-row items-center justify-between">
          <SectionLabel>Today</SectionLabel>
          <View className="flex-row items-center gap-0.5">
            <Txt weight="medium" tone="accent" className="text-sm">
              See all
            </Txt>
            <Icon icon={ChevronRight} size={16} tone="accent" />
          </View>
        </View>
        <View className="mt-2">
          {TODAY.map(([title, category, when, amount]) => (
            <View key={title} className="min-h-14 flex-row items-center gap-3 py-2.5">
              <CategoryBadge name={category} />
              <View className="flex-1">
                <Txt weight="medium" className="text-base" numberOfLines={1}>
                  {title}
                </Txt>
                <Txt tone="muted" className="mt-0.5 text-sm" numberOfLines={1}>
                  {when}
                </Txt>
              </View>
              <Txt weight="semibold" className="text-base">
                {amount}
              </Txt>
            </View>
          ))}
        </View>
        <SectionLabel className="mb-3 mt-8">This month</SectionLabel>
        <MonthLine monthPaise={834000} monthLabel="December" budgetPaise={2000000} owedToMePaise={0} iOwePaise={0} />
      </View>
      <View className="px-4 pb-2 pt-2">
        <View className="flex-row items-center rounded-[28px] bg-surface p-1.5">
          <Txt tone="faint" className="flex-1 pl-3 text-base" numberOfLines={1}>
            Type what you spent, like “chai 40”
          </Txt>
          <View className="h-11 w-11 items-center justify-center">
            <Mic size={22} color={colors.muted} strokeWidth={1.75} />
          </View>
          <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: BRAND, opacity: 0.3 }}>
            <ArrowUp size={22} color="#FFFFFF" strokeWidth={2} />
          </View>
        </View>
      </View>
      <View className="flex-row border-t border-line bg-bg pb-5 pt-2">
        {TABS.map(([label, TabIcon], i) => (
          <View key={label} className="flex-1 items-center gap-1">
            <View className="h-8 items-center justify-center">
              <TabIcon size={24} color={i === 0 ? colors.chart : colors.muted} strokeWidth={i === 0 ? 2.1 : 1.75} />
            </View>
            <Txt weight={i === 0 ? "semibold" : "medium"} tone={i === 0 ? "accent" : "muted"} className="text-xs">
              {label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A screen under a half-height sheet: Home, dimmed, and the sheet's contents at the bottom. */
function OverHome({ children }: { children: ReactNode }) {
  return (
    <View className="flex-1">
      <View style={StyleSheet.absoluteFill}>
        <HomeScreen tap={false} />
      </View>
      <View style={[StyleSheet.absoluteFill, { top: -STATUS_H, backgroundColor: "rgba(0,0,0,0.5)" }]} />
      <View className="absolute bottom-0 left-0 right-0">{children}</View>
    </View>
  );
}

// ── The camera ──────────────────────────────────────────────────────────────

// A made-up QR code: the three corner squares of a real one around noise that encodes nothing.
const QR_N = 25;

function makeQr(): boolean[][] {
  let seed = 20261216;
  const random = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const grid = Array.from({ length: QR_N }, () => Array.from({ length: QR_N }, () => random() > 0.52));
  const corner = (ox: number, oy: number) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = ox + dx;
        const y = oy + dy;
        if (x < 0 || y < 0 || x >= QR_N || y >= QR_N) continue;
        const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const edge = dx === 0 || dx === 6 || dy === 0 || dy === 6;
        const middle = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        grid[y][x] = inside && (edge || middle);
      }
    }
  };
  corner(0, 0);
  corner(QR_N - 7, 0);
  corner(0, QR_N - 7);
  return grid;
}

/** Each row of the QR as runs of dark squares, so it's a few dozen rectangles, not hundreds. */
const QR_RUNS: { x: number; y: number; w: number }[] = makeQr().flatMap((row, y) => {
  const runs: { x: number; y: number; w: number }[] = [];
  let start = -1;
  row.forEach((on, x) => {
    if (on && start < 0) start = x;
    if ((!on || x === QR_N - 1) && start >= 0) {
      runs.push({ x: start, y, w: (on ? x + 1 : x) - start });
      start = -1;
    }
  });
  return runs;
});

function FakeQr({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${QR_N} ${QR_N}`}>
      {QR_RUNS.map((r, i) => (
        <Rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill="#0B1033" />
      ))}
    </Svg>
  );
}

const DIM = "rgba(0,0,0,0.62)";
const SOFT_WHITE = "rgba(255,255,255,0.78)";
const SIDE = 290;

/** The corners of the square to aim at, just outside it, as the camera screen draws them. */
const CORNERS = [
  { top: -3, left: -3, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 },
  { top: -3, right: -3, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 },
  { bottom: -3, left: -3, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 },
  { bottom: -3, right: -3, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 },
];

function CameraButton({ icon }: { icon: IconType }) {
  return (
    <View className="h-11 w-11 items-center justify-center rounded-full" style={{ backgroundColor: "rgba(255,255,255,0.16)" }}>
      <Icon icon={icon} size={22} color="#FFFFFF" />
    </View>
  );
}

/** Scan & pay's camera, full screen, pointed at the QR stand on a shop's counter. */
function CameraScreen() {
  return (
    <View style={[StyleSheet.absoluteFill, { top: -STATUS_H }]}>
      {/* The shop: a wall and the counter, out of focus, and the QR stand right in the square. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "#2C2620" }]} />
      <View style={[StyleSheet.absoluteFill, { top: "60%", backgroundColor: "#4A3B2C" }]} />
      <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <View className="items-center rounded-2xl bg-white px-4 pb-3 pt-3">
          <Txt weight="semibold" style={{ color: "#0B1033", fontSize: 10 }}>
            Scan and pay with any UPI app
          </Txt>
          <View className="mt-2">
            <FakeQr size={150} />
          </View>
          <Txt weight="semibold" className="mt-2 text-sm" style={{ color: "#0B1033" }}>
            {SHOP}
          </Txt>
        </View>
      </View>

      {/* The dimmed frame around the square, what to do above it, the way out below. */}
      <View style={StyleSheet.absoluteFill}>
        <View className="flex-1 items-center justify-end px-8 pb-7" style={{ backgroundColor: DIM }}>
          <Txt weight="semibold" tone="onBrand" className="text-center text-xl">
            Scan the shop&apos;s UPI QR
          </Txt>
          <Txt className="mt-1 text-center text-sm leading-5" style={{ color: SOFT_WHITE }}>
            Fit the QR inside the square. Finlyt reads it and asks the amount.
          </Txt>
        </View>
        <View className="flex-row" style={{ height: SIDE }}>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
          <View style={{ width: SIDE }}>
            {CORNERS.map((corner, i) => (
              <View key={i} style={{ position: "absolute", width: 40, height: 40, borderColor: "#FFFFFF", ...corner }} />
            ))}
          </View>
          <View className="flex-1" style={{ backgroundColor: DIM }} />
        </View>
        <View className="flex-1 flex-row items-end justify-center gap-4 pb-10" style={{ backgroundColor: DIM }}>
          {["Use Google's scanner", "How it works"].map((label) => (
            <Txt key={label} weight="medium" className="px-2 py-1 text-sm" style={{ color: SOFT_WHITE }}>
              {label}
            </Txt>
          ))}
        </View>
      </View>

      <View className="absolute flex-row justify-between" style={{ top: STATUS_H + 8, left: 16, right: 16 }}>
        <CameraButton icon={X} />
        <CameraButton icon={Flashlight} />
      </View>
    </View>
  );
}

// ── Scan & pay: who, how much, what for, which app ──────────────────────────

// Payment apps are named, never drawn: a letter on a colour stands in for each icon.
// The row scrolls in the app; four fit, and the last is "Other app" (Android's own chooser).
const APPS: [string, string, string][] = [
  ["G", "GPay", "#7A8CF0"],
  ["P", "PhonePe", "#9B7BD8"],
  ["B", "Bank app", "#8A8F9E"],
];

function AppTile({
  letter,
  name,
  hue,
  chosen = false,
  isDefault = false,
}: {
  letter?: string;
  name: string;
  hue?: string;
  chosen?: boolean;
  isDefault?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      className="mr-1 items-center rounded-2xl px-1 pb-2 pt-2.5"
      style={{ width: 76, backgroundColor: chosen ? colors.accentSoft : "transparent" }}
    >
      <View>
        {letter ? (
          <View className="items-center justify-center" style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: hue }}>
            <Txt weight="semibold" className="text-lg" style={{ color: "#FFFFFF" }}>
              {letter}
            </Txt>
          </View>
        ) : (
          <View className="h-11 w-11 items-center justify-center rounded-2xl bg-surface">
            <Icon icon={LayoutGrid} size={20} tone="muted" />
          </View>
        )}
        {chosen ? (
          <View
            className="absolute h-5 w-5 items-center justify-center rounded-full bg-brand"
            style={{ right: -6, top: -6, borderWidth: 2, borderColor: colors.accentSoft }}
          >
            <Check size={11} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Txt
        weight={chosen ? "semibold" : "regular"}
        tone={chosen ? "fg" : "muted"}
        className="mt-1 text-center text-xs"
        numberOfLines={1}
      >
        {name}
      </Txt>
      {isDefault ? (
        <Txt weight="medium" tone="accent" className="text-center" style={{ fontSize: 10 }}>
          Default
        </Txt>
      ) : null}
    </View>
  );
}

/** Android's switch, on, in the app's colours (ui.tsx Toggle). */
function SwitchOn() {
  return (
    <View className="h-8 w-10 justify-center">
      <View className="h-3.5 w-9 rounded-full" style={{ backgroundColor: BRAND, opacity: 0.5 }} />
      <View
        className="absolute right-0 h-5 w-5 rounded-full"
        style={{
          backgroundColor: "#FFFFFF",
          elevation: 3,
          shadowColor: "#000",
          shadowOpacity: 0.3,
          shadowRadius: 2,
          shadowOffset: { width: 0, height: 1 },
        }}
      />
    </View>
  );
}

/** Android's number keyboard, which comes up by itself for the amount. */
function NumberPad() {
  const { colors } = useTheme();
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [".", "0", "del"],
  ];
  return (
    <View className="bg-surface px-1.5 pb-8 pt-2">
      {rows.map((row, r) => (
        <View key={r} className="flex-row">
          {row.map((key) => (
            <View key={key} className="m-1 h-11 flex-1 items-center justify-center rounded-xl bg-bg">
              {key === "del" ? <Delete size={20} color={colors.fg} strokeWidth={1.75} /> : <Txt className="text-xl">{key}</Txt>}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The Scan & pay sheet over Home: who, how much, what for, which app, and Pay, above the keyboard. */
function AmountSheet() {
  const { colors } = useTheme();
  return (
    <OverHome>
      {/* The keyboard is below it, so the sheet's least height counts without it. */}
      <View className="rounded-t-3xl bg-bg px-5 pb-4 pt-5" style={{ minHeight: SHEET_MIN - 40 }}>
        <View className="flex-row items-center gap-3">
          <View className="h-11 w-11 items-center justify-center rounded-full bg-accent-soft">
            <Txt weight="bold" tone="accent" className="text-lg">
              G
            </Txt>
          </View>
          <View className="flex-1">
            <Txt tone="muted" className="text-xs">
              Paying
            </Txt>
            <Txt weight="semibold" className="text-base" numberOfLines={1}>
              {SHOP}
            </Txt>
            <Txt tone="faint" className="text-xs" numberOfLines={1}>
              {SHOP_UPI}
            </Txt>
          </View>
        </View>
        <View className="mt-3 h-16 flex-row items-center justify-center rounded-2xl bg-surface">
          <Txt weight="bold" style={{ fontSize: 28 }}>
            ₹
          </Txt>
          <Txt weight="bold" className="ml-1" style={{ fontSize: 32, letterSpacing: -0.6 }}>
            120
          </Txt>
          <View className="ml-0.5 h-8 w-0.5 rounded-full" style={{ backgroundColor: colors.accent }} />
        </View>
        <View className="mt-3 h-12 justify-center rounded-2xl bg-surface px-4">
          <Txt className="text-base" style={{ color: colors.faint }} numberOfLines={1}>
            What for? (optional) e.g. dinner, split with Rahul
          </Txt>
        </View>
        <View className="-mx-1 mt-2 flex-row">
          {APPS.map(([letter, name, hue], i) => (
            <AppTile key={name} letter={letter} name={name} hue={hue} chosen={i === 0} isDefault={i === 0} />
          ))}
          <AppTile name="Other app" />
        </View>
        <View className="mt-1 flex-row items-center justify-between px-1">
          <Txt tone="muted" className="flex-1 text-sm">
            Always pay with GPay
          </Txt>
          <SwitchOn />
        </View>
        <View className="grow" />
        <View className="mt-3">
          <Tap>
            <Button label={`Pay ${PAID} with GPay`} onPress={() => {}} />
          </Tap>
        </View>
        <View className="mt-2.5 flex-row items-center justify-center gap-1.5">
          <Icon icon={ShieldCheck} size={13} tone="faint" />
          <Txt tone="faint" className="text-xs">
            Your UPI PIN is entered in GPay. Finlyt never sees it.
          </Txt>
        </View>
      </View>
      <NumberPad />
    </OverHome>
  );
}

// ── The payment app's PIN screen ────────────────────────────────────────────

/** The UPI PIN screen a payment app shows: who, how much, the PIN and its keypad. Drawn plain. */
function PinScreen() {
  const { colors } = useTheme();
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"];
  return (
    <View className="flex-1 bg-bg">
      <View className="flex-row items-center justify-between border-b border-line px-5 py-4">
        <Txt weight="semibold" className="text-base">
          Your bank
        </Txt>
        <Txt tone="muted" className="text-sm">
          XXXX1234
        </Txt>
      </View>
      <View className="flex-row justify-between px-5 pt-4">
        <Txt tone="muted" className="text-sm">
          To: {SHOP}
        </Txt>
        <Txt weight="semibold" className="text-base">
          {PAID}.00
        </Txt>
      </View>
      <Txt weight="semibold" tone="muted" className="mt-12 text-center text-sm" style={{ letterSpacing: 1.2 }}>
        ENTER 6-DIGIT UPI PIN
      </Txt>
      <View className="mt-5 flex-row justify-center gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} className="w-6 items-center">
            <View className="h-3 w-3 rounded-full bg-fg" />
            <View className="mt-2 h-0.5 w-6 rounded-full bg-line" />
          </View>
        ))}
      </View>
      <View className="flex-1" />
      <View className="flex-row flex-wrap bg-surface px-2 pb-8 pt-2">
        {keys.map((key) => (
          <View key={key} className="items-center justify-center" style={{ width: "33.33%", height: 62 }}>
            {key === "del" ? (
              <Delete size={24} color={colors.fg} strokeWidth={1.75} />
            ) : key === "ok" ? (
              <Tap>
                <View className="h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: BRAND }}>
                  <Check size={24} color="#FFFFFF" strokeWidth={2.6} />
                </View>
              </Tap>
            ) : (
              <Txt className="text-2xl">{key}</Txt>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

// ── Back in Finlyt: the "Paid" sheet over Home ──────────────────────────────

/** Home with the sheet that comes up after paying: what Finlyt will log, the account, a note, Save. */
function PaidSheet() {
  const { colors } = useTheme();
  return (
    <OverHome>
      <View className="rounded-t-3xl bg-bg px-5 pb-8 pt-5" style={{ minHeight: SHEET_MIN }}>
        <View className="flex-row items-center gap-3">
          <Coin size={40} mood="happy" variant="bare" />
          <View className="flex-1">
            <Txt weight="bold" className="text-xl" style={{ letterSpacing: -0.4 }}>
              Paid {PAID}
            </Txt>
            <Txt tone="muted" className="text-sm" numberOfLines={1}>
              to {SHOP} · GPay
            </Txt>
          </View>
        </View>
        <View className="mt-4 rounded-3xl bg-surface p-4">
          <Txt weight="semibold" tone="muted" className="text-xs uppercase" style={{ letterSpacing: 0.6 }}>
            Finlyt will log
          </Txt>
          <View className="mt-3 flex-row gap-3">
            <CategoryBadge name="Food" size={36} />
            <View className="flex-1">
              <View className="flex-row items-baseline gap-2">
                <Txt weight="medium" className="flex-1 text-base" numberOfLines={1}>
                  {SHOP}
                </Txt>
                <Txt weight="semibold" className="text-base">
                  {PAID}
                </Txt>
              </View>
              <Txt tone="muted" className="mt-0.5 text-sm">
                2:32 pm · Food
              </Txt>
            </View>
          </View>
          <View className="mt-2 flex-row items-center gap-1.5 self-start py-1">
            <Icon icon={Pencil} size={15} tone="accent" />
            <Txt weight="medium" tone="accent" className="text-sm">
              Edit details
            </Txt>
          </View>
        </View>
        <View className="mt-3 flex-row items-center gap-2.5 px-1">
          <Icon icon={Wallet} size={17} tone="muted" />
          <Txt className="flex-1 text-sm">
            Paid from{" "}
            <Txt weight="semibold" className="text-sm">
              Bank
            </Txt>
          </Txt>
          <Txt weight="medium" tone="accent" className="text-sm">
            Change
          </Txt>
        </View>
        <View className="mt-3 h-12 justify-center rounded-2xl bg-surface px-4">
          <Txt className="text-base" style={{ color: colors.faint }} numberOfLines={1}>
            Add a note: dinner, split with Rahul
          </Txt>
        </View>
        <View className="grow" />
        <View className="mt-3">
          <Tap>
            <Button label={`Save ${PAID}`} onPress={() => {}} />
          </Tap>
        </View>
        <Txt weight="medium" tone="muted" className="mt-4 self-center text-sm">
          Don&apos;t log this payment
        </Txt>
      </View>
    </OverHome>
  );
}

const tip = (icon: LucideIcon, text: string) => ({ icon, text });

export const payGuide: Guide = {
  id: "pay",
  title: "Scan & pay",
  icon: ScanQrCode,
  cards: [
    {
      kind: "step",
      title: "Tap Scan & pay",
      text: "Pay a shop's UPI QR from Finlyt and it's logged as you pay. It's the first button under Add an expense on Home.",
      screen: <HomeScreen />,
    },
    {
      kind: "step",
      title: "Fit the QR in the square",
      text: "The camera opens full screen. Hold the shop's UPI QR inside the square and Finlyt reads it.",
      screen: <CameraScreen />,
      dark: true,
    },
    {
      kind: "step",
      title: "Amount, app, Pay",
      text: "Type the amount, say what it's for if you like, pick the app and tap Pay. Switch on Always pay with to make it your default.",
      screen: <AmountSheet />,
    },
    {
      kind: "step",
      title: "Enter your PIN there",
      text: "GPay, or the app you picked, opens with the shop and amount filled in. Enter your UPI PIN as usual. Finlyt never sees it.",
      screen: <PinScreen />,
    },
    {
      kind: "step",
      title: "Back in Finlyt, save",
      text: "Finlyt shows what it will log and which account paid. Add a note if you like, such as who owes you part, and save.",
      screen: <PaidSheet />,
    },
    {
      kind: "tips",
      title: "Good to know",
      tips: [
        tip(CircleQuestionMark, "If the payment app doesn't say how it went, Finlyt asks whether the money reached the shop."),
        tip(
          RefreshCw,
          "Didn't go through? Try again, open the app without the amount and type it there, or pay with another app.",
        ),
        tip(LayoutGrid, "Your app not in the row? Other app lets Android show every app that can pay."),
        tip(Wallet, "The first time with each app, Finlyt asks which account it pays from, and remembers it."),
        tip(ScanQrCode, "Left before saving? A blue Finish your payment card on Home takes you back to it."),
      ],
    },
  ],
};
