// Scan & pay in progress, kept outside the screen so it survives leaving it: the QR that was
// scanned, the payment handed to a UPI app (a "flight") and how it came back, the payment apps
// on this phone, and what's remembered between payments (the app used last, and which of your
// accounts each app pays from).
//
// A flight is written to the phone's storage before the payment app opens. Android can stop
// Finlyt while you're in that app; the flight is then still there on the next launch, and Finlyt
// asks whether it went through instead of losing it. It's cleared once the payment is logged or
// you say it didn't happen.
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";

import { UpiPay, type UpiApp } from "../../modules/upi-pay";
import { parseUpiQr, payLink, readReply, type Outcome, type UpiQr } from "./pay";

const KEY = "finlyt.pay";

export type Flight = {
  userId: number | null;
  qr: UpiQr;
  amountPaise: number;
  app: { id: string; name: string };
  /** When the payment app was opened: the entry's time. */
  startedAt: string;
  /** The QR was opened as scanned and the amount typed in the payment app, so Finlyt's amount
   *  is only what was typed here first: it's asked about before logging (confirmAmount). */
  asScanned: boolean;
  /** "waiting": still in the payment app. */
  outcome: Outcome | "waiting";
  /** Who said so: the payment app, or you when it didn't say. */
  saidBy: "app" | "you";
  ref: string | null;
};

type Kept = { lastApp: string | null; accounts: Record<string, number>; flight: Flight | null };

type State = Kept & {
  /** Scanned and waiting for an amount and a payment app. */
  qr: UpiQr | null;
  /** The amount typed for that QR, kept so trying again doesn't mean typing it again. */
  amountPaise: number | null;
  /** null until the phone has been asked. */
  apps: UpiApp[] | null;
  /** Why the payment app couldn't be opened, shown on whichever step is in front. */
  notice: string | null;
  /** The flight is logged or left out and the sheet is closing: it's cleared once it has gone,
   *  so the sheet doesn't go blank on its way out. */
  settled: boolean;
  /** The half-height sheet over Home is up (components/pay-sheet): how the payment went, and
   *  the entry to save. Closing it keeps the payment; Home's button brings it back. */
  open: boolean;
  /** The note typed in the sheet, kept if the sheet is put away before saving. */
  note: string;
};

let state: State = {
  lastApp: null,
  accounts: {},
  flight: null,
  qr: null,
  amountPaise: null,
  apps: null,
  notice: null,
  settled: false,
  open: false,
  note: "",
};
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function keep(): Promise<void> {
  // A failed payment isn't worth asking about after a restart: only what's still open is kept.
  const open = state.flight && !state.settled && state.flight.outcome !== "failed";
  const flight = open ? state.flight : null;
  const kept: Kept = { lastApp: state.lastApp, accounts: state.accounts, flight };
  return SecureStore.setItemAsync(KEY, JSON.stringify(kept)).catch((e) => console.warn("[pay] couldn't keep the payment", e));
}

function load(): Promise<void> {
  loading ??= SecureStore.getItemAsync(KEY)
    .then((saved) => {
      if (!saved) return;
      const kept = JSON.parse(saved) as Partial<Kept>;
      // A kept flight still "waiting" was cut off: Finlyt was stopped while the payment app was
      // open, so its answer never arrived. It becomes a question.
      const cutOff = kept.flight?.outcome === "waiting" ? { ...kept.flight, outcome: "unknown" as const } : kept.flight;
      set({
        lastApp: kept.lastApp ?? null,
        accounts: kept.accounts ?? {},
        // A flight made in this session is newer than what storage has.
        flight: state.flight ?? cutOff ?? null,
      });
    })
    .catch((e) => console.warn("[pay] couldn't read what was kept", e));
  return loading;
}

// The ones most people have come first; the rest (bank apps and others) by name.
const USUAL = ["com.google.android.apps.nbu.paisa.user", "com.phonepe.app", "net.one97.paytm", "in.org.npci.upiapp"];

