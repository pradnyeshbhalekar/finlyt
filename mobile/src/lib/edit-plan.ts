// Changing the plan and what Finlyt remembers by hand, after they were saved: this month's budget,
// the limits from today, planned items, commitments, the income and its note, memory notes, and a
// habit's name and goal. The check-in chat stays the guided way; these change one thing at a time
// and never move another number to make it fit (the server's `fit` says whether it does).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { scheduleWidgetRefresh } from "@/widgets/refresh";

import { api } from "./api";
import { setAsideLeft, type Limits } from "./plan-maths";
import type { Commitment, Habits, MoneyMemory, PlannedItem, PlanStatus, PlanWeeks } from "./types";

/** Whether the limits fit what the budget leaves, from the start of today to the month's end. */
export type PlanFit = {
  room_paise: number;
  projected_paise: number;
  /** Negative: the limits need this much more than is left. */
  spare_paise: number;
};

/** GET /api/plan with what changing it by hand needs (older servers leave these out). */
export type EditablePlanStatus = PlanStatus & {
  fit?: PlanFit | null;
  /** This month's spending by category id, trips left out. */
  spent_by_category?: Record<string, number>;
};

/** A commitment with what was paid before Finlyt apart from what logged payments added. */
export type EditableCommitment = Commitment & { paid_before_paise?: number; paid_logged_paise?: number };

export type PlannedItemFields = {
  description: string;
  amount_paise: number;
  due_on: string | null;
  category_id: number | null;
};

/**
 * What's left for everyday spending from the start of today to the month's end, with a different
 * budget or set-aside items: the server's own sum (`fit.room_paise`), redone from the status so it
 * follows a change before it's saved. Null without a budget.
 */
export function everydayRoom(st: EditablePlanStatus, change: { budget?: number; items?: PlannedItem[] } = {}): number | null {
  const budget = change.budget ?? st.budget_paise;
  if (budget == null) return null;
  let held = st.planned_left_paise;
  if (change.items && st.spent_by_category) {
    held += setAsideLeft(change.items, st.spent_by_category) - setAsideLeft(st.planned_items, st.spent_by_category);
  }
  return budget - st.spent_month_paise - held + st.today_spent_paise;
}

/** The limits in effect today, as the plan card's sums take them. */
export function currentLimits(st: PlanStatus): Limits | null {
  const p = st.plan;
  if (!p) return null;
  return { daily: p.daily_limit_paise, bigDays: p.big_days_per_week, big: p.big_day_limit_paise ?? p.daily_limit_paise };
}

function usePlanChange<T>(request: (arg: T) => Promise<EditablePlanStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => {
      queryClient.setQueryData(["plan"], status);
      void queryClient.invalidateQueries({ queryKey: ["plan", "weeks"] });
      // The saving plan and the month report read the budget and the limits.
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
      void queryClient.invalidateQueries({ queryKey: ["report"] });
      scheduleWidgetRefresh();
    },
  });
}

export function useSetBudget() {
  return usePlanChange((monthly_budget_paise: number) =>
    api<EditablePlanStatus>("/api/plan/budget", { method: "PUT", body: { monthly_budget_paise } }),
  );
}

/** What the part of the budget the limits don't use is for; null to be asked again. */
export function useSetSpareFor() {
  return usePlanChange((spare_for: "cushion" | null) => api<EditablePlanStatus>("/api/plan/spare", { method: "PUT", body: { spare_for } }));
}

/** From today: earlier days keep the limits they had. */
export function useSetLimits() {
  return usePlanChange((limits: { daily_limit_paise: number; big_day_limit_paise: number | null; big_days_per_week: number }) =>
    api<EditablePlanStatus>("/api/plan/limits", { method: "PUT", body: limits }),
  );
}

/** This week and the ones after it, day by day. (Refetched with everything under "plan".) */
export function usePlanWeeks() {
  return useQuery({ queryKey: ["plan", "weeks"], queryFn: () => api<PlanWeeks>("/api/plan/weeks"), retry: false });
}

