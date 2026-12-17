// The home-screen widgets: Today (spent against the daily limit), Next check-in (and what's left to
// log), Log an expense (opens straight into typing, talking or Scan & pay), Scan & pay (a button
// that opens the QR scanner), and Last 7 days.
// These aren't React Native views: react-native-android-widget turns them into Android RemoteViews,
// so only its Flex/Text/Svg widgets and a subset of styles work. SVG is drawn to a bitmap.
// The React Compiler would add hooks (a memo cache) to these components, and widgets can't run hooks.
"use no memo";

import { FlexWidget, SvgWidget, TextWidget, type WidgetRepresentation } from "react-native-android-widget";

import { formatPaise } from "@/lib/money";
import type { ReminderTime } from "@/lib/notifications";
import { BRAND, BRAND_EDGE, palettes, TINT, WHITE, type ThemeName } from "@/lib/theme";

import { nextCheckIn, type WidgetData } from "./data";

export const WIDGETS = {
  Today: { label: "Today", size: { width: 170, height: 170 } },
  CheckIn: { label: "Next check-in", size: { width: 170, height: 170 } },
  LogExpense: { label: "Log an expense", size: { width: 340, height: 84 } },
  ScanPay: { label: "Scan & pay", size: { width: 170, height: 72 } },
  Week: { label: "Last 7 days", size: { width: 340, height: 220 } },
} as const;
export type WidgetName = keyof typeof WIDGETS;
export const WIDGET_NAMES = Object.keys(WIDGETS) as WidgetName[];

const F = {
  regular: "Geist_400Regular",
  medium: "Geist_500Medium",
  semibold: "Geist_600SemiBold",
  bold: "Geist_700Bold",
};

type Hex = `#${string}`;
type Colors = {
  dark: boolean;
  card: Hex;
  fg: Hex;
  muted: Hex;
  bar: Hex;
  track: Hex;
  /** The soft disc behind the coin. */
  soft: Hex;
  button: Hex;
  onButton: Hex;
  danger: Hex;
};

function colorsFor(name: ThemeName): Colors {
  const p = palettes[name];
  const light = name === "light";
  return {
    dark: !light,
    card: (light ? WHITE : p.surface) as Hex,
    fg: p.fg as Hex,
    muted: p.muted as Hex,
    bar: (light ? p.surface : p.line) as Hex,
    track: p.line as Hex,
    soft: p.accentSoft as Hex,
    button: p.fg as Hex,
    onButton: (light ? WHITE : p.bg) as Hex,
    danger: p.danger as Hex,
  };
}

const HOME = "finlyt:///";
// Home opens the QR scanner, then the pay screen once a UPI QR was read.
const PAY = `${HOME}?pay=scan`;
const open = (uri: string) => ({ clickAction: "OPEN_URI", clickActionData: { uri } });

function Card({ c, uri, padding = 18, children }: { c: Colors; uri: string; padding?: number; children: React.ReactNode }) {
  return (
    <FlexWidget
      {...open(uri)}
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: c.card,
        borderRadius: 28,
        padding,
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      {children}
    </FlexWidget>
  );
}

function Label({ c, text }: { c: Colors; text: string }) {
  return <TextWidget text={text} style={{ fontSize: 14, fontFamily: F.regular, color: c.muted }} />;
}

function Big({ c, text }: { c: Colors; text: string }) {
  return <TextWidget text={text} style={{ fontSize: 30, fontFamily: F.bold, color: c.fg, letterSpacing: -0.02 }} />;
}

/** "11 PM", "6:30 PM". */
function clock({ hour, minute }: ReminderTime): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "AM" : "PM"}`;
}

/** A QR in a viewfinder (lucide's scan-qr-code). */
function qrIcon(color: string, width: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="M17 12v4a1 1 0 0 1-1 1h-4"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M17 8V7"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M7 17h.01"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="5" height="5" rx="1"/></svg>`;
}

// ── The coin ─────────────────────────────────────────────────────────────────
// The same shapes as components/brand.tsx (which draws with react-native-svg, not usable here):
// a blue coin with white eyes on Light, a white coin with blue eyes on Dark and Ink.
type Mood = "default" | "happy" | "thinking" | "sleepy";

