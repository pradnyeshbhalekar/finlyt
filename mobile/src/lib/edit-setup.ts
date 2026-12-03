// Changing the setup things after they're saved: categories (add, rename, hide, order), a trip's
// own details and what each part is, money put towards a goal, and whether an account is bank or
// cash. Server side: routes/categories.py, trips.py, goals.py and accounts.py.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";
import { type TripItemChange, useRefreshMoney } from "./queries";
import type { Account, Category, Goal, Trip, TripKind } from "./types";

// ── Categories ───────────────────────────────────────────────────────────────

/** A category as the Categories screen lists it: hidden ones too, with how many entries use it. */
export type CategoryItem = Category & { hidden: boolean; entry_count: number };

export function useAllCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: () => api<{ items: CategoryItem[] }>("/api/categories"),
    retry: false, // older servers don't have it
  });
}

/** Names show up in History, the plan and reports, so those are fetched again too. */
function useCategoryChange<T, R>(request: (arg: T) => Promise<R>) {
  const queryClient = useQueryClient();
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void refresh();
    },
  });
}

export function useAddCategory() {
  return useCategoryChange((name: string) => api<CategoryItem>("/api/categories", { method: "POST", body: { name } }));
}

export function useChangeCategory() {
  return useCategoryChange(({ id, ...patch }: { id: number; name?: string; hidden?: boolean }) =>
    api<CategoryItem>(`/api/categories/${id}`, { method: "PATCH", body: patch }),
  );
}

/** The visible categories' ids in their new order. The reply is the new list, used as it is so the
 *  screen doesn't jump back to the old order while it's fetched again. */
export function useOrderCategories() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: number[]) =>
      api<{ items: CategoryItem[] }>("/api/categories/order", { method: "PUT", body: { ids } }),
    onSuccess: (list) => {
      queryClient.setQueryData(["categories"], list);
      void queryClient.invalidateQueries({ queryKey: ["meta"] }); // only the pickers' order changes
    },
  });
}

// ── Trips ────────────────────────────────────────────────────────────────────

/** Like queries.ts's trip changes: everything that shows trip or plan numbers is fetched again. */
function useTripEdit<T>(request: (arg: T) => Promise<Trip>) {
  const queryClient = useQueryClient();
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["trips"] });
      void refresh();
    },
  });
}

export type TripChange = {
  name?: string;
  place?: string | null;
  starts_on?: string;
  ends_on?: string;
  people?: number;
  notes?: string | null;
  /** Move each dated part by as many days as the start moved. Otherwise parts keep their days. */
  move_days?: boolean;
};

export function useChangeTrip(tripId: number) {
  return useTripEdit((change: TripChange) => api<Trip>(`/api/trips/${tripId}`, { method: "PATCH", body: change }));
}

/** A part's fields, plus what it is and its day (null: the whole trip). */
export type TripItemEdit = TripItemChange & { kind?: TripKind; day?: string | null };

export function useEditTripItem(tripId: number) {
  return useTripEdit(({ itemId, change }: { itemId: number; change: TripItemEdit }) =>
    api<Trip>(`/api/trips/${tripId}/items/${itemId}`, { method: "PATCH", body: change }),
  );
}

// ── Savings goals: money in and out ──────────────────────────────────────────

function useGoalEdit<T>(request: (arg: T) => Promise<Goal>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["memory"] });
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
    },
  });
}

/** Positive is money put in, negative is taken out. `created_at` is when it happened. */
export function useChangeDeposit(goalId: number) {
  return useGoalEdit(
    ({ id, ...patch }: { id: number; amount_paise?: number; note?: string | null; created_at?: string }) =>
      api<Goal>(`/api/goals/${goalId}/deposits/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeleteDeposit(goalId: number) {
  return useGoalEdit((id: number) => api<Goal>(`/api/goals/${goalId}/deposits/${id}`, { method: "DELETE" }));
}

/** Archive a goal (it leaves the list and the plan) or bring it back. */
export function useArchiveGoal() {
  return useGoalEdit(({ id, archived }: { id: number; archived: boolean }) =>
    api<Goal>(`/api/goals/${id}`, { method: "PATCH", body: { archived } }),
  );
}

// ── Accounts ─────────────────────────────────────────────────────────────────

/** queries.ts's useChangeAccount, plus bank or cash. */
export function useEditAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; name?: string; is_primary?: boolean; kind?: Account["kind"] }) =>
      api<Account>(`/api/accounts/${id}`, { method: "PATCH", body: patch }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["meta"] }),
  });
}
