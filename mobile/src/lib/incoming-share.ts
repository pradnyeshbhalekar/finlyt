// A share from another app's share menu, waiting to be opened. expo-sharing keeps it on the
// Android side until it's cleared (clearSharedPayloads); app/share.tsx reads and clears it.
//
// It normally arrives as a link (finlyt://expo-sharing, see +native-intent.tsx). That link can be
// missed when Finlyt was already open in the background, so this also looks for a waiting share
// whenever Finlyt comes to the front, the way expo-sharing's own useIncomingShare does, and opens
// the share screen if nothing else has.
import { router } from "expo-router";
import { getSharedPayloads } from "expo-sharing";
import { useEffect } from "react";
import { AppState, BackHandler, Linking } from "react-native";

let handling = false;
// Until when a save (or putting the check away) should take you back to the app you shared from.
// A share that's left alone for longer doesn't send you anywhere later.
let returnUntil = 0;
const RETURN_WINDOW_MS = 10 * 60 * 1000;
// Whether Finlyt's screen was opened by a link (a share, a widget, a notification, the app-icon
// shortcut) rather than from the app icon. Going "back" from code only puts Finlyt in the
// background for a screen opened from the icon: Android 12+ closes any other one, and coming back
// to Finlyt then rebuilt it while the app was still running, which left it black (the user: "the
// app gets blacked out after returning from sharing the screenshot").
let openedByLink = false;

export const incomingShare = {
  /**
   * A share is being logged. Once it's saved, or its check is closed, Finlyt goes back to the app
   * it was shared from (GPay, Messages), the way sharing into other apps works (the user: "please
   * bring the user back to gpay").
   */
  expectReturn() {
    returnUntil = Date.now() + RETURN_WINDOW_MS;
  },
  /** Something else is being logged now: stay in Finlyt afterwards. */
  forgetReturn() {
    returnUntil = 0;
  },
  /**
   * The share is logged (or put away): Home for a moment, so "Saved" shows, then back to the app it
   * came from. Finlyt goes to the background, it isn't closed (Android 12+ does that for Back on a
   * screen opened from the app icon, and MainActivity does it on older versions). A screen the
   * share itself opened (or a widget, a notification) would be closed instead, so Finlyt stays on
   * Home. True if it went to Home (the caller doesn't need to go back).
   */
  returnIfShared(): boolean {
    if (Date.now() > returnUntil) return false;
    returnUntil = 0;
    router.dismissTo("/");
    if (!openedByLink) setTimeout(() => BackHandler.exitApp(), 900);
    return true;
  },
  /**
   * Called each time the app's screen mounts (the root layout): was it opened from the app icon,
   * or by a link? A share arrives as one (finlyt://expo-sharing) when it's what opened Finlyt.
   */
  noteHowOpened() {
    void Linking.getInitialURL()
      .then((url) => {
        openedByLink = url != null;
      })
      .catch(() => {
        openedByLink = true; // not sure: don't risk closing the screen
      });
  },
  /** The share screen has it (until it's read and cleared): nothing else should open it. */
  claim() {
    handling = true;
  },
  release() {
    handling = false;
  },
};

function waiting(): number {
  try {
    return getSharedPayloads().length;
  } catch {
    return 0;
  }
}

/** Mounted once Home is reachable (the tabs layout). */
export function useIncomingShareWatcher() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // A short wait first, so a share that came as a link has opened the share screen already.
    const check = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const count = waiting();
        if (count === 0 || handling) return;
        console.log(`[share] ${count} shared item(s) waiting with no screen open: opening it`);
        router.push("/share");
      }, 700);
    };
    check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    return () => {
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, []);
}