function coinShapes(dark: boolean, mood: Mood): string {
  const [face, rim, ring, eyes] = dark ? [WHITE, TINT, TINT, BRAND] : [BRAND, BRAND_EDGE, TINT, WHITE];
  let e: string;
  if (mood === "happy" || mood === "sleepy") {
    // Happy eyes arch up (^ ^), sleepy ones droop (u u).
    const [l, r] =
      mood === "happy"
        ? ["M36.4 53.4Q39.8 45.4 43.2 53.4", "M50.8 53.4Q54.2 45.4 57.6 53.4"]
        : ["M36.4 51.8Q39.8 56.6 43.2 51.8", "M50.8 51.8Q54.2 56.6 57.6 51.8"];
    e = [l, r]
      .map((d) => `<path d="${d}" stroke="${eyes}" stroke-width="3.4" stroke-linecap="round" fill="none"/>`)
      .join("");
  } else {
    const [lx, rx, cy, ry] = mood === "thinking" ? [43.1, 56.1, 47.4, 7.2] : [40.5, 53.5, 51, 7.6];
    e = `<ellipse cx="${lx}" cy="${cy}" rx="5" ry="${ry}" fill="${eyes}"/><ellipse cx="${rx}" cy="${cy}" rx="5" ry="${ry}" fill="${eyes}"/>`;
  }
  return `<g transform="translate(-1.48 -1.74) rotate(-10 50 52)"><path d="M47 21H56A26 31 0 0 1 56 83H47Z" fill="${rim}"/><ellipse cx="47" cy="52" rx="26" ry="31" fill="${face}"/><ellipse cx="47" cy="52" rx="20" ry="25" fill="none" stroke="${ring}" stroke-width="3"/>${e}</g>`;
}

/** Just the coin, filling its square. */
function coin(dark: boolean, mood: Mood = "default"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 64 64" width="64" height="64">${coinShapes(dark, mood)}</svg>`;
}

/**
 * The coin in a circle: on a soft disc, or in a ring that fills with `ring.progress` (today's
 * spending against the limit).
 */
function coinMark(c: Colors, mood: Mood, ring?: { progress: number; color: string }): string {
  const r = 25;
  const length = 2 * Math.PI * r;
  const arc = ring ? Math.max(0, Math.min(1, ring.progress)) * length : 0;
  const circle = ring
    ? `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${c.track}" stroke-width="5"/>` +
      (arc > 0
        ? `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${ring.color}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${arc.toFixed(2)} ${length.toFixed(2)}" transform="rotate(-90 28 28)"/>`
        : "")
    : `<circle cx="28" cy="28" r="28" fill="${c.soft}"/>`;
  // The coin's 64-unit square scaled to 32, centred.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56" width="56" height="56">${circle}<g transform="translate(12 12) scale(0.5) translate(-18 -18)">${coinShapes(c.dark, mood)}</g></svg>`;
}

/** The label at the top of a card, with the coin in front of it. */
function Heading({ c, text }: { c: Colors; text: string }) {
  return (
    <FlexWidget style={{ flexDirection: "row", alignItems: "center" }}>
      <SvgWidget svg={coin(c.dark)} style={{ width: 20, height: 20, marginRight: 8 }} />
      <Label c={c} text={text} />
    </FlexWidget>
  );
}

/** The coin's circle in the top corner: as big as the card has room for above the label, number and line. */
function markSize(height: number): number {
  return Math.round(Math.max(32, Math.min(56, height - 36 - 78)));
}

function SignedOut({ c, height }: { c: Colors; height: number }) {
  const mark = markSize(height);
  return (
    <Card c={c} uri={HOME}>
      <SvgWidget svg={coinMark(c, "sleepy")} style={{ width: mark, height: mark }} />
      <TextWidget text="Sign in to see your spending" style={{ fontSize: 15, fontFamily: F.medium, color: c.fg }} />
    </Card>
  );
}