/**
 * Say a day (YYYY-MM-DD) is a bigger day, with the plan's bigger limit or one of its own, or that
 * it isn't: today or a past day then stays over its limit and isn't asked about again.
 */
export function useSetPlanDay() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ day, big, limit_paise = null }: { day: string; big: boolean; limit_paise?: number | null }) =>
      api<PlanWeeks>(`/api/plan/days/${day}`, { method: "PUT", body: { big, limit_paise } }),
    onSuccess: (weeks) => {
      queryClient.setQueryData(["plan", "weeks"], weeks);
      queryClient.setQueryData(["plan"], weeks.status);
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
      void queryClient.invalidateQueries({ queryKey: ["report"] });
      scheduleWidgetRefresh();
    },
  });
}

export function useAddPlannedItem() {
  return usePlanChange((item: PlannedItemFields) => api<EditablePlanStatus>("/api/plan/items", { method: "POST", body: item }));
}

/** Only the fields given change; a null day or category clears it. */
export function useChangePlannedItem() {
  return usePlanChange(({ id, ...patch }: Partial<PlannedItemFields> & { id: number }) =>
    api<EditablePlanStatus>(`/api/plan/items/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeletePlannedItem() {
  return usePlanChange((id: number) => api<EditablePlanStatus>(`/api/plan/items/${id}`, { method: "DELETE" }));
}

// ── What Finlyt remembers ────────────────────────────────────────────────────

function useMemoryEdit<T>(request: (arg: T) => Promise<MoneyMemory>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      queryClient.setQueryData(["memory"], data);
      void queryClient.invalidateQueries({ queryKey: ["plan"] });
      void queryClient.invalidateQueries({ queryKey: ["saving"] }); // income and commitments set the target
    },
  });
}

/** The income and its note ("" clears the note; leaving it out keeps it). */
export function useSaveIncome() {
  return useMemoryEdit((body: { monthly_income_paise: number; note?: string }) =>
    api<MoneyMemory>("/api/memory/income", { method: "PUT", body }),
  );
}

export type CommitmentFields = {
  title: string;
  monthly_paise: number;
  /** 0 clears it. */
  total_paise: number;
  paid_before_paise: number;
  category_id: number | null;
  notes: string | null;
};

/** Only the fields given change. */
export function useEditCommitment() {
  return useMemoryEdit(({ id, ...patch }: Partial<CommitmentFields> & { id: number }) =>
    api<MoneyMemory>(`/api/memory/commitments/${id}`, { method: "PATCH", body: patch }),
  );
}

/** Added by hand: one with the same name is a 409 (`commitment_exists`), to ask about, not merged. */
export function useAddCommitment() {
  return useMemoryEdit((c: CommitmentFields) =>
    api<MoneyMemory>("/api/memory/commitments?only_new=1", {
      method: "POST",
      body: { ...c, total_paise: c.total_paise || null },
    }),
  );
}

export function useAddNote() {
  return useMemoryEdit((text: string) => api<MoneyMemory>("/api/memory/notes", { method: "POST", body: { text } }));
}

export function useEditNote() {
  return useMemoryEdit(({ id, text }: { id: number; text: string }) =>
    api<MoneyMemory>(`/api/memory/notes/${id}`, { method: "PATCH", body: { text } }),
  );
}

// ── Small habits ─────────────────────────────────────────────────────────────

/** A habit's name, or the goal what it saves goes to (null: none). Only once it has a decision. */
export function useEditHabit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ key, ...patch }: { key: string; label?: string; goal_id?: number | null }) =>
      api<Habits>(`/api/habits/${encodeURIComponent(key)}`, { method: "PATCH", body: patch }),
    onSuccess: (data) => {
      queryClient.setQueryData(["habits"], data);
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
    },
  });
}
