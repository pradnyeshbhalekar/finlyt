// Finlyt's own camera for bills (components/bill-camera.tsx), in place of Google's document
// scanner (the user: "do we need to have this one? or we can have our own? the ui doesnt look good").
// Opened from anywhere and awaited the way the scanner was: take() resolves with the pages
// (JPEGs in the app's cache), "google" to use Google's scanner after all, or null if it was closed.
import { useSyncExternalStore } from "react";

import { camera } from "./camera";

export type BillCameraResult = string[] | "google" | null;

/** Builds with the in-app camera (0.1.10 on); older ones keep Google's scanner. */
export const hasBillCamera = camera !== null;

/** A long bill can take a few photos. */
export const MAX_PAGES = 3;

let open = false;
let resolve: ((result: BillCameraResult) => void) | null = null;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  open = next;
  listeners.forEach((listener) => listener());
}

export const billCamera = {
  take(): Promise<BillCameraResult> {
    resolve?.(null); // one at a time
    setOpen(true);
    return new Promise((r) => {
      resolve = r;
    });
  },
  finish(result: BillCameraResult) {
    const r = resolve;
    resolve = null;
    setOpen(false);
    r?.(result);
  },
};

export function useBillCameraOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
  );
}