function Today({ d, c, height }: { d: WidgetData; c: Colors; height: number }) {
  const limit = d.dailyLimit;
  const over = limit != null && d.todaySpent > limit;
  const mark = markSize(height);
  // As in the app: the coin dozes until something is logged today.
  const mood: Mood = d.todaySpent === 0 ? "sleepy" : over ? "thinking" : "happy";
  return (
    <Card c={c} uri={HOME}>
      <SvgWidget
        svg={coinMark(c, mood, limit ? { progress: d.todaySpent / limit, color: over ? c.danger : BRAND } : undefined)}
        style={{ width: mark, height: mark }}
      />
      <FlexWidget style={{ flexDirection: "column" }}>
        <Label c={c} text="Today" />
        <Big c={c} text={formatPaise(d.todaySpent)} />
        <TextWidget
          text={
            limit == null
              ? "No daily limit yet"
              : over
                ? `${formatPaise(d.todaySpent - limit)} over ${formatPaise(limit)}`
                : `of ${formatPaise(limit)}`
          }
          style={{ fontSize: 14, fontFamily: F.regular, color: over ? c.danger : c.muted }}
        />
      </FlexWidget>
    </Card>
  );
}

function CheckIn({ d, c, height }: { d: WidgetData; c: Colors; height: number }) {
  const next = nextCheckIn(d.reminders);
  const dot = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8"><circle cx="4" cy="4" r="4" fill="${d.toLog > 0 || d.todaySpent === 0 ? BRAND : c.track}"/></svg>`;
  const mark = markSize(height);
  // Payments waiting: the coin looks up at them. Otherwise it dozes until something is logged.
  const mood: Mood = d.toLog > 0 ? "thinking" : d.todaySpent === 0 ? "sleepy" : "happy";
  return (
    <Card c={c} uri={HOME}>
      <SvgWidget svg={coinMark(c, mood)} style={{ width: mark, height: mark }} />
      <FlexWidget style={{ flexDirection: "column" }}>
        <Label c={c} text={next?.tomorrow ? "Tomorrow" : "Next check-in"} />
        <Big c={c} text={next ? clock(next.time) : "Off"} />
        <FlexWidget style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
          <SvgWidget svg={dot} style={{ width: 8, height: 8, marginRight: 7 }} />
          <TextWidget
            text={d.toLog > 0 ? `${d.toLog} to log` : d.todaySpent > 0 ? "Logged today" : "Nothing logged yet"}
            style={{ fontSize: 14, fontFamily: F.regular, color: c.muted }}
          />
        </FlexWidget>
      </FlexWidget>
    </Card>
  );
}

