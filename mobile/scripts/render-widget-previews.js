// Renders the pictures Android's widget picker shows for each Finlyt widget, with sample numbers.
// Mirrors src/widgets/widgets.tsx. Run from mobile/ after changing the widgets:
//   npm i --no-save @resvg/resvg-js && node scripts/render-widget-previews.js
// The picker uses the Light pictures in assets/widget-preview. To look at another theme:
//   node scripts/render-widget-previews.js --theme dark --out /some/folder
const fs = require("fs");
const path = require("path");
const { Resvg } = require("@resvg/resvg-js");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const THEME = arg("theme", "light");
const OUT = path.resolve(arg("out", path.join(__dirname, "../assets/widget-preview")));
const FONT_DIR = path.join(__dirname, "../node_modules/@expo-google-fonts/geist");
const fontFiles = ["400Regular", "500Medium", "600SemiBold", "700Bold"].map((w) => path.join(FONT_DIR, w, `Geist_${w}.ttf`));

const BRAND = "#3355FF";
const BRAND_EDGE = "#2440E6";
const TINT = "#AEBBFF";
const WHITE = "#FFFFFF";
// colorsFor() in widgets.tsx, from the palettes in src/lib/theme.ts.
const THEMES = {
  light: { card: WHITE, fg: "#0B1033", muted: "#626679", bar: "#F2F2EF", track: "#E5E5E0", soft: "#E9EDFF", onButton: WHITE },
  dark: { card: "#151515", fg: WHITE, muted: "#A0A0A6", bar: "#262626", track: "#262626", soft: "#141B3D", onButton: "#000000" },
  ink: { card: "#161C48", fg: WHITE, muted: "#8C93C8", bar: "#252C60", track: "#252C60", soft: "#1C2468", onButton: "#0B1033" },
};
const C = { ...THEMES[THEME], dark: THEME !== "light", brand: BRAND };
const SCALE = 3; // dp → px

function render(name, width, height, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * SCALE}" height="${height * SCALE}" viewBox="0 0 ${width} ${height}" font-family="Geist">${body}</svg>`;
  const png = new Resvg(svg, { font: { fontFiles, loadSystemFonts: true, defaultFontFamily: "Geist" } }).render().asPng();
  fs.writeFileSync(path.join(OUT, `${name}.png`), png);
  console.log(`${path.join(OUT, name)}.png ${width * SCALE}x${height * SCALE}`);
}

