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
import { AppState } from "react-native";

let handling = false;

export const incomingShare = {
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