function LogExpense({ c, height }: { c: Colors; height: number }) {
  const button = Math.max(40, Math.min(56, height - 20));
  const logo = Math.max(24, Math.min(30, height - 36));
  const mic = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${c.muted}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/></svg>`;
  const plus = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${c.onButton}" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
  const scan = qrIcon(c.muted, 1.75);
  return (
    <FlexWidget
      {...open(`${HOME}?compose=type`)}
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: c.card,
        borderRadius: 999,
        paddingLeft: 14,
        paddingRight: 10,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      {/* The coin leads the bar, like a search bar's logo. */}
      <SvgWidget svg={coin(c.dark)} style={{ width: logo, height: logo, marginRight: 10 }} />
      <FlexWidget {...open(`${HOME}?compose=type`)} style={{ flex: 1, height: "match_parent", justifyContent: "center" }}>
        <TextWidget text="Log an expense…" maxLines={1} style={{ fontSize: 17, fontFamily: F.regular, color: c.muted }} />
      </FlexWidget>
      <FlexWidget
        {...open(PAY)}
        accessibilityLabel="Scan and pay"
        style={{ width: 40, height: "match_parent", alignItems: "center", justifyContent: "center" }}
      >
        <SvgWidget svg={scan} style={{ width: 24, height: 24 }} />
      </FlexWidget>
      <FlexWidget
        {...open(`${HOME}?compose=voice`)}
        accessibilityLabel="Log by voice"
        style={{ width: 40, height: "match_parent", alignItems: "center", justifyContent: "center", marginRight: 6 }}
      >
        <SvgWidget svg={mic} style={{ width: 24, height: 24 }} />
      </FlexWidget>
      <FlexWidget
        {...open(`${HOME}?compose=type`)}
        accessibilityLabel="Log an expense"
        style={{
          width: button,
          height: button,
          borderRadius: button / 2,
          backgroundColor: c.button,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <SvgWidget svg={plus} style={{ width: 24, height: 24 }} />
      </FlexWidget>
    </FlexWidget>
  );
}

/** One button: opens Finlyt on the QR scanner. */
function ScanPay({ height }: { height: number }) {
  const icon = Math.max(20, Math.min(26, height - 28));
  return (
    <FlexWidget
      {...open(PAY)}
      accessibilityLabel="Scan and pay"
      style={{
        height: "match_parent",
        width: "match_parent",
        backgroundColor: BRAND,
        borderRadius: 999,
        paddingHorizontal: 14,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <SvgWidget svg={qrIcon(WHITE, 2)} style={{ width: icon, height: icon, marginRight: 8 }} />
      <TextWidget text="Scan & pay" maxLines={1} style={{ fontSize: 16, fontFamily: F.semibold, color: WHITE }} />
    </FlexWidget>
  );
}

const DAY_LETTER = ["S", "M", "T", "W", "T", "F", "S"];

function Week({ d, c, width, height }: { d: WidgetData; c: Colors; width: number; height: number }) {
  const pad = 20;
  const innerWidth = Math.max(120, width - pad * 2);
  // Header ~30, labels ~24, gaps ~16.
  const barsHeight = Math.max(40, height - pad * 2 - 30 - 24 - 16);
  const max = Math.max(1, ...d.week.map((w) => w.spend));
  const column = innerWidth / 7;
  const barWidth = column * 0.74;
  const radius = Math.min(9, barWidth / 4);
  const bars = d.week
    .map((w, i) => {
      const h = Math.max(barsHeight * 0.14, (w.spend / max) * barsHeight);
      const x = i * column + (column - barWidth) / 2;
      const fill = i === d.week.length - 1 ? BRAND : c.bar;
      return `<rect x="${x.toFixed(1)}" y="${(barsHeight - h).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${h.toFixed(1)}" rx="${radius.toFixed(1)}" fill="${fill}"/>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${innerWidth.toFixed(1)} ${barsHeight.toFixed(1)}" width="${innerWidth.toFixed(1)}" height="${barsHeight.toFixed(1)}">${bars}</svg>`;
  const total = d.week.reduce((sum, w) => sum + w.spend, 0);

  return (
    <Card c={c} uri={`${HOME}history`} padding={pad}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Heading c={c} text="Last 7 days" />
        <TextWidget text={formatPaise(total)} style={{ fontSize: 22, fontFamily: F.bold, color: c.fg }} />
      </FlexWidget>
      <FlexWidget style={{ flexDirection: "column", width: "match_parent" }}>
        <SvgWidget svg={svg} style={{ width: innerWidth, height: barsHeight }} />
        <FlexWidget style={{ flexDirection: "row", width: "match_parent", marginTop: 8 }}>
          {d.week.map((w, i) => {
            const today = i === d.week.length - 1;
            return (
              <FlexWidget key={w.day} style={{ flex: 1, alignItems: "center" }}>
                <TextWidget
                  text={DAY_LETTER[new Date(`${w.day}T12:00:00`).getDay()]}
                  style={{ fontSize: 13, fontFamily: today ? F.semibold : F.regular, color: today ? c.fg : c.muted }}
                />
              </FlexWidget>
            );
          })}
        </FlexWidget>
      </FlexWidget>
    </Card>
  );
}

function draw(name: WidgetName, d: WidgetData, theme: ThemeName, size: { width: number; height: number }) {
  const c = colorsFor(theme);
  if (name === "LogExpense") return <LogExpense c={c} height={size.height} />;
  if (name === "ScanPay") return <ScanPay height={size.height} />;
  if (!d.signedIn) return <SignedOut c={c} height={size.height} />;
  if (name === "Today") return <Today d={d} c={c} height={size.height} />;
  if (name === "CheckIn") return <CheckIn d={d} c={c} height={size.height} />;
  return <Week d={d} c={c} width={size.width} height={size.height} />;
}

/** The widget in the app's theme. Auto follows the phone: Light by day, Ink in dark mode. */
export function renderFinlytWidget(
  name: WidgetName,
  d: WidgetData,
  size: { width: number; height: number },
): WidgetRepresentation {
  if (d.theme === "auto") return { light: draw(name, d, "light", size), dark: draw(name, d, "dark", size) };
  return draw(name, d, d.theme, size);
}

/** A single drawing for in-app previews (WidgetPreview takes one element). */
export function previewFinlytWidget(name: WidgetName, d: WidgetData, theme: ThemeName, size: { width: number; height: number }) {
  return draw(name, d, theme, size);
}
