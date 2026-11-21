// The trip budget chat, kept outside the screen like the check-in (lib/plan-chat): leave
// mid-conversation and it's there when you come back, and a slow reply can notify you. It starts
// over once the trip is saved, after a few hours, when someone else signs in, or with "Start over".
import { useSyncExternalStore } from "react";

import { api, ApiError } from "./api";
import { alertIfAway } from "./reply-alert";
import type { ChatMessage, ProposedTrip, TripTurn } from "./types";

type State = {
  messages: ChatMessage[];
  /** Finlyt's latest budget, once nothing is left to ask; `round` changes with each new one. */
  trip: ProposedTrip | null;
  round: number;
  options: string[];
  pending: boolean;
  error: string | null;
  /** The trip was saved (its id): the chat is finished. */
  savedId: number | null;
};

const EMPTY: State = { messages: [], trip: null, round: 0, options: [], pending: false, error: null, savedId: null };
const KEEP_MS = 6 * 60 * 60 * 1000;
const URL = "/trip/chat";

let state: State = EMPTY;
let ownerId: number | null = null;
let touchedAt = 0;
let generation = 0;
let watcher: (() => boolean) | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  touchedAt = Date.now();
  listeners.forEach((listener) => listener());
}

function explain(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) {
    return "Trip budgets aren't switched on for your Finlyt server yet. It needs one more backend deploy.";
  }
  return (e as Error).message;
}

async function request(history: ChatMessage[]) {
  const mine = generation;
  set({ messages: history, pending: true, error: null, options: [] });
  try {
    const turn = await api<TripTurn>("/api/trips/chat", {
      method: "POST",
      body: { messages: history.map(({ role, text }) => ({ role, text })) },
    });
    if (mine !== generation) return;
    set({
      messages: [...history, { role: "finlyt", text: turn.reply }],
      trip: turn.trip,
      round: turn.trip ? state.round + 1 : state.round,
      options: turn.options ?? [],
      pending: false,
    });
    alertIfAway(watcher?.() ?? false, turn.trip ? "Your trip budget is ready" : "Finlyt replied", turn.reply, URL);
  } catch (e) {
    if (mine !== generation) return;
    set({ pending: false, error: explain(e) });
    alertIfAway(watcher?.() ?? false, "Finlyt couldn't reply", explain(e), URL);
  }
}

export const tripChat = {
  enter(userId: number | null) {
    const stale = state.savedId !== null || userId !== ownerId || (!state.pending && Date.now() - touchedAt > KEEP_MS);
    ownerId = userId;
    if (stale) tripChat.startOver();
    else if (state.messages.length === 0 && !state.pending) void request([]);
  },
  startOver() {
    generation += 1;
    state = EMPTY;
    void request([]);
  },
  retry() {
    if (!state.pending) void request(state.messages);
  },
  send(text: string) {
    const words = text.trim();
    if (!words || state.pending) return;
    void request([...state.messages, { role: "user", text: words }]);
  },
  finish(text: string, tripId: number) {
    set({ messages: [...state.messages, { role: "finlyt", text }], savedId: tripId, options: [] });
  },
  watch(isWatching: (() => boolean) | null) {
    watcher = isWatching;
  },
};

export function useTripChatState(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}
