import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File } from "expo-file-system";

import { api, queryString } from "./api";
import { scheduleMidweek } from "./notifications";
import type {
  Account,
  ActivityPage,
  DuplicateGroup,
  Goal,
  HabitAlert,
  HabitDecision,
  HabitQuestion,
  Habits,
  SavingPlan,
  SalaryMonth,
  Savings,
  AskThread,
  AskThreadList,
  AskTurn,
  ActivityItem,
  Balances,
  BankTxnItem,
  ChatMessage,
  Expense,
  ExpenseList,
  ImportBatch,
  ImportEntry,
  ImportPreview,
  ImportResult,
  ImportSource,
  MonthReport,
  MoneyMemory,
  LogCommit,
  LogCommitResult,
  Meta,
  NewExpense,
  PlanStatus,
  PlanTurn,
  Proposal,
  ProposedPlan,
  FeedbackIn,
  Stats,
  ProposedTrip,
  Trip,
  TripItemDraft,
  TripNote,
  TripSummary,
  UpiPaid,
} from "./types";

export function useMeta() {
  return useQuery({
    queryKey: ["meta"],
    queryFn: () => api<Meta>("/api/meta"),
    staleTime: 5 * 60_000,
  });
}

export function useStats(from: string, to: string) {
  return useQuery({
    queryKey: ["stats", from, to],
    queryFn: () => api<Stats>(`/api/stats${queryString({ from, to })}`),
  });
}

export function useExpenses(params: { from?: string; to?: string; limit?: number; category_id?: number } = {}) {
  return useQuery({
    queryKey: ["expenses", params],
    queryFn: () => api<ExpenseList>(`/api/expenses${queryString(params)}`),
  });
}

/** One entry, for its full-screen view. */
export function useExpense(id: number) {
  return useQuery({
    queryKey: ["expenses", "one", id],
    queryFn: () => api<Expense>(`/api/expenses/${id}`),
    enabled: Number.isFinite(id),
  });
}

/** Refetch everything money-related, e.g. after something was saved or settled. */
export function useRefreshMoney() {
  const queryClient = useQueryClient();
  return () => {
    // The midweek warning says what's used of the week: worked out again after every change.
    void scheduleMidweek();
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ["stats"] }),
      queryClient.invalidateQueries({ queryKey: ["expenses"] }),
      queryClient.invalidateQueries({ queryKey: ["meta"] }),
      queryClient.invalidateQueries({ queryKey: ["plan"] }),
      queryClient.invalidateQueries({ queryKey: ["txns"] }),
      queryClient.invalidateQueries({ queryKey: ["activity"] }),
      queryClient.invalidateQueries({ queryKey: ["balances"] }),
      queryClient.invalidateQueries({ queryKey: ["report"] }),
      queryClient.invalidateQueries({ queryKey: ["memory"] }),
      queryClient.invalidateQueries({ queryKey: ["duplicates"] }),
      queryClient.invalidateQueries({ queryKey: ["habits"] }),
      queryClient.invalidateQueries({ queryKey: ["saving"] }),
      queryClient.invalidateQueries({ queryKey: ["trips"] }),
      queryClient.invalidateQueries({ queryKey: ["monthly"] }),
    ]);
  };
}

/** Change an entry (only the fields sent change): its day, what it was for, its category, or how
 *  it was paid (new payments replace the old ones, and your share follows the new total). */
export function useUpdateExpense() {
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: number;
      occurred_at?: string;
      description?: string;
      category_id?: number | null;
      payments?: { account_id: number; amount_paise: number; bank_txn_id?: number | null }[];
      dues?: { person_name: string; amount_paise: number }[];
      note_raw?: string | null;
    }) =>
      api<Expense>(`/api/expenses/${id}`, { method: "PATCH", body: patch }),
    onSuccess: refresh,
  });
}

// ── Accounts (the ways you pay) ──────────────────────────────────────────────

