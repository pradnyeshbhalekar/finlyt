// Settings → Scan & pay (and "How it works" on the Scan & pay screen): a quick guide to paying a
// shop's UPI QR from Finlyt, so the payment is logged as it's made. The phones are drawn after the
// real screens (app/pay.tsx), with a made-up shop, amount and account; the payment apps are named
// but never drawn with their logos. Change the drawings when those screens change.
import { router } from "expo-router";
import {
  ArrowUp,
  Check,
  CircleQuestionMark,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  ScanQrCode,
  Share2,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react-native";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import Svg, { Rect } from "react-native-svg";

import { Coin, Wordmark } from "@/components/brand";
import { categoryIcon } from "@/components/category-icon";
import { GuideIntro, GuideNotes, GuideStep, MockLine, MockText, Phone, Tap } from "@/components/guide";
import { Button, Icon } from "@/components/ui";
import { BRAND, useTheme } from "@/lib/theme";

const SHOP = "Green Leaf Cafe";
const SHOP_UPI = "greenleafcafe@upi";

/** Step 1: the bottom of Home: the Scan & pay pill just above the log box. */
function HomeScreen() {
  const { colors } = useTheme();
  const rows: [string, number, string][] = [
    ["Food", 74, "₹60"],
    ["Transport", 58, "₹150"],
    ["Groceries", 88, "₹420"],
  ];
  return (
    <View className="flex-1 px-3">
      <View className="ml-1 mt-1">
        <Wordmark height={16} />
      </View>
      <View className="mt-3 rounded-2xl bg-surface p-3">
        <MockLine width={44} height={4} />
        <MockText size={18} weight="bold" style={{ lineHeight: 24, marginTop: 6 }}>
          ₹630
        </MockText>
        <View className="mt-2 h-1.5 rounded-full bg-bg">
          <View className="h-1.5 w-2/5 rounded-full bg-brand" />
        </View>
      </View>
      {rows.map(([category, width, amount]) => (
        <View key={category} className="mt-3 flex-row items-center gap-2 px-1">
          <View className="h-6 w-6 items-center justify-center rounded-full bg-surface">
            <Icon icon={categoryIcon(category)} size={11} tone="muted" />
          </View>
          <View className="flex-1">
            <MockLine width={width} />
          </View>
          <MockText size={9} weight="medium">
            {amount}
          </MockText>
        </View>
      ))}
      <View className="flex-1" />
      <View className="mb-2 self-start">
        <Tap hand="side">
          <View className="h-7 flex-row items-center gap-1.5 rounded-full bg-accent-soft px-3">
            <ScanQrCode size={12} color={colors.accent} strokeWidth={2} />
            <MockText size={10} weight="semibold" tone="accent">
              Scan & pay
            </MockText>
          </View>
        </Tap>
      </View>
      <View className="mb-2 h-9 flex-row items-center gap-2 rounded-full bg-surface pl-2.5 pr-1">
        <Plus size={13} color={colors.muted} strokeWidth={2} />
        <MockText size={9} tone="faint" style={{ flex: 1 }}>
          Type what you spent
        </MockText>
        <Mic size={12} color={colors.muted} strokeWidth={2} />
        <View className="h-7 w-7 items-center justify-center rounded-full bg-brand">
          <ArrowUp size={12} color="#FFFFFF" strokeWidth={2.4} />
        </View>
      </View>
    </View>
  );
}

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

/** The four white corners of a viewfinder around the QR. */
function Viewfinder({ size, children }: { size: number; children: ReactNode }) {
  const arm = 18;
  const line = { position: "absolute" as const, width: arm, height: arm, borderColor: "#FFFFFF" };
  return (
    <View className="items-center justify-center" style={{ width: size, height: size }}>
      <View style={[line, { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 10 }]} />
      <View style={[line, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 10 }]} />
      <View style={[line, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 10 }]} />
      <View style={[line, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 10 }]} />
      {children}
    </View>
  );
}

/** Step 2: Google's scanner, pointed at a shop's QR stand. */
function ScannerScreen() {
  return (
    <View className="flex-1 px-4">
      <View className="flex-row items-center justify-between pt-1">
        <X size={14} color="#FFFFFF" strokeWidth={2} />
        <MockText size={10} weight="medium" color="#FFFFFF">
          Scan a QR code
        </MockText>
        <View style={{ width: 14 }} />
      </View>
      <View className="flex-1 items-center justify-center">
        <Viewfinder size={150}>
          <View className="items-center rounded-xl bg-white px-2.5 pb-1.5 pt-2.5">
            <FakeQr size={96} />
            <MockText size={8} weight="semibold" color="#0B1033" style={{ marginTop: 4 }}>
              {SHOP}
            </MockText>
          </View>
        </Viewfinder>
      </View>
      <MockText size={9} color="#BDBDC4" center style={{ paddingBottom: 14 }}>
        Point your camera at a QR code
      </MockText>
    </View>
  );
}

// Payment apps are named, never drawn: a letter on a colour stands in for each icon.
const APPS: [string, string, string][] = [
  ["G", "GPay", "#7A8CF0"],
  ["P", "PhonePe", "#9B7BD8"],
  ["P", "Paytm", "#4FA3D9"],
  ["B", "Bank app", "#8A8F9E"],
];