const text = (x, y, size, weight, color, s, anchor = "start") =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${s}</text>`;

// lucide's scan-qr-code, as in src/widgets/widgets.tsx.
const QR = `<path d="M17 12v4a1 1 0 0 1-1 1h-4"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M17 8V7"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M7 17h.01"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="5" height="5" rx="1"/>`;

// The coin, as coinShapes() in widgets.tsx draws it (in its 18 18 64 64 box).
function coinShapes(mood) {
  const [face, rim, ring, eyes] = C.dark ? [WHITE, TINT, TINT, BRAND] : [BRAND, BRAND_EDGE, TINT, WHITE];
  let e;
  if (mood === "happy" || mood === "sleepy") {
    const [l, r] =
      mood === "happy"
        ? ["M36.4 53.4Q39.8 45.4 43.2 53.4", "M50.8 53.4Q54.2 45.4 57.6 53.4"]
        : ["M36.4 51.8Q39.8 56.6 43.2 51.8", "M50.8 51.8Q54.2 56.6 57.6 51.8"];
    e = [l, r].map((d) => `<path d="${d}" stroke="${eyes}" stroke-width="3.4" stroke-linecap="round" fill="none"/>`).join("");
  } else {
    const [lx, rx, cy, ry] = mood === "thinking" ? [43.1, 56.1, 47.4, 7.2] : [40.5, 53.5, 51, 7.6];
    e = `<ellipse cx="${lx}" cy="${cy}" rx="5" ry="${ry}" fill="${eyes}"/><ellipse cx="${rx}" cy="${cy}" rx="5" ry="${ry}" fill="${eyes}"/>`;
  }
  return `<g transform="translate(-1.48 -1.74) rotate(-10 50 52)"><path d="M47 21H56A26 31 0 0 1 56 83H47Z" fill="${rim}"/><ellipse cx="47" cy="52" rx="26" ry="31" fill="${face}"/><ellipse cx="47" cy="52" rx="20" ry="25" fill="none" stroke="${ring}" stroke-width="3"/>${e}</g>`;
}

/** The bare coin in a size×size square at x, y. */
const coin = (x, y, size, mood = "default") =>
  `<g transform="translate(${x} ${y}) scale(${size / 64}) translate(-18 -18)">${coinShapes(mood)}</g>`;

/** coinMark() in widgets.tsx: the coin on a soft disc, or in a ring filled to `progress`. */
function coinMark(x, y, size, mood, progress) {
  const r = 25;
  const length = 2 * Math.PI * r;
  const circle =
    progress == null
      ? `<circle cx="28" cy="28" r="28" fill="${C.soft}"/>`
      : `<circle cx="28" cy="28" r="${r}" fill="none" stroke="${C.track}" stroke-width="5"/>
         <circle cx="28" cy="28" r="${r}" fill="none" stroke="${BRAND}" stroke-width="5" stroke-linecap="round"
           stroke-dasharray="${progress * length} ${length}" transform="rotate(-90 28 28)"/>`;
  return `<g transform="translate(${x} ${y}) scale(${size / 56})">${circle}${coin(12, 12, 32, mood)}</g>`;
}

fs.mkdirSync(OUT, { recursive: true });

// Today: ₹1,240 of ₹1,500, the coin happy in its ring.
render(
  "today",
  170,
  170,
  `<rect width="170" height="170" rx="28" fill="${C.card}"/>
   ${coinMark(18, 18, 56, "happy", 1240 / 1500)}
   ${text(18, 97, 14, 400, C.muted, "Today")}
   ${text(18, 128, 30, 700, C.fg, "₹1,240")}
   ${text(18, 151, 14, 400, C.muted, "of ₹1,500")}`,
);

// Next check-in: 11 PM, 3 to log, the coin looking up at them.
render(
  "checkin",
  170,
  170,
  `<rect width="170" height="170" rx="28" fill="${C.card}"/>
   ${coinMark(18, 18, 56, "thinking")}
   ${text(18, 97, 14, 400, C.muted, "Next check-in")}
   ${text(18, 128, 30, 700, C.fg, "11 PM")}
   <circle cx="22" cy="146" r="4" fill="${C.brand}"/>
   ${text(33, 151, 14, 400, C.muted, "3 to log")}`,
);

// Log an expense: the coin, the hint, Scan & pay, voice and +.
render(
  "log",
  340,
  72,
  `<rect width="340" height="72" rx="36" fill="${C.card}"/>
   ${coin(14, 21, 30)}
   ${text(54, 42, 17, 400, C.muted, "Log an expense…")}
   <g transform="translate(200 24)" fill="none" stroke="${C.muted}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${QR}</g>
   <g transform="translate(240 24)" fill="none" stroke="${C.muted}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
     <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/>
   </g>
   <circle cx="304" cy="36" r="26" fill="${C.fg}"/>
   <path d="M304 27v18M295 36h18" stroke="${C.onButton}" stroke-width="2" stroke-linecap="round"/>`,
);

// Scan & pay: one blue button.
render(
  "scanpay",
  170,
  56,
  `<rect width="170" height="56" rx="28" fill="${C.brand}"/>
   <g transform="translate(26 16)" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${QR}</g>
   ${text(58, 33.5, 16, 600, "#FFFFFF", "Scan &amp; pay")}`,
);

// Last 7 days: ₹7,800, today highlighted.
{
  const width = 340;
  const height = 220;
  const pad = 20;
  const inner = width - pad * 2;
  const barsTop = 62;
  const barsHeight = 110;
  const spend = [900, 1500, 2100, 700, 1000, 640, 1240];
  const max = Math.max(...spend);
  const column = inner / 7;
  const barWidth = column * 0.74;
  const bars = spend
    .map((v, i) => {
      const h = Math.max(barsHeight * 0.14, (v / max) * barsHeight);
      const x = pad + i * column + (column - barWidth) / 2;
      return `<rect x="${x}" y="${barsTop + barsHeight - h}" width="${barWidth}" height="${h}" rx="9" fill="${i === 6 ? C.brand : C.bar}"/>`;
    })
    .join("");
  const labels = ["F", "S", "S", "M", "T", "W", "T"]
    .map((l, i) => text(pad + i * column + column / 2, barsTop + barsHeight + 24, 13, i === 6 ? 600 : 400, i === 6 ? C.fg : C.muted, l, "middle"))
    .join("");
  render(
    "week",
    width,
    height,
    `<rect width="${width}" height="${height}" rx="28" fill="${C.card}"/>
     ${coin(pad, 24, 20)}
     ${text(pad + 28, 39, 14, 400, C.muted, "Last 7 days")}
     ${text(width - pad, 42, 22, 700, C.fg, "₹7,800", "end")}
     ${bars}${labels}`,
  );
}