export function useAddAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; kind: Account["kind"] }) => api<Account>("/api/accounts", { method: "POST", body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["meta"] }),
  });
}

export function useChangeAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: number; name?: string; is_primary?: boolean }) =>
      api<Account>(`/api/accounts/${id}`, { method: "PATCH", body: patch }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["meta"] }),
  });
}

/** Kotak, DNS Bank and the like become one account called Bank, entries and all (Cash stays). */
export function useOneBank() {
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: () => api<{ items: Account[]; moved: number }>("/api/accounts/one-bank", { method: "POST" }),
    onSuccess: refresh,
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/accounts/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["meta"] }),
  });
}

export function useCreateExpense() {
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: (body: NewExpense) => api<Expense & { habits?: HabitAlert[]; trip?: TripNote[] }>("/api/expenses", { method: "POST", body }),
    onSuccess: refresh,
  });
}

export function useDeleteExpense() {
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/expenses/${id}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
}

/** Send a voice note and/or text to Gemini. Returns an editable proposal; nothing is saved. */
export function useProposeLog() {
  return useMutation({
    mutationFn: ({ text, audioUri, txnIds }: { text: string; audioUri: string | null; txnIds?: number[] }) => {
      if (!audioUri) {
        return api<Proposal>("/api/log/propose", { method: "POST", body: { text, txn_ids: txnIds } });
      }
      const recording = new File(audioUri);
      const form = new FormData();
      form.append("text", text);
      if (txnIds) form.append("txn_ids", JSON.stringify(txnIds));
      // Expo's fetch (SDK 58) doesn't take React Native's { uri, name, type } parts. It takes
      // any object with name, type and bytes(), so read the recording through expo-file-system.
      const audio = {
        name: "note.aac",
        type: "audio/aac",
        bytes: async () => new Uint8Array(await recording.arrayBuffer()),
      };
      form.append("audio", audio as unknown as Blob);
      return api<Proposal>("/api/log/propose", { method: "POST", form });
    },
  });
}

/** A payment made with Scan & pay → the entry Finlyt would log for it. Nothing is saved. */
export function useProposeUpi() {
  return useMutation({
    mutationFn: (body: UpiPaid) => api<Proposal>("/api/log/upi", { method: "POST", body }),
  });
}

export function useCommitLog() {
  const refresh = useRefreshMoney();
  return useMutation({
    mutationFn: (body: LogCommit) =>
      api<LogCommitResult>("/api/log/commit", { method: "POST", body }),
    onSuccess: refresh,
  });
}

/** Today's limit and what's left, the buffer, and this month's budget. */
export function usePlan() {
  return useQuery({
    queryKey: ["plan"],
    queryFn: () => api<PlanStatus>("/api/plan"),
    retry: false, // an older server without planning just hides it
  });
}

export function usePlanChat() {
  const queryClient = useQueryClient();
  return useMutation({
    // Only role and text go to the server (the screen keeps more on each message).
    mutationFn: (messages: ChatMessage[]) =>
      api<PlanTurn>("/api/plan/chat", {
        method: "POST",
        body: { messages: messages.map(({ role, text }) => ({ role, text })) },
      }),
    onSuccess: (turn) => {
      if (turn.memory_updates?.length) void queryClient.invalidateQueries({ queryKey: ["memory"] });
    },
  });
}

/** A plan as POST /api/plan (and an import with a plan) takes it. */
function planBody(plan: ProposedPlan) {
  return {
    monthly_budget_paise: plan.monthly_budget_paise,
    daily_limit_paise: plan.daily_limit_paise,
    big_day_limit_paise: plan.big_days_per_week > 0 ? plan.big_day_limit_paise : null,
    big_days_per_week: plan.big_day_limit_paise ? plan.big_days_per_week : 0,
    planned_items: plan.planned_items.map((i) => ({
      description: i.description,
      amount_paise: i.amount_paise,
      due_on: i.due_on,
      category_id: i.category_id,
    })),
    notes: plan.notes,
  };
}

