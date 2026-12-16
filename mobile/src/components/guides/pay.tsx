// The Scan & pay guide: the pill on Home → Google's scanner → the Scan & pay sheet over Home
// (amount, what for, app; components/pay-sheet.tsx) → the UPI PIN in the payment app → the "Paid"
// sheet. Drawn at a real phone's size (components/phone.tsx) after those screens, with a made-up
// shop, amount and account; payment apps are named, never drawn with their logos. Redraw when
// those screens change.
import {
  ArrowLeft,
  ArrowUp,
  Check,
  CircleQuestionMark,
  Delete,
  History as HistoryIcon,
  House,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  ScanQrCode,
  Share2,
  ShieldCheck,
  Target,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { AskIcon } from "@/components/ask-icon";
import { Coin, Wordmark } from "@/components/brand";
import { CategoryBadge } from "@/components/category-icon";
import { STATUS_H, Tap } from "@/components/phone";
import { Button, Icon, SectionLabel, Txt, type IconType } from "@/components/ui";
import { BRAND, useTheme } from "@/lib/theme";

import { SHOP, SHOP_UPI } from "./share";
import type { Guide } from "./types";

const PAID = "₹120";

// ── Home ────────────────────────────────────────────────────────────────────

const TODAY: [string, string, string, string][] = [
  ["Chai", "Food", "9:10 am · Cash", "₹40"],
  ["Auto to office", "Transport", "9:40 am · UPI", "₹110"],
  ["Milk and bread", "Groceries", "8:05 am · UPI", "₹60"],
];

const TABS: [string, IconType][] = [
  ["Home", House],
  ["Ask", AskIcon],
  ["Plan", Target],
  ["History", HistoryIcon],
];

/** Finlyt's Home, today's spending, the Scan & pay pill above the box, and the tab bar. */
function HomeScreen({ tap = true }: { tap?: boolean }) {
  const { colors } = useTheme();
  const pill = (
    <View className="min-h-11 flex-row items-center gap-2 rounded-full bg-accent-soft px-4">
      <Icon icon={ScanQrCode} size={18} tone="accent" />
      <Txt weight="semibold" tone="accent" className="text-sm">
        Scan & pay
      </Txt>
    </View>
  );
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
      <View className="flex-1 px-5">
        <Txt tone="muted" className="mt-6 text-sm">
          Spent today
        </Txt>
        <Txt weight="bold" className="mt-1 text-5xl" style={{ letterSpacing: -1.2 }}>
          ₹210
        </Txt>
        <View className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface">
          <View className="h-1.5 rounded-full" style={{ width: "42%", backgroundColor: colors.chart }} />
        </View>
        <Txt tone="muted" className="mt-2 text-sm">
          ₹290 left of today&apos;s ₹500
        </Txt>
        <View className="mt-5 flex-row gap-3">
          {[
            ["This month", "₹8,450"],
            ["Owed to you", "₹600"],
          ].map(([label, value]) => (
            <View key={label} className="flex-1 rounded-3xl bg-surface px-4 py-3.5">
              <Txt tone="muted" className="text-xs">
                {label}
              </Txt>
              <Txt weight="semibold" className="mt-1 text-xl">
                {value}
              </Txt>
            </View>
          ))}
        </View>
        <SectionLabel className="mb-1 mt-6">Today</SectionLabel>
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
        <View className="flex-1" />
        <View className="mb-2 self-start">{tap ? <Tap radius={30} hand="side">{pill}</Tap> : pill}</View>
        <View className="mb-2 flex-row items-center rounded-[28px] bg-surface p-1.5">
          <View className="h-11 w-11 items-center justify-center">
            <Plus size={22} color={colors.muted} strokeWidth={1.75} />
          </View>
          <Txt tone="faint" className="flex-1 pl-1 text-base" numberOfLines={1}>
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

// ── Google's scanner ────────────────────────────────────────────────────────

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

/** The four white corners of the viewfinder. */
function Viewfinder({ size }: { size: number }) {
  const arm = 34;
  const line = {
    position: "absolute" as const,
    width: arm,
    height: arm,
    borderColor: "#FFFFFF",
  };
  return (
    <View pointerEvents="none" style={{ position: "absolute", width: size, height: size }}>
      <View
        style={[
          line,
          {
            top: 0,
            left: 0,
            borderTopWidth: 4,
            borderLeftWidth: 4,
            borderTopLeftRadius: 18,
          },
        ]}
      />
      <View
        style={[
          line,
          {
            top: 0,
            right: 0,
            borderTopWidth: 4,
            borderRightWidth: 4,
            borderTopRightRadius: 18,
          },
        ]}
      />
      <View
        style={[
          line,
          {
            bottom: 0,
            left: 0,
            borderBottomWidth: 4,
            borderLeftWidth: 4,
            borderBottomLeftRadius: 18,
          },
        ]}
      />
      <View
        style={[
          line,
          {
            bottom: 0,
            right: 0,
            borderBottomWidth: 4,
            borderRightWidth: 4,
            borderBottomRightRadius: 18,
          },
        ]}
      />
    </View>
  );
}

/** Google's scanner over the camera, pointed at the QR stand on a shop's counter. */
function ScannerScreen() {
  return (
    <View className="flex-1" style={{ backgroundColor: "#1B1814" }}>
      {/* The shop behind: a wall, a shelf and the counter, out of focus. */}
      <View style={[StyleSheet.absoluteFill, { top: -STATUS_H }]}>
        <View style={{ height: "46%", backgroundColor: "#2C2620" }} />
        <View style={{ height: 14, backgroundColor: "#3A3128" }} />
        <View style={{ flex: 1, backgroundColor: "#4A3B2C" }} />
      </View>
      <View className="h-14 flex-row items-center justify-between px-4">
        <X size={26} color="#FFFFFF" strokeWidth={2} />
        <Zap size={22} color="#FFFFFF" strokeWidth={2} />
      </View>
      <View className="flex-1 items-center justify-center">
        <View className="items-center justify-center" style={{ width: 270, height: 330 }}>
          <View className="items-center rounded-3xl bg-white px-6 pb-5 pt-5">
            <Txt weight="semibold" className="text-sm" style={{ color: "#0B1033" }}>
              Scan and pay with any UPI app
            </Txt>
            <View className="mt-3">
              <FakeQr size={176} />
            </View>
            <Txt weight="semibold" className="mt-3 text-base" style={{ color: "#0B1033" }}>
              {SHOP}
            </Txt>
            <Txt className="text-xs" style={{ color: "#626679" }}>
              {SHOP_UPI}
            </Txt>
          </View>
          <Viewfinder size={300} />
        </View>
      </View>
      <View className="items-center pb-16">
        <View className="rounded-full px-4 py-2" style={{ backgroundColor: "rgba(0,0,0,0.55)" }}>
          <Txt className="text-sm" style={{ color: "#FFFFFF" }}>
            Point your camera at a QR code
          </Txt>
        </View>
      </View>
    </View>
  );
}

// ── Scan & pay: who, how much, what for, which app ──────────────────────────

// Payment apps are named, never drawn: a letter on a colour stands in for each icon.
const APPS: [string, string, string][] = [
  ["G", "GPay", "#7A8CF0"],
  ["P", "PhonePe", "#9B7BD8"],
  ["P", "Paytm", "#4FA3D9"],
  ["B", "Bank app", "#8A8F9E"],
];

function AppTile({ letter, name, hue, chosen }: { letter: string; name: string; hue: string; chosen: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      className="mr-1 items-center rounded-2xl px-1 pb-2 pt-2.5"
      style={{ width: 76, backgroundColor: chosen ? colors.accentSoft : "transparent" }}
    >
      <View>
        <View className="items-center justify-center" style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: hue }}>
          <Txt weight="semibold" className="text-lg" style={{ color: "#FFFFFF" }}>
            {letter}
          </Txt>
        </View>
        {chosen ? (
          <View
            className="absolute h-5 w-5 items-center justify-center rounded-full bg-brand"
            style={{ right: -6, top: -6, borderWidth: 2, borderColor: colors.accentSoft }}
          >
            <Check size={11} color="#FFFFFF" strokeWidth={3} />
          </View>
        ) : null}
      </View>
      <Txt weight={chosen ? "semibold" : "regular"} tone={chosen ? "fg" : "muted"} className="mt-1 text-center text-xs" numberOfLines={1}>
        {name}
      </Txt>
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
    <View className="flex-1">
      <View style={StyleSheet.absoluteFill}>
        <HomeScreen tap={false} />
      </View>
      <View style={[StyleSheet.absoluteFill, { top: -STATUS_H, backgroundColor: "rgba(0,0,0,0.5)" }]} />
      <View className="absolute bottom-0 left-0 right-0">
        <View className="rounded-t-3xl bg-bg px-5 pb-4 pt-5">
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
              <AppTile key={name} letter={letter} name={name} hue={hue} chosen={i === 0} />
            ))}
          </View>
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
      </View>
    </View>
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
    <View className="flex-1">
      <View style={StyleSheet.absoluteFill}>
        <HomeScreen tap={false} />
      </View>
      <View style={[StyleSheet.absoluteFill, { top: -STATUS_H, backgroundColor: "rgba(0,0,0,0.5)" }]} />
      <View className="absolute bottom-0 left-0 right-0 rounded-t-3xl bg-bg px-5 pb-8 pt-5">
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
        <View className="mt-3">
          <Tap>
            <Button label={`Save ${PAID}`} onPress={() => {}} />
          </Tap>
        </View>
        <Txt weight="medium" tone="muted" className="mt-4 self-center text-sm">
          Don&apos;t log this payment
        </Txt>
      </View>
    </View>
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
      text: "Pay a shop's UPI QR from Finlyt and it's logged as you pay. The button is just above the box on Home, and in the + menu.",
      screen: <HomeScreen />,
    },
    {
      kind: "step",
      title: "Point at the QR",
      text: "Google's scanner opens. Point it at the shop's UPI QR code.",
      screen: <ScannerScreen />,
      dark: true,
    },
    {
      kind: "step",
      title: "Amount, app, Pay",
      text: "Type the amount (a QR with an amount fills it in), say what it's for if you like, pick the app to pay with, and tap Pay.",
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
        tip(Wallet, "The first time with each app, Finlyt asks which account it pays from, and remembers it."),
        tip(ScanQrCode, "Also a home-screen widget, and in the menu when you long-press Finlyt's icon."),
        tip(Share2, "If nothing works, pay in the app as usual and share the payment screen to Finlyt."),
      ],
    },
  ],
};