function ordered(apps: UpiApp[], lastApp: string | null): UpiApp[] {
  const rank = (app: UpiApp) => (app.id === lastApp ? -1 : USUAL.includes(app.id) ? USUAL.indexOf(app.id) : USUAL.length);
  return [...apps].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export const NEEDS_UPDATE = "Scan & pay needs the newest Finlyt. Update the app, then try again.";

export const payDraft = {
  /** Called when Home opens: fetch Google's scanner ahead of the first scan, and find the apps. */
  warm() {
    void load();
    void UpiPay?.prepare().catch(() => {});
    void payDraft.findApps();
  },

  async findApps(): Promise<void> {
    if (!UpiPay) return;
    await load();
    try {
      set({ apps: ordered(await UpiPay.apps(), state.lastApp) });
    } catch (e) {
      console.warn("[pay] couldn't list payment apps", e);
      if (state.apps === null) set({ apps: [] });
    }
  },

  /**
   * After a launch or a change of person: someone else's payment is dropped. True when there's a
   * payment of yours to finish (answer how it went, or save it).
   */
  async restore(userId: number | null): Promise<boolean> {
    await load();
    if (state.settled) payDraft.done();
    const flight = state.flight;
    if (!flight || flight.outcome === "failed") return false;
    // Not known yet who's signed in: leave it alone until it is.
    if (userId === null) return false;
    if (flight.userId !== null && flight.userId !== userId) {
      set({ flight: null });
      void keep();
      return false;
    }
    return flight.outcome !== "waiting";
  },

  /**
   * Opens Google's scanner. `started` is true once a UPI QR was read (the screen then asks for
   * the amount); false if the scanner was closed. `error` says why a QR can't be paid.
   */
  async scan(): Promise<{ started: boolean; error?: string }> {
    if (!UpiPay) return { started: false, error: NEEDS_UPDATE };
    if (state.settled) payDraft.done();
    let text: string | null;
    try {
      text = await UpiPay.scan();
    } catch (e) {
      console.warn("[pay] scanner failed", e);
      const downloading = (e as { code?: string }).code === "ERR_SCANNER_DOWNLOADING";
      return {
        started: false,
        error: downloading
          ? "Google's scanner is still downloading (first time only). Try again in a few seconds."
          : "The scanner didn't open. It needs Google Play services; try again in a minute.",
      };
    }
    if (text === null) return { started: false };
    const qr = parseUpiQr(text);
    if ("error" in qr) return { started: false, error: qr.error };
    set({ qr, amountPaise: null, notice: null, flight: state.flight?.outcome === "failed" ? null : state.flight });
    void payDraft.findApps();
    return { started: true };
  },

  /**
   * Hands the payment to `app` and waits until you're back. How it went is in the flight; if the
   * app couldn't be opened, `notice` says why and the amount step is back in front.
   */
  async pay(userId: number | null, qr: UpiQr, amountPaise: number, app: UpiApp, asScanned = false): Promise<void> {
    if (!UpiPay) {
      set({ notice: NEEDS_UPDATE });
      return;
    }
    const flight: Flight = {
      userId,
      qr,
      amountPaise,
      app: { id: app.id, name: app.name },
      startedAt: new Date().toISOString(),
      asScanned,
      outcome: "waiting",
      saidBy: "app",
      ref: null,
    };
    set({ flight, qr, amountPaise, lastApp: app.id, notice: null, settled: false, note: "" });
    await keep();
    try {
      const reply = await UpiPay.pay(payLink(qr, amountPaise, asScanned), app.id);
      // Only if this is still the payment being waited on (not one answered by hand meanwhile).
      if (state.flight?.startedAt === flight.startedAt && state.flight.outcome === "waiting") {
        set({ flight: { ...flight, ...readReply(reply) }, open: true });
        void keep();
      }
    } catch (e) {
      console.warn("[pay] the payment app didn't open", e);
      const gone = (e as { code?: string }).code === "ERR_APP_GONE";
      set({
        flight: null,
        notice: gone
          ? `${app.name} isn't on this phone any more. Pick another app.`
          : `${app.name} didn't open. Try again, or pick another app.`,
      });
      void keep();
      if (gone) void payDraft.findApps();
    }
  },

  /** You said how it went, because the app didn't (or you know better). */
  answer(outcome: "success" | "failed" | "unknown") {
    if (!state.flight) return;
    set({ flight: { ...state.flight, outcome, saidBy: "you" }, open: true });
    void keep();
  },

  /** Bring the sheet up for the payment in hand (Home's "Finish your payment", or after a launch). */
  show() {
    if (heldFlight(state)) set({ open: true });
  },

  /** Put the sheet away; the payment stays until it's logged or left out. */
  hide() {
    set({ open: false });
  },

  setNote(note: string) {
    set({ note });
  },

  /** The amount was typed in the payment app, not passed by Finlyt: you've said what it was. */
  confirmAmount(amountPaise: number) {
    if (!state.flight) return;
    set({ flight: { ...state.flight, amountPaise, asScanned: false } });
    void keep();
  },

  /** Back to the amount and the apps, for the same QR. */
  again() {
    if (!state.flight) return;
    set({ qr: state.flight.qr, amountPaise: state.flight.amountPaise, flight: null, notice: null, open: false });
    void keep();
  },

  /** Which of your accounts a payment app pays from: asked once, changed any time. */
  rememberAccount(appId: string, accountId: number) {
    set({ accounts: { ...state.accounts, [appId]: accountId } });
    void keep();
  },

  /** Logged, or left out on purpose: nothing is asked about it again. The sheet keeps showing
   *  it while it closes, then calls done(). */
  settle() {
    set({ settled: true });
    void keep();
  },

  /** Clears everything about the payment in hand. */
  done() {
    set({ flight: null, qr: null, amountPaise: null, notice: null, settled: false, open: false, note: "" });
    void keep();
  },



  get(): State {
    return state;
  },
};

/** The payment that still needs an answer or a save, if there is one. */
export function heldFlight({ flight, settled }: Pick<State, "flight" | "settled">): Flight | null {
  return flight && !settled && flight.outcome !== "failed" && flight.outcome !== "waiting" ? flight : null;
}

export function usePayDraft(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
