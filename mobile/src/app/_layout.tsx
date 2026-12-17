import "../global.css";

import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
  useFonts,
} from "@expo-google-fonts/geist";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useColorScheme, View, type GestureResponderEvent } from "react-native";

import { AskSheetHost } from "@/components/ask-sheet-host";
import { BillCameraHost } from "@/components/bill-camera";
import { TourHost } from "@/components/tour";
import { Splash } from "@/components/splash";
import { AuthProvider, useAuth } from "@/lib/auth";
import { useImportGate } from "@/lib/import-gate";
import { incomingShare } from "@/lib/incoming-share";
import { taps } from "@/lib/motion";
import { scheduleReminders, syncCheckInDay, useNotificationRedirect } from "@/lib/notifications";
import { PrefsProvider, usePrefs } from "@/lib/prefs";
import { splashStore } from "@/lib/splash-store";
import { TOUR_VERSION } from "@/lib/tour";
import { fonts, resolveTheme, ThemeContext, themeVars, useTheme } from "@/lib/theme";
import { scheduleWidgetRefresh } from "@/widgets/refresh";

import { SplashTheme } from "../../modules/splash-theme";

void SplashScreen.preventAutoHideAsync();

// A screen opened by a link (a share, a widget, a notification) has Home under it, so going back
// from it lands on Home instead of closing the app.
export const unstable_settings = { anchor: "(tabs)" };

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold });
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }),
  );
  return (
    <PrefsProvider>
      <Themed>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <RootNavigator fontsLoaded={fontsLoaded} />
          </AuthProvider>
        </QueryClientProvider>
      </Themed>
    </PrefsProvider>
  );
}

/** Applies the chosen theme (Light, Dark or Ink) to Tailwind classes, navigation and system bars. */
function Themed({ children }: { children: ReactNode }) {
  const { theme: mode } = usePrefs();
  const system = useColorScheme();
  const theme = resolveTheme(mode, system);
  const { colors } = theme;

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(colors.bg);
  }, [colors.bg]);

  // Home-screen widgets follow the app's theme.
  useEffect(() => {
    scheduleWidgetRefresh(500);
  }, [mode]);

  // Android's launch screen follows the theme too (from the next launch; Android 13+).
  useEffect(() => {
    const name = mode === "auto" ? "Default" : theme.name === "ink" ? "Ink" : theme.name === "dark" ? "Dark" : "Light";
    try {
      SplashTheme?.set(name);
    } catch {
      // Older Android or a build without the module: the launch screen follows the phone's setting.
    }
  }, [mode, theme.name]);

  const base = theme.isDark ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.bg,
      card: colors.bg,
      text: colors.fg,
      border: colors.line,
    },
  };

  // A tap anywhere (a touch that ends quickly without moving, so not a scroll) bounces the logo.
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  function onTouchStart(e: GestureResponderEvent) {
    touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, at: Date.now() };
  }
  function onTouchEnd(e: GestureResponderEvent) {
    const start = touch.current;
    touch.current = null;
    if (!start || e.nativeEvent.touches.length > 0) return;
    const moved = Math.hypot(e.nativeEvent.pageX - start.x, e.nativeEvent.pageY - start.y);
    if (moved < 12 && Date.now() - start.at < 600) taps.emit();
  }

  return (
    <ThemeContext.Provider value={theme}>
      <ThemeProvider value={navigationTheme}>
        <View
          style={[{ flex: 1, backgroundColor: colors.bg }, themeVars(colors)]}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <StatusBar style={theme.isDark ? "light" : "dark"} />
          {children}
        </View>
      </ThemeProvider>
    </ThemeContext.Provider>
  );
}