/** One app in the row: its icon, its name, and a tick on the one chosen. */
function AppTile({ letter, name, hue, chosen = false }: { letter: string; name: string; hue: string; chosen?: boolean }) {
  return (
    <View className={`items-center rounded-xl px-1 pb-1.5 pt-2 ${chosen ? "bg-accent-soft" : ""}`} style={{ width: 48 }}>
      <View>
        <View className="h-7 w-7 items-center justify-center rounded-lg" style={{ backgroundColor: hue }}>
          <MockText size={12} weight="semibold" color="#FFFFFF">
            {letter}
          </MockText>
        </View>
        {chosen ? (
          <View
            className="absolute h-3.5 w-3.5 items-center justify-center rounded-full bg-brand"
            style={{ right: -5, top: -5 }}
          >
            <Check size={8} color="#FFFFFF" strokeWidth={3.4} />
          </View>
        ) : null}
      </View>
      <MockText size={8} weight={chosen ? "semibold" : "regular"} tone={chosen ? "fg" : "muted"} style={{ marginTop: 4 }}>
        {name}
      </MockText>
    </View>
  );
}

/** Step 3: Finlyt's Scan & pay screen: who, how much, which app, and the Pay button. */
function AmountScreen() {
  const { colors } = useTheme();
  return (
    <View className="flex-1 px-3">
      <MockText size={12} weight="semibold" style={{ marginTop: 4, marginLeft: 2 }}>
        Scan & pay
      </MockText>
      <View className="mt-2 items-center">
        <View className="h-10 w-10 items-center justify-center rounded-full bg-accent-soft">
          <MockText size={15} weight="bold" tone="accent">
            G
          </MockText>
        </View>
        <MockText size={9} tone="muted" style={{ marginTop: 5 }}>
          Paying
        </MockText>
        <MockText size={12} weight="semibold">
          {SHOP}
        </MockText>
        <MockText size={8} tone="faint">
          {SHOP_UPI}
        </MockText>
        <MockText size={28} weight="bold" style={{ lineHeight: 36, marginTop: 2, letterSpacing: -0.6 }}>
          ₹120
        </MockText>
      </View>
      <MockText size={8} weight="medium" tone="muted" style={{ marginTop: 6, marginLeft: 2, letterSpacing: 1 }}>
        PAY WITH
      </MockText>
      <View className="mt-1 flex-row">
        {APPS.map(([letter, name, hue], i) => (
          <AppTile key={name} letter={letter} name={name} hue={hue} chosen={i === 0} />
        ))}
      </View>
      <View className="flex-1" />
      <Tap>
        <View className="h-9 items-center justify-center rounded-full bg-brand">
          <MockText size={11} weight="semibold" tone="onBrand">
            Pay ₹120 with GPay
          </MockText>
        </View>
      </Tap>
      <View className="mb-2 mt-2.5 flex-row items-start justify-center gap-1 px-2">
        <View style={{ marginTop: 1 }}>
          <ShieldCheck size={9} color={colors.faint} strokeWidth={2} />
        </View>
        <MockText size={8} tone="faint" lines={2} style={{ flexShrink: 1 }}>
          Your UPI PIN is entered in GPay. Finlyt never sees it.
        </MockText>
      </View>
    </View>
  );
}

