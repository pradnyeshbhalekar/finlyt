// Long-press Finlyt's icon → "Scan & pay". A static app shortcut: Android opens the app with the
// link finlyt:///?pay=scan, which Home reads like the widget's (it opens the QR scanner, then the
// pay screen). Android restarts the app's screen for a static shortcut, so nothing else is needed.
const fs = require("fs");
const path = require("path");
const { AndroidConfig, withAndroidColors, withAndroidManifest, withDangerousMod, withStringsXml } = require("expo/config-plugins");

const LINK = "finlyt:///?pay=scan";
const BRAND = "#3355FF";

// lucide's scan-qr-code, on its 24-unit grid.
const GLYPH = [
  "M17 12v4a1 1 0 0 1-1 1h-4",
  "M17 3h2a2 2 0 0 1 2 2v2",
  "M17 8V7",
  "M21 17v2a2 2 0 0 1-2 2h-2",
  "M3 7V5a2 2 0 0 1 2-2h2",
  "M7 17h.01",
  "M7 21H5a2 2 0 0 1-2-2v-2",
  "M8 7h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z",
];

const strokes = (indent) =>
  GLYPH.map(
    (d) =>
      `${indent}<path android:pathData="${d}" android:strokeColor="#FFFFFF" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000" />`,
  ).join("\n");

const shortcuts = (pkg) => `<?xml version="1.0" encoding="utf-8"?>
<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">
  <shortcut
    android:shortcutId="scan_pay"
    android:enabled="true"
    android:icon="@drawable/ic_shortcut_scan_pay"
    android:shortcutShortLabel="@string/shortcut_scan_pay_short"
    android:shortcutLongLabel="@string/shortcut_scan_pay_long">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity"
      android:data="${LINK}" />
  </shortcut>
</shortcuts>
`;

// Android 8+: an adaptive icon, so the launcher gives it the same shape as other shortcuts.
const ADAPTIVE = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/shortcut_scan_pay_bg" />
  <foreground android:drawable="@drawable/ic_shortcut_scan_pay_fg" />
</adaptive-icon>
`;

// The glyph in the middle of the 108 dp adaptive canvas (42 dp wide, inside the safe zone).
const FOREGROUND = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <group android:translateX="33" android:translateY="33" android:scaleX="1.75" android:scaleY="1.75">
${strokes("    ")}
  </group>
</vector>
`;

// Android 7.1, which has shortcuts but no adaptive icons: the glyph on a blue disc.
const PLAIN = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48">
  <path android:pathData="M24 2a22 22 0 1 0 0 44a22 22 0 1 0 0 -44z" android:fillColor="${BRAND}" />
  <group android:translateX="12" android:translateY="12">
${strokes("    ")}
  </group>
</vector>
`;

module.exports = function withAppShortcuts(config) {
  config = withStringsXml(config, (cfg) => {
    cfg.modResults = AndroidConfig.Strings.setStringItem(
      [
        { $: { name: "shortcut_scan_pay_short", translatable: "false" }, _: "Scan & pay" },
        { $: { name: "shortcut_scan_pay_long", translatable: "false" }, _: "Scan a QR and pay" },
      ],
      cfg.modResults,
    );
    return cfg;
  });

  config = withAndroidColors(config, (cfg) => {
    cfg.modResults = AndroidConfig.Colors.assignColorValue(cfg.modResults, { name: "shortcut_scan_pay_bg", value: BRAND });
    return cfg;
  });

  config = withAndroidManifest(config, (cfg) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(cfg.modResults);
    const others = (activity["meta-data"] ?? []).filter((m) => m.$["android:name"] !== "android.app.shortcuts");
    activity["meta-data"] = [...others, { $: { "android:name": "android.app.shortcuts", "android:resource": "@xml/shortcuts" } }];
    return cfg;
  });

  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const pkg = cfg.android?.package;
      if (!pkg) throw new Error("with-app-shortcuts: android.package is needed for the shortcut's target");
      const res = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res");
      const files = {
        "xml/shortcuts.xml": shortcuts(pkg),
        "drawable/ic_shortcut_scan_pay.xml": PLAIN,
        "drawable/ic_shortcut_scan_pay_fg.xml": FOREGROUND,
        "drawable-anydpi-v26/ic_shortcut_scan_pay.xml": ADAPTIVE,
      };
      for (const [name, body] of Object.entries(files)) {
        const file = path.join(res, name);
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, body);
      }
      return cfg;
    },
  ]);
};
