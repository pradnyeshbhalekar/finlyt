// Fixing money records after they're saved: a payback (someone paid you back), money you owe, a
// bank payment set aside as a transfer, income or ignored, and people (rename, forget a UPI ID,
// merge two that are the same person, delete one nobody links to). Everything here refreshes all
// money views afterwards, and the People list too.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { useRefreshMoney } from "./queries";
import type { ActivityItem, BankTxnItem } from "./types";

/** A payback as History shows it. `settlement_ids` (newer servers) is what changes or deletes it. */
export type PaybackItem = Extract<ActivityItem, { type: "payback" }> & {
  person_id?: number;
  bank_txn_id?: number | null;
  settlement_ids?: number[];
};

/** Money you owe, as History shows it. `expense_id` is the repayment entry, once it's paid back. */
export type DebtItem = Extract<ActivityItem, { type: "debt" }> & { person_id?: number; expense_id?: number | null };

export type SetAsideItem = Extract<ActivityItem, { type: "bank" }>;
export type SetAsideStatus = SetAsideItem["status"];

/** Someone on the People screen, with where things stand with them. */
export type PersonDetail = {
  id: number;
  name: string;
  /** Lower-cased UPI IDs and bank names they were matched by. */
  aliases: string[];
  owes_me_paise: number;
  i_owe_paise: number;
  /** Entries they owe you part of. */
  dues_count: number;
  /** Things they paid for you. */
  debts_count: number;
};

/** When a rename hits someone else's name: who that is, so the app can offer to merge. */
export type NameTaken = { person_id: number; name: string };

/** To log (and the composer) only look this far back, so an older payment can't go back there. */
export const TO_LOG_DAYS = 14;

/** 45000 → "450", 45050 → "450.50" (what goes in an amount box). */
export function rupeeInput(paise: number): string {
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

function useRefreshAll() {
  const refresh = useRefreshMoney();
  const queryClient = useQueryClient();
  return () => Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["people"] })]);
}

// ── Paybacks ─────────────────────────────────────────────────────────────────

/** A new amount and/or time. The server spreads it over their dues again, oldest first. */
export function useEditPayback() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (body: { settlement_ids: number[]; amount_paise?: number; settled_at?: string }) =>
      api<PaybackItem>("/api/paybacks", { method: "PATCH", body }),
    onSuccess: refresh,
  });
}

/** What it paid is owed again; a UPI credit goes back to To log. */
export function useDeletePayback() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (settlement_ids: number[]) =>
      api<void>("/api/paybacks", { method: "DELETE", body: { settlement_ids } }),
    onSuccess: refresh,
  });
}

// ── Money you owe ────────────────────────────────────────────────────────────

/** Only the fields sent change. Once it's paid back, who and how much are refused (409). */
export function useEditDebt() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: number;
      person_name?: string;
      amount_paise?: number;
      description?: string;
      category_id?: number | null;
      occurred_at?: string;
    }) => api<DebtItem>(`/api/debts/${id}`, { method: "PATCH", body: patch }),
    onSuccess: refresh,
  });
}

/** A repayment, if there was one, stays as an entry. */
export function useDeleteDebt() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/debts/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
}

// ── Bank payments set aside ──────────────────────────────────────────────────

/** Switch between transfer, income and ignored, or "pending" to put it back in To log. */
export function useSetAside() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: SetAsideStatus | "pending" }) =>
      api<BankTxnItem>(`/api/txns/${id}`, { method: "PATCH", body: { status } }),
    onSuccess: refresh,
  });
}

// ── People ───────────────────────────────────────────────────────────────────

export function usePeople() {
  return useQuery({
    queryKey: ["people"],
    queryFn: () => api<{ items: PersonDetail[] }>("/api/people"),
    // Money changes elsewhere don't refresh this list, so read it fresh each time it's opened.
    refetchOnMount: "always",
    retry: false, // older servers don't have it
  });
}

/** Rename, or forget UPI IDs. A name someone else has fails with code `name_taken` (details: NameTaken). */
export function useChangePerson() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; name?: string; remove_aliases?: string[] }) =>
      api<PersonDetail>(`/api/people/${id}`, { method: "PATCH", body: patch }),
    onSuccess: refresh,
  });
}

/** `id` and `into` are the same person: everything of `id`'s moves to `into`, then `id` goes. */
export function useMergePerson() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, into }: { id: number; into: number }) =>
      api<PersonDetail>(`/api/people/${id}/merge`, { method: "POST", body: { into_person_id: into } }),
    onSuccess: refresh,
  });
}

/** Only someone no entry or debt links to. */
export function useDeletePerson() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/people/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
}
