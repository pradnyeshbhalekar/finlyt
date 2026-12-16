// What's being logged on Home: the composer's text and voice note, a proposal waiting for a
// quick check, and the last save (for Undo). Kept outside React so Home and the Review screen
// share it.
import { useSyncExternalStore } from "react";

import type { BankTxnItem, HabitAlert, Proposal, TripNote } from "./types";

export type VoiceNote = { uri: string; ms: number };
/** Gemini's reading of `input`, waiting to be checked. */
export type Pending = { proposal: Proposal; input: string };
export type Saved = {
  message: string;
  expenseIds: number[];
  input: string;
  questions: string[];
  /** Only plain expenses can be undone (deleting them); paybacks and txn marks can't yet. */
  undoable: boolean;
  /** Small-habit lines the server sent back; Home shows one, per the alert setting. */
  habits?: HabitAlert[];
  /** For entries saved on a trip's days: the part each went against, or a question about it. */
  trip?: TripNote[];
};

type State = {
  text: string;
  note: VoiceNote | null;
  pending: Pending | null;
  saved: Saved | null;
  /** A one-line reply from Gemini when nothing could be saved, e.g. what it couldn't work out. */
  notice: string | null;
  /** The bank payment the composer is asking about, if one is picked. */
  txn: BankTxnItem | null;
  /** Entries saved on a trip's days whose part isn't known: asked on Home until answered. */
  tripAsks: TripNote[];
  /** Text shared into Finlyt from another app is in the box, for Home to send like a paste. */
  shared: boolean;
};

let state: State = {
  text: "",
  note: null,
  pending: null,
  saved: null,
  notice: null,
  txn: null,
  tripAsks: [],
  shared: false,
};
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

export const logDraft = {
  setText(text: string) {
    set({ text, notice: null });
  },
  setNote(note: VoiceNote | null) {
    set({ note, notice: null });
  },
  notice(message: string | null) {
    set({ notice: message });
  },
  /** Text shared from another app (a bank SMS from Messages): Home sends it like a paste. */
  share(text: string) {
    set({ text: text.slice(0, 4000), shared: true, notice: null, pending: null });
  },
  /** Home has the shared text in hand: returns it once, then forgets it was shared. */
  takeShared(): string | null {
    if (!state.shared) return null;
    set({ shared: false });
    return state.text.trim() || null;
  },
  selectTxn(txn: BankTxnItem | null) {
    set({ txn, notice: null });
  },
  /** Gemini answered; show its entries for a check. The composer is cleared. */
  hold(pending: Pending) {
    set({ pending, text: "", note: null, saved: null, notice: null });
  },
  /** Throw the proposal away and put the words back in the composer to edit. */
  discard() {
    set({ text: state.pending?.input ?? state.text, pending: null });
  },
  saved(saved: Saved) {
    const asks = (saved.trip ?? []).filter((n) => n.kind === "ask");
    set({ saved, pending: null, text: "", note: null, notice: null, txn: null, tripAsks: [...state.tripAsks, ...asks] });
  },
  /** After Undo: bring the words back so they can be fixed and sent again. */
  undone() {
    const gone = new Set(state.saved?.expenseIds ?? []);
    set({ text: state.saved?.input ?? "", saved: null, tripAsks: state.tripAsks.filter((n) => !gone.has(n.expense_id)) });
  },
  clearSaved() {
    set({ saved: null });
  },
  /** A trip question was answered, or put off. */
  tripAnswered(expenseId: number) {
    set({ tripAsks: state.tripAsks.filter((n) => n.expense_id !== expenseId) });
  },
  get(): State {
    return state;
  },
};

export function useLogDraft(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