export function useSavePlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (plan: ProposedPlan) => api<PlanStatus>("/api/plan", { method: "POST", body: planBody(plan) }),
    onSuccess: (status) => {
      queryClient.setQueryData(["plan"], status);
      void queryClient.invalidateQueries({ queryKey: ["plan", "weeks"] });
    },
  });
}

/** Bank payments waiting to be explained (last 14 days). */
export function usePendingTxns() {
  return useQuery({
    queryKey: ["txns"],
    queryFn: () => api<{ items: BankTxnItem[] }>("/api/txns"),
    retry: false, // older servers don't have it
  });
}

export function useResolveTxn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: "transfer" | "ignored" | "income" }) =>
      api<BankTxnItem>(`/api/txns/${id}/resolve`, { method: "POST", body: { status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["txns"] }),
  });
}

/** History: every kind of event, newest first, a page at a time. */
export function useActivity() {
  return useInfiniteQuery({
    queryKey: ["activity"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<ActivityPage>(`/api/activity${queryString({ limit: 60, before: pageParam ?? undefined })}`),
    getNextPageParam: (last) => last.next_before,
  });
}

/** History's search: entries and money owed by amount, name, what it was, category or day. */
export function useActivitySearch(q: string) {
  return useQuery({
    queryKey: ["activity", "search", q],
    queryFn: () =>
      api<{ items: ActivityItem[]; total_paise: number; more: boolean }>(`/api/activity/search${queryString({ q })}`),
    enabled: q.length > 0,
    placeholderData: (previous) => previous,
  });
}

/** Who owes me, and whom I owe. */
export function useBalances() {
  return useQuery({ queryKey: ["balances"], queryFn: () => api<Balances>("/api/people/balances") });
}

/** Ask a question in a saved chat, or start one (`threadId` null). The server keeps the history. */
export function useAsk() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ text, threadId }: { text: string; threadId: number | null }) =>
      api<AskTurn>("/api/ask", { method: "POST", body: { text, thread_id: threadId ?? undefined } }),
    onSuccess: (turn) => {
      void queryClient.invalidateQueries({ queryKey: ["ask-threads"] });
      if (turn.memory_updates?.length) {
        void queryClient.invalidateQueries({ queryKey: ["memory"] });
        void queryClient.invalidateQueries({ queryKey: ["plan"] });
      }
    },
  });
}

/** Past Ask chats, newest first. The server deletes ones untouched for `keep_days`. */
export function useAskThreads(enabled: boolean) {
  return useQuery({
    queryKey: ["ask-threads"],
    queryFn: () => api<AskThreadList>("/api/ask/threads"),
    enabled,
    retry: false,
  });
}

export function fetchAskThread(id: number) {
  return api<AskThread>(`/api/ask/threads/${id}`);
}

export function useDeleteAskThread() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/ask/threads/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ask-threads"] }),
  });
}

/** A separate sign-in token for an AI assistant (MCP client) such as Claude. */

// ── Import from an AI chat ───────────────────────────────────────────────────

export function fetchImportPrompt() {
  return api<{ prompt: string }>("/api/import/prompt");
}

export function useImportPreview() {
  return useMutation({
    mutationFn: ({ text, source }: { text: string; source: ImportSource }) =>
      api<ImportPreview>("/api/import/preview", { method: "POST", body: { text, source } }),
  });
}

const ENTRY_FIELDS = [
  "kind",
  "occurred_at",
  "description",
  "category_id",
  "amount_paise",
  "my_share_paise",
  "payments",
  "dues",
  "person_name",
  "note_raw",
] as const;