function RootNavigator({ fontsLoaded }: { fontsLoaded: boolean }) {
  const { status, user } = useAuth();
  const prefs = usePrefs();
  const { colors } = useTheme();
  const signedIn = status === "signed-in";
  // Whether the welcome was done is kept on the phone, so a reinstall or a new phone would show
  // it again. An account that's been used before (the server says so) skips it, and the tour and
  // the import step with it: Home opens, with only the quick guides for what's new.
  const returning = signedIn && user?.set_up === true;
  const onboarded = prefs.onboarded || returning;
  useEffect(() => {
    if (returning && prefs.loaded && !prefs.onboarded) prefs.update({ onboarded: true, tourVersion: TOUR_VERSION });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- prefs.update is a new function each render
  }, [returning, prefs.loaded, prefs.onboarded]);
  const importOpen = useImportGate();
  const ready = fontsLoaded && prefs.loaded && status !== "loading";
  // Once per start of the app, not each time Android rebuilds the screen (lib/splash-store).
  const [introDone, setIntroDone] = useState(() => splashStore.introShown);
  // Whether this screen was opened from the app icon or by a link (lib/incoming-share).
  useEffect(() => incomingShare.noteHowOpened(), []);

  // The splash screen stays up until fonts, preferences and the saved session are known.
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  // Re-schedule on every launch so reminders survive app updates, reboots and clock changes.
  useEffect(() => {
    if (signedIn && onboarded) {
      void scheduleReminders();
      void syncCheckInDay();
    }
  }, [signedIn, onboarded]);

  useNotificationRedirect(signedIn && onboarded);

  // Text laid out before Inter loads keeps the fallback font's width on Android and gets clipped
  // ("Continu"), so nothing renders until the fonts are in. The splash covers the wait.
  //
  // Nothing renders until sign-in and preferences are known either. A link that opens the app (a
  // share, a widget, the app-icon shortcut) goes to a screen behind sign-in; if the stack were
  // mounted while sign-in was still loading, that screen would count as locked and the link would
  // be dropped for Home. The native splash stays up until then anyway.
  if (!ready) return null;

  const header = {
    headerShown: true,
    headerShadowVisible: false,
    headerTitleStyle: { fontFamily: fonts.semibold },
  } as const;

  return (
    <>
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={signedIn && onboarded}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="owed" options={{ ...header, title: "Owed" }} />
        <Stack.Screen name="report" options={{ ...header, title: "Month report" }} />
        <Stack.Screen name="memory" options={{ ...header, title: "What Finlyt remembers" }} />
        <Stack.Screen name="duplicates" options={{ ...header, title: "Possible duplicates" }} />
        <Stack.Screen name="category" options={{ ...header, title: "Category" }} />
        <Stack.Screen name="widgets" options={{ ...header, title: "Home screen widgets" }} />
        {/* A half-height sheet over the screen underneath, drawn by the guide itself. */}
        <Stack.Screen
          name="guide"
          options={{ presentation: "transparentModal", animation: "fade", contentStyle: { backgroundColor: "transparent" } }}
        />
        <Stack.Screen name="goals" options={{ ...header, title: "Savings goals" }} />
        <Stack.Screen name="goal/[id]" options={{ ...header, title: "Goal" }} />
        <Stack.Screen name="habits" options={{ ...header, title: "Small habits" }} />
        <Stack.Screen name="saving" options={{ ...header, title: "Saving plan" }} />
        <Stack.Screen name="salary-month" options={{ ...header, title: "Salary month" }} />
        <Stack.Screen name="savings" options={{ ...header, title: "Money saved" }} />
        <Stack.Screen name="monthly" options={{ ...header, title: "Monthly things" }} />
        <Stack.Screen name="settings" options={{ ...header, title: "Settings" }} />
        <Stack.Screen name="accounts" options={{ ...header, title: "Your accounts" }} />
        <Stack.Screen name="people" options={{ ...header, title: "People" }} />
        <Stack.Screen name="categories" options={{ ...header, title: "Categories" }} />
        <Stack.Screen
          name="expense/[id]"
          options={{
            presentation: "formSheet",
            sheetAllowedDetents: [0.5, 1],
            sheetInitialDetentIndex: 0,
            sheetCornerRadius: 28,
            contentStyle: { backgroundColor: colors.bg },
          }}
        />
        <Stack.Screen name="plan/chat" options={{ ...header, title: "Check-in" }} />
        <Stack.Screen name="plan/weeks" options={{ ...header, title: "Your weeks" }} />
        <Stack.Screen name="plan/set-aside" options={{ ...header, title: "Set aside" }} />
        <Stack.Screen name="trips" options={{ ...header, title: "Trips" }} />
        <Stack.Screen name="trip/chat" options={{ ...header, title: "Trip budget" }} />
        <Stack.Screen name="trip/[id]" options={{ ...header, title: "Trip" }} />
        <Stack.Screen name="log/review" options={{ ...header, title: "Check entries" }} />
        <Stack.Screen name="expense/edit" options={{ ...header, presentation: "modal", title: "Edit entry" }} />
        <Stack.Screen
          name="expense/new"
          options={{ ...header, presentation: "modal", title: "Add by hand" }}
        />
        <Stack.Screen name="receipt" options={{ ...header, presentation: "modal", title: "Scan a receipt" }} />
        <Stack.Screen name="pay" options={{ ...header, presentation: "modal", title: "Scan & pay" }} />
        <Stack.Screen name="share" options={{ animation: "none" }} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      {/* From Settings once onboarded; during onboarding only after "Import from a chat" (see
          import-gate), or it would be the screen the app opens on. */}
      <Stack.Protected guard={signedIn && (onboarded || importOpen)}>
        <Stack.Screen name="import" options={{ ...header, title: "Import from AI" }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
    <TourHost />
    <AskSheetHost />
    <BillCameraHost />
    {ready && !introDone ? <Splash onDone={() => setIntroDone(true)} /> : null}
    </>
  );
}
