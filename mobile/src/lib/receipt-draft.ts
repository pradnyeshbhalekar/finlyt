// A scanned receipt being read, kept outside the screen so it survives leaving it: the pages
// (JPEGs in the app's cache, from modules/doc-scanner) and Finlyt's reading of them. Reading
// takes a few seconds, so if you go elsewhere a notification brings you back (lib/reply-alert).
// Cleared once it's saved or thrown away, or when someone else signs in.
import { File } from "expo-file-system";
import { useSyncExternalStore } from "react";

import { DocScanner } from "../../modules/doc-scanner";
import { api } from "./api";
import { billCamera, hasBillCamera } from "./bill-camera";
import { alertIfAway } from "./reply-alert";
import type { Proposal } from "./types";

type State = {
  pages: string[];
  reading: boolean;
  proposal: Proposal | null;
  error: string | null;
};

const EMPTY: State = { pages: [], reading: false, proposal: null, error: null };
const URL = "/receipt";

let state: State = EMPTY;
let ownerId: number | null = null;
/** Bumped on every reset, so a reading of a receipt that was thrown away is dropped. */
let generation = 0;
let watcher: (() => boolean) | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function upload(pages: string[]): Promise<Proposal> {
  const form = new FormData();
  pages.forEach((uri, i) => {
    const page = new File(uri);
    // Expo's fetch takes any object with name, type and bytes() as a file part (see useProposeLog).
    const part = { name: `page-${i + 1}.jpg`, type: "image/jpeg", bytes: async () => new Uint8Array(await page.arrayBuffer()) };
    form.append("image", part as unknown as Blob);
  });
  return api<Proposal>("/api/log/receipt", { method: "POST", form });
}

export const receiptDraft = {
  /** Called when the screen opens: another person's receipt is never shown. */
  enter(userId: number | null) {
    // The first visit after launch has no owner yet: the reading just started is this person's.
    if (ownerId !== null && userId !== ownerId) receiptDraft.reset();
    ownerId = userId;
  },
  reset() {
    generation += 1;
    set(EMPTY);
  },
  /** Send the scanned pages to be read. Nothing is saved. */
  async read(pages: string[]) {
    generation += 1;
    const mine = generation;
    set({ pages, reading: true, proposal: null, error: null });
    try {
      const proposal = await upload(pages);
      if (mine !== generation) return;
      set({ reading: false, proposal });
      const e = proposal.expenses[0];
      alertIfAway(
        watcher?.() ?? false,
        e ? "Your receipt is ready to check" : "Finlyt couldn't read the receipt",
        e ? `${e.description}. Tap to check it and say who owes you.` : (proposal.questions[0] ?? "Try scanning it again."),
        URL,
      );
    } catch (e) {
      if (mine !== generation) return;
      set({ reading: false, error: (e as Error).message });
      alertIfAway(watcher?.() ?? false, "Finlyt couldn't read the receipt", (e as Error).message, URL);
    }
  },
  /**
   * Opens Finlyt's own bill camera (components/bill-camera), or Google's document scanner on
   * builds without it or when asked for from the camera; once pages come back, starts reading
   * them. `started` is false if it was closed; `error` says why the scanner couldn't open.
   */
  async scan(): Promise<{ started: boolean; error?: string }> {
    if (hasBillCamera) {
      const taken = await billCamera.take();
      if (taken === null || (Array.isArray(taken) && !taken.length)) return { started: false };
      if (taken !== "google") {
        void receiptDraft.read(taken);
        return { started: true };
      }
    }
    if (!DocScanner) {
      return { started: false, error: "Scanning receipts needs the newest Finlyt. Update the app, then try again." };
    }
    try {
      const result = await DocScanner.scan(3);
      if (!result?.pages.length) return { started: false };
      void receiptDraft.read(result.pages);
      return { started: true };
    } catch (e) {
      console.warn("[receipt] scanner failed", e);
      return {
        started: false,
        error: "The scanner didn't open. It needs Google Play services; try again in a minute, or add it by hand.",
      };
    }
  },
  /**
   * A picture shared into Finlyt from another app (usually a UPI app's payment screen): made
   * smaller first, then read like a scanned page. Resolves once the shared file isn't needed any
   * more: expo-sharing's copy is deleted when the share is cleared (it was cleared first once, so
   * every shared picture failed to read).
   */
  async readShared(uri: string): Promise<void> {
    generation += 1;
    const mine = generation;
    set({ pages: [uri], reading: true, proposal: null, error: null });
    let page: string | null = null;
    try {
      if (DocScanner) page = await DocScanner.shrink(uri);
    } catch (e) {
      console.warn("[receipt] couldn't shrink the shared picture", e);
    }
    if (mine !== generation) return;
    if (page) {
      // Finlyt's own copy: the shared file can be cleared now.
      void receiptDraft.read([page]);
      return;
    }
    // No copy of our own: read the shared file before it's cleared.
    await receiptDraft.read([uri]);
  },
  retry() {
    if (state.pages.length) void receiptDraft.read(state.pages);
  },
  watch(isWatching: (() => boolean) | null) {
    watcher = isWatching;
  },
  get(): State {
    return state;
  },
};

export function useReceiptDraft(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