export function useImportCommit() {
  const refresh = useRefreshMoney();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      entries,
      plan,
      source,
      rawText,
    }: {
      entries: ImportEntry[];
      /** The chat's plan for this month, when it's being brought in too. */
      plan: ProposedPlan | null;
      source: ImportSource;
      rawText: string;
    }) =>
      api<ImportResult>("/api/import/commit", {
        method: "POST",
        body: {
          source,
          raw_text: rawText,
          entries: entries.map((e) => Object.fromEntries(ENTRY_FIELDS.map((k) => [k, e[k]]))),
          ...(plan ? { plan: planBody(plan) } : {}),
        },
      }),
    onSuccess: (result) => {
      void refresh();
      void queryClient.invalidateQueries({ queryKey: ["imports"] });
      if (result.plan_saved) void queryClient.invalidateQueries({ queryKey: ["plan"] });
    },
  });
}

export function useImportBatches() {
  return useQuery({
    queryKey: ["imports"],
    queryFn: () => api<{ items: ImportBatch[] }>("/api/import/batches"),
    retry: false, // older servers don't have imports
  });
}

export function useUndoImport() {
  const refresh = useRefreshMoney();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<void>(`/api/import/batches/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void refresh();
      void queryClient.invalidateQueries({ queryKey: ["imports"] });
    },
  });
}

// ── Month reports and what Finlyt remembers ──────────────────────────────────

/** `month` is YYYY-MM; omit it for this month. */
export function useMonthReport(month?: string) {
  return useQuery({
    queryKey: ["report", month ?? "current"],
    queryFn: () => api<MonthReport>(`/api/reports/month${queryString({ month })}`),
    retry: false,
  });
}

export function useMemory() {
  return useQuery({ queryKey: ["memory"], queryFn: () => api<MoneyMemory>("/api/memory"), retry: false });
}

function useMemoryChange<T>(request: (arg: T) => Promise<MoneyMemory>) {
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

export function useSetIncome() {
  return useMemoryChange((monthly_income_paise: number | null) =>
    monthly_income_paise
      ? api<MoneyMemory>("/api/memory/income", { method: "PUT", body: { monthly_income_paise } })
      : api<MoneyMemory>("/api/memory/income", { method: "DELETE" }),
  );
}

export function useChangeCommitment() {
  return useMemoryChange(({ id, ...patch }: { id: number; monthly_paise?: number; active?: boolean; match_words?: string[] }) =>
    api<MoneyMemory>(`/api/memory/commitments/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeleteCommitment() {
  return useMemoryChange((id: number) => api<MoneyMemory>(`/api/memory/commitments/${id}`, { method: "DELETE" }));
}

export function useDeleteNote() {
  return useMemoryChange((id: number) => api<MoneyMemory>(`/api/memory/notes/${id}`, { method: "DELETE" }));
}

/** Expenses that look like the same thing twice. */
export function useDuplicates() {
  return useQuery({
    queryKey: ["duplicates"],
    queryFn: () => api<{ groups: DuplicateGroup[] }>("/api/expenses/duplicates"),
    retry: false,
  });
}

// ── Savings goals ────────────────────────────────────────────────────────────

export function useGoals() {
  return useQuery({ queryKey: ["goals"], queryFn: () => api<{ items: Goal[] }>("/api/goals"), retry: false });
}

export function useGoal(id: number) {
  return useQuery({ queryKey: ["goals", id], queryFn: () => api<Goal>(`/api/goals/${id}`), enabled: Number.isFinite(id) });
}

function useGoalChange<T>(request: (arg: T) => Promise<Goal | void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
      void queryClient.invalidateQueries({ queryKey: ["memory"] });
    },
  });
}

export function useCreateGoal() {
  return useGoalChange((body: { name: string; target_paise: number; due_on: string | null }) =>
    api<Goal>("/api/goals", { method: "POST", body }),
  );
}