/** Step 4: the payment app, filled in, asking for the PIN. Always its own look, so drawn plain. */
function PinScreen() {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", ""];
  return (
    <View className="flex-1 px-4">
      <View className="mt-1 items-center">
        <MockText size={9} tone="muted">
          Paying {SHOP}
        </MockText>
        <MockText size={18} weight="semibold" style={{ lineHeight: 24, marginTop: 2 }}>
          ₹120.00
        </MockText>
      </View>
      <MockText size={8} weight="semibold" tone="muted" center style={{ marginTop: 14, letterSpacing: 1 }}>
        ENTER UPI PIN
      </MockText>
      <View className="mt-2 flex-row justify-center gap-2.5">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View
            key={i}
            className={`h-2.5 w-2.5 rounded-full ${i < 4 ? "bg-fg" : "border border-faint"}`}
          />
        ))}
      </View>
      <View className="flex-1" />
      <View className="flex-row flex-wrap pb-2">
        {keys.map((k, i) => (
          <View key={i} className="items-center justify-center" style={{ width: "33.33%", height: 30 }}>
            {i === 9 ? null : i === 11 ? (
              <View className="h-6 w-6 items-center justify-center rounded-full" style={{ backgroundColor: BRAND }}>
                <Check size={12} color="#FFFFFF" strokeWidth={2.6} />
              </View>
            ) : (
              <MockText size={13} weight="medium">
                {k}
              </MockText>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Step 5: back in Finlyt: what it will log, the account, a note, and Save. */
function PaidScreen() {
  const { colors } = useTheme();
  return (
    <View className="flex-1 px-3">
      <View className="mt-2 items-center">
        <Coin size={30} mood="happy" variant="bare" />
        <MockText size={16} weight="bold" style={{ lineHeight: 21, marginTop: 5, letterSpacing: -0.3 }}>
          Paid ₹120
        </MockText>
        <MockText size={9} tone="muted">
          to {SHOP} · GPay
        </MockText>
      </View>
      <View className="mt-3 rounded-2xl bg-surface p-2.5">
        <MockText size={10} weight="semibold">
          Finlyt will log
        </MockText>
        <View className="mt-2 flex-row gap-2">
          <View className="h-6 w-6 items-center justify-center rounded-full bg-bg">
            <Icon icon={categoryIcon("Food")} size={11} tone="muted" />
          </View>
          <View className="flex-1">
            <View className="flex-row items-center justify-between">
              <MockText size={9} weight="medium">
                {SHOP}
              </MockText>
              <MockText size={9} weight="semibold">
                ₹120
              </MockText>
            </View>
            <MockText size={8} tone="muted">
              2:32 pm · Food
            </MockText>
          </View>
        </View>
        <View className="mt-1.5 flex-row items-center gap-1">
          <Pencil size={8} color={colors.accent} strokeWidth={2.2} />
          <MockText size={8} weight="medium" tone="accent">
            Something&apos;s off? Edit details
          </MockText>
        </View>
      </View>
      <View className="mt-2.5 flex-row items-center gap-1.5 px-1">
        <Wallet size={10} color={colors.muted} strokeWidth={2} />
        <MockText size={9} style={{ flex: 1 }}>
          Paid from <MockText size={9} weight="semibold">Savings</MockText>
        </MockText>
        <MockText size={8} weight="medium" tone="accent">
          Change
        </MockText>
      </View>
      <MockText size={9} weight="semibold" style={{ marginTop: 10 }}>
        Add a note <MockText size={9} tone="faint">(optional)</MockText>
      </MockText>
      <View className="mt-1.5 h-7 justify-center rounded-xl bg-surface px-2.5">
        <MockText size={9} tone="faint">
          dinner, split with Rahul
        </MockText>
      </View>
      <View className="flex-1" />
      <View className="pb-2">
        <Tap>
          <View className="h-9 items-center justify-center rounded-full bg-brand">
            <MockText size={11} weight="semibold" tone="onBrand">
              Save ₹120
            </MockText>
          </View>
        </Tap>
      </View>
    </View>
  );
}

export default function PayGuide() {
  return (
    <ScrollView className="flex-1 bg-bg" contentContainerClassName="px-5 pb-16 pt-2">
      <GuideIntro>
        Pay a shop&apos;s UPI QR from Finlyt and it&apos;s logged as you pay: no screenshot, no typing it in later.
      </GuideIntro>

      <GuideStep
        n={1}
        title="Tap Scan & pay"
        text="It's just above the box on Home. It's also the first row of the + menu, a home-screen widget, and in the menu when you long-press Finlyt's icon."
      >
        <Phone height={344}>
          <HomeScreen />
        </Phone>
      </GuideStep>

      <GuideStep n={2} title="Point at the QR" text="Google's scanner opens. Point it at the shop's UPI QR code.">
        <Phone height={300} dark>
          <ScannerScreen />
        </Phone>
      </GuideStep>

      <GuideStep
        n={3}
        title="Type the amount, pick an app, pay"
        text="Finlyt shows who you're paying. Type the amount (if the QR has one, it's already filled in), pick the app to pay with (the one you used last comes first), and tap Pay."
      >
        <Phone height={360}>
          <AmountScreen />
        </Phone>
      </GuideStep>

      <GuideStep
        n={4}
        title="Enter your PIN there"
        text="That app opens with the shop and the amount filled in. Enter your UPI PIN as usual. Finlyt never sees it."
      >
        <Phone height={300}>
          <PinScreen />
        </Phone>
      </GuideStep>

      <GuideStep
        n={5}
        title="Back in Finlyt, save"
        text="Finlyt shows what it will log. Add a note if you like (what it was for, or who owes you part of it) and save. The first time with each app, it asks which account that app pays from, and remembers it."
      >
        <Phone height={350}>
          <PaidScreen />
        </Phone>
      </GuideStep>

      <GuideNotes
        items={[
          {
            icon: CircleQuestionMark,
            text: "If the payment app doesn't say how it went, Finlyt asks, like “Did ₹120 reach Green Leaf Cafe?” If it didn't go through, try again, pay with another app, or close.",
          },
          {
            icon: RefreshCw,
            text: "An app refused it straight away? Finlyt can open it without the amount. Type the amount there, and Finlyt asks what you paid.",
          },
          {
            icon: ScanQrCode,
            text: "Paid but not logged yet? The Home button turns blue and says “Finish your ₹120 payment”.",
          },
          { icon: ShieldCheck, text: "No camera, SMS or notification permission needed." },
          {
            icon: Share2,
            text: "If nothing works, pay in the app as usual and share the payment screen to Finlyt.",
          },
        ]}
      />
      <Button
        label="How Share to Finlyt works"
        variant="secondary"
        icon={Share2}
        onPress={() => router.push("/share-guide")}
        className="mt-4"
      />
    </ScrollView>
  );
}
