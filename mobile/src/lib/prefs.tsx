// On-device preferences: theme, whether Gemini's entries need a review, onboarding, habit alerts,
// and which quick guides have been shown.
import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import type { ThemeMode } from "./theme";

const KEY = "finlyt.prefs";

export type Prefs = {
  theme: ThemeMode;
  /** true: show Gemini's entries for a quick check before saving. false: save straight away. */
  reviewBeforeSave: boolean;
  onboarded: boolean;
  /** The tour version last shown (lib/tour TOUR_VERSION); a newer one is shown once. */
  tourVersion: number;
  /** After saving, a line about a small habit: only past my own limit, also when one is
   *  spotted, or never (lib/habits pickAlert). */
  habitAlerts: HabitAlertLevel;
  /** Quick guides already shown at launch (components/guides ids); one not in here opens once. */
  guidesSeen: string[];
};

export type HabitAlertLevel = "limit" | "spotted" | "off";

const DEFAULTS: Prefs = {
  theme: "auto",
  reviewBeforeSave: true,
  onboarded: false,
  tourVersion: 0,
  habitAlerts: "limit",
  guidesSeen: [],
};

type PrefsState = Prefs & { loaded: boolean; update: (change: Partial<Prefs>) => void };

const PrefsContext = createContext<PrefsState>({ ...DEFAULTS, loaded: false, update: () => {} });

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void SecureStore.getItemAsync(KEY)
      .then((saved) => {
        if (saved) setPrefs({ ...DEFAULTS, ...(JSON.parse(saved) as Partial<Prefs>) });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  function update(change: Partial<Prefs>) {
    setPrefs((current) => {
      const next = { ...current, ...change };
      void SecureStore.setItemAsync(KEY, JSON.stringify(next));
      return next;
    });
  }

  return (
    <PrefsContext.Provider value={{ ...prefs, loaded, update }}>{children}</PrefsContext.Provider>
  );
}

export function usePrefs(): PrefsState {
  return useContext(PrefsContext);
}