export function useUpdateGoal() {
  return useGoalChange(({ id, ...patch }: { id: number; name?: string; target_paise?: number; due_on?: string | null }) =>
    api<Goal>(`/api/goals/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeleteGoal() {
  return useGoalChange((id: number) => api<void>(`/api/goals/${id}`, { method: "DELETE" }));
}

export function useGoalDeposit() {
  return useGoalChange(({ id, amount_paise, note }: { id: number; amount_paise: number; note?: string }) =>
    api<Goal>(`/api/goals/${id}/deposits`, { method: "POST", body: { amount_paise, note } }),
  );
}

/** Feedback from Settings, emailed to whoever runs Finlyt (POST /api/feedback). */
export function useSendFeedback() {
  return useMutation({
    mutationFn: (body: FeedbackIn) => api<{ sent: boolean }>("/api/feedback", { method: "POST", body }),
  });
}

// ── Small habits and the saving plan ─────────────────────────────────────────

export function useHabits() {
  return useQuery({ queryKey: ["habits"], queryFn: () => api<Habits>("/api/habits"), retry: false });
}

/** The check-in's closing question about one habit (null: nothing to ask). */
export function fetchHabitQuestion() {
  return api<{ question: HabitQuestion | null }>("/api/habits/question").then((r) => r.question);
}

function useHabitChange<T>(request: (arg: T) => Promise<Habits>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      queryClient.setQueryData(["habits"], data);
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
      void queryClient.invalidateQueries({ queryKey: ["memory"] });
    },
  });
}

export function useDecideHabit() {
  return useHabitChange(({ key, ...body }: HabitDecision & { key: string }) =>
    api<Habits>(`/api/habits/${encodeURIComponent(key)}`, { method: "PUT", body }),
  );
}

export function useForgetHabit() {
  return useHabitChange((key: string) => api<Habits>(`/api/habits/${encodeURIComponent(key)}`, { method: "DELETE" }));
}

export function useSavingPlan() {
  return useQuery({ queryKey: ["saving"], queryFn: () => api<SavingPlan>("/api/saving"), retry: false });
}

export function useSetSavingTarget() {
  const queryClient = useQueryClient();
  return useMutation({
    // An amount, a share of take-home income ({ percent }), or null for Finlyt's suggestion.
    mutationFn: (target: number | null | { percent: number }) =>
      api<SavingPlan>("/api/saving", {
        method: "PUT",
        body: target !== null && typeof target === "object" ? { target_paise: null, percent: target.percent } : { target_paise: target },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(["saving"], data);
      void queryClient.invalidateQueries({ queryKey: ["memory"] });
    },
  });
}

// ── Money saved ──────────────────────────────────────────────────────────────

export function useSavings() {
  return useQuery({ queryKey: ["savings"], queryFn: () => api<Savings>("/api/savings"), retry: false });
}

function useSavingsChange<T>(request: (arg: T) => Promise<Savings>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      queryClient.setQueryData(["savings"], data);
      void queryClient.invalidateQueries({ queryKey: ["saving"] });
    },
  });
}

/** What you already have saved: Finlyt counts from there. */
export function useStartSavings() {
  return useSavingsChange((amount_paise: number) => api<Savings>("/api/savings/start", { method: "PUT", body: { amount_paise } }));
}

/** What went to savings from a month that's over (0: nothing did). */
export function useAnswerSavedMonth() {
  return useSavingsChange(({ month, amount_paise }: { month: string; amount_paise: number }) =>
    api<Savings>(`/api/savings/month/${month}`, { method: "PUT", body: { amount_paise } }),
  );
}

/** Add (positive) or take out (negative). */
export function useMoveSavings() {
  return useSavingsChange((move: { amount_paise: number; note?: string }) => api<Savings>("/api/savings", { method: "POST", body: move }));
}

export function useChangeSavingsEntry() {
  return useSavingsChange(({ id, ...patch }: { id: number; amount_paise?: number; note?: string | null }) =>
    api<Savings>(`/api/savings/${id}`, { method: "PATCH", body: patch }),
  );
}

export function useDeleteSavingsEntry() {
  return useSavingsChange((id: number) => api<Savings>(`/api/savings/${id}`, { method: "DELETE" }));
}

// ── Salary month ─────────────────────────────────────────────────────────────

export function useSalaryMonth() {
  return useQuery({ queryKey: ["salary-month"], queryFn: () => api<SalaryMonth>("/api/salary-month"), retry: false });
}

/** Where every month starts changes what "this month" adds up to everywhere. */
function useSalaryChange<T>(request: (arg: T) => Promise<SalaryMonth>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (data) => {
      queryClient.setQueryData(["salary-month"], data);
      for (const key of ["stats", "plan", "report", "saving", "goals", "trips"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

/** My salary came in on this day (YYYY-MM-DD): the month it pays for starts then. */
export function useSalaryCameIn() {
  return useSalaryChange((day: string) => api<SalaryMonth>("/api/salary-month", { method: "PUT", body: { day } }));
}

/** That month (YYYY-MM) goes back to starting on its 1st. */
export function useForgetSalaryDay() {
  return useSalaryChange((month: string) => api<SalaryMonth>(`/api/salary-month/${month}`, { method: "DELETE" }));
}

// ── Trip budgets ─────────────────────────────────────────────────────────────

export function useTrips() {
  return useQuery({
    queryKey: ["trips"],
    queryFn: () => api<{ trips: TripSummary[] }>("/api/trips"),
    retry: false, // older servers don't have it
  });
}

export function useTrip(id: number) {
  return useQuery({ queryKey: ["trips", id], queryFn: () => api<Trip>(`/api/trips/${id}`), enabled: Number.isFinite(id) });
}

/** A change to a trip: everything that shows trip or plan numbers is fetched again. */
function useTripChange<T, R>(request: (arg: T) => Promise<R>) {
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

export function useSaveTrip() {
  return useTripChange((trip: ProposedTrip) =>
    api<Trip>("/api/trips", {
      method: "POST",
      body: {
        name: trip.name,
        place: trip.place,
        starts_on: trip.starts_on,
        ends_on: trip.ends_on,
        people: trip.people,
        items: trip.items,
      },
    }),
  );
}

export function useDeleteTrip() {
  return useTripChange((id: number) => api<void>(`/api/trips/${id}`, { method: "DELETE" }));
}

export type TripItemChange = Partial<Pick<TripItemDraft, "label" | "status" | "limit_paise" | "paid_paise" | "paid_logged" | "estimate">>;

export function useUpdateTripItem(tripId: number) {
  return useTripChange(({ itemId, change }: { itemId: number; change: TripItemChange }) =>
    api<Trip>(`/api/trips/${tripId}/items/${itemId}`, { method: "PATCH", body: change }),
  );
}

export function useAddTripItem(tripId: number) {
  return useTripChange((item: TripItemDraft) => api<Trip>(`/api/trips/${tripId}/items`, { method: "POST", body: item }));
}

export function useDeleteTripItem(tripId: number) {
  return useTripChange((itemId: number) => api<Trip>(`/api/trips/${tripId}/items/${itemId}`, { method: "DELETE" }));
}

/** Save what was paid ahead for a part (a stay's advance) as an entry. */
export function useLogTripPaid(tripId: number) {
  return useTripChange(({ itemId, accountId, occurredAt }: { itemId: number; accountId: number; occurredAt: string }) =>
    api<Trip>(`/api/trips/${tripId}/items/${itemId}/log-paid`, {
      method: "POST",
      body: { account_id: accountId, occurred_at: occurredAt },
    }),
  );
}

/** Put an entry in a trip (and a part of it), or take it out (both null). */
export function useSetExpenseTrip() {
  return useTripChange(({ expenseId, tripId, itemId }: { expenseId: number; tripId: number | null; itemId: number | null }) =>
    api<{ expense_id: number; trip_id: number | null; trip_item_id: number | null; text: string | null }>(
      `/api/expenses/${expenseId}/trip`,
      { method: "PUT", body: { trip_id: tripId, trip_item_id: itemId } },
    ),
  );
}
