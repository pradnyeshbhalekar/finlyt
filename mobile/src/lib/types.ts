// Shapes returned by the Finlyt API. Amounts are integer paise; times are ISO strings in IST.

export type User = {
  id: number;
  email: string;
  name: string | null;
  picture_url: string | null;
  /** The account has been used before (something logged, imported or planned). Older servers
   *  leave it out. */
  set_up?: boolean;
};

export type Account = {
  id: number;
  name: string;
  kind: "bank" | "cash";
  bank_code: string | null;
  last4: string | null;
  is_primary: boolean;
};

/** `hidden`: put away in Categories. Still named on old entries, but not offered in pickers. */
export type Category = { id: number; name: string; emoji: string; color: string; hidden?: boolean };

export type Person = { id: number; name: string };

export type Meta = {
  user: User;
  timezone: string;
  server_time: string;
  accounts: Account[];
  categories: Category[];
  people: Person[];
  latest_import_at: string | null;
  /** Mail is set up on the server, so Send feedback works. Older servers leave it out. */
  feedback?: boolean;
};

export type Payment = {
  id: number;
  account_id: number;
  amount_paise: number;
  bank_txn_id: number | null;
};

export type Due = {
  id: number;
  person_id: number;
  person_name: string;
  amount_paise: number;
  settled_paise: number;
  status: "open" | "settled" | "written_off";
};

export type Expense = {
  id: number;
  occurred_at: string;
  description: string;
  category_id: number | null;
  total_paise: number;
  my_share_paise: number;
  note_raw: string | null;
  source: "log" | "manual" | "import";
  import_batch_id: number | null;
  payments: Payment[];
  dues: Due[];
  created_at: string;
  updated_at: string;
};

export type ExpenseList = { items: Expense[]; limit: number; offset: number };

export type Stats = {
  from: string;
  to: string;
  spend_paise: number;
  expense_count: number;
  by_category: { category_id: number | null; spend_paise: number; count: number }[];
  by_day: { day: string; spend_paise: number }[];
  by_account: { account_id: number; paid_paise: number }[];
  open_dues_paise: number;
};

export type NewExpense = {
  occurred_at: string;
  description: string;
  category_id: number | null;
  payments: { account_id: number; amount_paise: number; bank_txn_id?: number | null }[];
  dues: { person_name: string; amount_paise: number }[];
  note_raw?: string | null;
};

// ── Phase 3: voice/text logging ──────────────────────────────────────────────

/** A bank transaction waiting to be explained, labelled T1, T2… for Gemini. */
export type PendingTxn = {
  label: string;
  id: number;
  account_id: number;
  direction: "debit" | "credit";
  amount_paise: number;
  counterparty: string | null;
  occurred_at: string;
};

export type ProposedPayment = {
  account_id: number;
  amount_paise: number;
  bank_txn_id: number | null;
  txn_label: string | null;
};

/** Gemini's reading of one expense, already mapped to ids and paise. `issues` need a look. */
export type ProposedExpense = {
  occurred_at: string;
  description: string;
  category_id: number | null;
  total_paise: number;
  my_share_paise: number;
  payments: ProposedPayment[];
  dues: { person_name: string; amount_paise: number }[];
  issues: string[];
};

export type ProposedSettlement = {
  person_name: string;
  amount_paise: number;
  bank_txn_id: number | null;
  txn_label: string | null;
  owed_paise: number;
  /** When they paid: what I said, the bank credit's time, or now. */
  settled_at?: string;
  /** They treated me instead of paying the money back. */
  treat?: boolean;
  issues: string[];
};

export type TxnNote = { bank_txn_id: number; txn_label: string; reason: string };

export type Proposal = {
  debts?: ProposedDebt[];
  repayments?: ProposedRepayment[];
  transcript: string;
  questions: string[];
  txns: PendingTxn[];
  expenses: ProposedExpense[];
  settlements: ProposedSettlement[];
  transfers: TxnNote[];
  ignored: TxnNote[];
  model: string;
  /** The note only said the salary came in: nothing to log, ask which day instead. */
  salary?: { day: string; month: string; label: string };
  /** Scan & pay: nothing says what the payment was for, so the app asks with categories to tap. */
  ask_category?: boolean;
};

/** A payment made with Scan & pay, as sent to /api/log/upi. Everything but the note is certain. */
export type UpiPaid = {
  amount_paise: number;
  payee_vpa: string;
  payee_name: string | null;
  merchant_code: string | null;
  account_id: number;
  note?: string;
  paid_at: string;
};

export type LogCommit = {
  debts?: {
    person_name: string;
    amount_paise: number;
    description: string;
    category_id: number | null;
    note_raw?: string | null;
    occurred_at?: string;
  }[];
  repayments?: { person_name: string; amount_paise: number; bank_txn_id: number | null; account_id?: number; paid_at?: string; treat?: boolean }[];
  expenses: NewExpense[];
  settlements: { person_name: string; amount_paise: number; bank_txn_id: number | null; settled_at?: string; treat?: boolean }[];
  transfers: number[];
  ignored: number[];
};

export type LogCommitResult = {
  expense_ids: number[];
  settlement_count: number;
  transfer_count: number;
  ignored_count: number;
  /** Small-habit lines for what was just saved (older servers leave it out). */
  habits?: HabitAlert[];
  /** For entries saved on a trip's days: the part each went against, or a question about it. */
  trip?: TripNote[];
};

// ── Planning: monthly budget, Sunday check-in, daily limit ──────────────────

export type PlannedItem = {
  id?: number;
  description: string;
  amount_paise: number;
  spent_paise?: number;
  due_on: string | null;
  category_id: number | null;
  /** In a proposed plan: its day has gone (and money may still be held for it). */
  passed?: boolean;
};

/** A month as Finlyt counts it: from its 1st, or from the day the salary came in (if you log that). */
export type Period = {
  month: string; // YYYY-MM, the month it's named after
  label: string; // "December"
  start: string;
  end: string;
  /** It starts on a salary day you logged. */
  salary: boolean;
};

/** GET /api/salary-month. */
export type SalaryMonth = {
  /** You've logged at least one salary day. */
  on: boolean;
  today: string;
  current: Period;
  /** Around the turn of the month: the month whose salary Finlyt hasn't heard about yet. */
  ask: { month: string; label: string } | null;
  pay_days: (Period & { day: string })[];
};

/** One line in the count of money saved. A take-out has a negative amount. */
export type SavingsEntry = {
  id: number;
  kind: "start" | "month" | "add" | "take_out";
  label: string;
  amount_paise: number;
  month: string | null;
  note: string | null;
  day: string;
};

/** GET /api/savings. */
export type Savings = {
  total_paise: number;
  /** You've said what you already had, so Finlyt counts from there. */
  started: boolean;
  /** The month that just ended, until you say what it saved. */
  ask: { month: string; label: string; income_paise: number | null; spent_paise: number; left_paise: number | null } | null;
  entries: SavingsEntry[];
};

/** Today went past its limit and you haven't said whether it's a bigger day. */
export type BigDayAsk = {
  day: string;
  spent_paise: number;
  /** Today's limit as it stands (the usual day's). */
  limit_paise: number;
  /** What "yes" raises today to; null when the plan has one limit, so you say how much. */
  big_limit_paise: number | null;
  big_days_per_week: number;
  /** Bigger days this week already, today left out. */
  big_days_taken: number;
};

/** One day in the weeks view. */
export type PlanWeekDay = {
  day: string;
  when: "past" | "today" | "future";
  /** Null before the first limits were set. */
  limit_paise: number | null;
  big: boolean;
  /** A bigger day with its own limit, not the plan's. */
  own_limit: boolean;
  /** You answered "no": the day stays over. */
  said_no: boolean;
  /** Everyday spending that day (what counts against its limit); null for days still to come. */
  spent_paise: number | null;
  /** Everything spent that day, set-aside things and trips included (older servers leave it out). */
  total_spent_paise?: number | null;
  /** Past its limit with nothing said yet. */
  ask: boolean;
  editable: boolean;
  trip: boolean;
  next_month: boolean;
};

export type PlanWeek = {
  start: string;
  end: string;
  days: PlanWeekDay[];
  big_days: number;
  /** The plan's bigger days this week that no day is chosen for yet. */
  big_days_not_chosen: number;
  limit_total_paise: number;
  up_to_paise: number;
  spent_paise: number;
  total_spent_paise?: number;
};

/** GET /api/plan/weeks: this week and the ones after it. */
export type PlanWeeks = {
  today: string;
  check_in_weekday: number;
  period: Period;
  plan: PlanStatus["plan"];
  weeks: PlanWeek[];
  fit: { room_paise: number; projected_paise: number; spare_paise: number; chosen_extra_paise?: number } | null;
  status: PlanStatus;
};

export type PlanStatus = {
  today: string;
  month: string;
  /** Older servers leave this out. */
  period?: Period;
  /** What you said the budget's spare is for; null until you say. */
  spare_for?: "cushion" | null;
  income_paise?: number | null;
  /** Take-home income minus the budget: what's meant for saving. */
  outside_budget_paise?: number | null;
  days_left: number;
  budget_paise: number | null;
  spent_month_paise: number;
  planned_total_paise: number;
  planned_left_paise: number;
  planned_items: PlannedItem[];
  plan: {
    starts_on: string;
    /** The usual day's limit. */
    daily_limit_paise: number;
    /** A few bigger days a week get this limit (null for one flat limit). */
    big_day_limit_paise: number | null;
    big_days_per_week: number;
    weekly_paise: number;
    notes: string | null;
  } | null;
  today_spent_paise: number;
  /** The usual limit, or the bigger one if you said today is a bigger day. */
  today_limit_paise: number | null;
  /** Set when today is over its limit and you haven't answered yet (older servers leave it out). */
  big_day_ask?: BigDayAsk | null;
  today_is_big_day: boolean;
  /** Bigger days still left this week (null without bigger days). */
  big_days_left: number | null;
  /** Negative when over today's limit. Null without a plan. */
  today_left_paise: number | null;
  /** Kept aside from days under the limit, for unplanned things. */
  buffer_paise: number;
  /** Monthly things (recharge, subscriptions): what they come to, and what's still set aside. */
  monthly_total_paise?: number;
  monthly_left_paise?: number;
  available_paise: number | null;
  suggested_daily_limit_paise: number | null;
  /** The weekly check-in day, Monday 0 to Sunday 6. */
  check_in_weekday: number;
  check_in_due: boolean;
};

export type ProposedPlan = {
  monthly_budget_paise: number;
  daily_limit_paise: number;
  big_day_limit_paise: number | null;
  big_days_per_week: number;
  suggested_daily_limit_paise: number;
  /** What the budget leaves for everyday spending, and over how many days, to check the fit. */
  available_paise: number;
  days_left: number;
  planned_items: PlannedItem[];
  notes: string | null;
  issues: string[];
  // Where the budget goes, so the card can show it and redo the sums (older servers leave these out).
  spent_month_paise?: number;
  /** This month's spending by category id, trips left out. */
  spent_by_category?: Record<string, number>;
  trips?: { id: number; name: string; starts_on: string; ends_on: string; left_paise: number }[];
  trips_left_paise?: number;
  /** Monthly things still to pay this month (set aside first). */
  monthly_left_paise?: number;
  /** How my logged days usually go (last 4 weeks): a typical day, and 8 in 10 days under this. */
  typical_day_paise?: number | null;
  busy_day_paise?: number | null;
  check_in_weekday?: number;
};

export type ChatMessage = { role: "user" | "finlyt"; text: string };

/** `options`: answers to tap when Finlyt asked a question (you can always type your own). */
export type PlanTurn = {
  reply: string;
  options: string[];
  plan: ProposedPlan | null;
  memory_updates?: MemoryUpdate[];
  model: string;
};

// ── Bank transactions ────────────────────────────────────────────────────────

/** A bank payment waiting to be explained. */
export type BankTxnItem = {
  id: number;
  account_id: number;
  direction: "debit" | "credit";
  amount_paise: number;
  channel: string;
  counterparty: string | null;
  /** Readable name, e.g. "Zomato" for zomato@hdfcbank. */
  name: string;
  occurred_at: string;
  status: string;
};

// ── People: owing both ways ──────────────────────────────────────────────────

export type ProposedDebt = {
  person_name: string;
  amount_paise: number;
  description: string;
  category_id: number | null;
  /** When it happened: what I said, or now. */
  occurred_at?: string;
  issues: string[];
};

export type ProposedRepayment = {
  person_name: string;
  amount_paise: number;
  bank_txn_id: number | null;
  txn_label: string | null;
  /** With no bank payment: the account it's saved as paid from (my usual one unless I said). */
  account_id?: number | null;
  account_name?: string | null;
  paid_at?: string;
  owed_paise: number;
  /** I treated them instead of paying the money back: no account, no repayment entry. */
  treat?: boolean;
  issues: string[];
};

export type Balances = {
  owed_to_me: { person_id: number; name: string; amount_paise: number; items: { description: string; amount_paise: number }[] }[];
  i_owe: { person_id: number; name: string; amount_paise: number; items: { description: string; amount_paise: number }[] }[];
};

// ── History: everything, newest first ────────────────────────────────────────

export type ActivityItem = { at: string } & (
  | { type: "expense"; expense: Expense }
  | { type: "payback"; person: string; amount_paise: number; method: string; for: string[] }
  | {
      type: "debt";
      id: number;
      person: string;
      amount_paise: number;
      description: string;
      category_id: number | null;
      status: "open" | "settled";
      settled_at: string | null;
      /** "treat" when I treated them instead of paying back. */
      settled_by?: string | null;
    }
  | {
      type: "bank";
      id: number;
      status: "transfer" | "income" | "ignored";
      direction: "debit" | "credit";
      name: string;
      amount_paise: number;
      account_id: number;
    }
  | { type: "plan"; daily_limit_paise: number; notes: string | null }
);

export type ActivityPage = { items: ActivityItem[]; next_before: string | null };

// ── Ask Finlyt ───────────────────────────────────────────────────────────────

export type AskTurn = {
  thread_id: number;
  title: string;
  reply: string;
  /** Answers to tap when Finlyt asked a question back. */
  options: string[];
  /** A month report to show under the answer, with follow-up questions to tap. */
  report?: MonthReport | null;
  followups?: string[];
  /** What Finlyt remembered from this message. */
  memory_updates?: MemoryUpdate[];
  model: string;
  tools_used: string[];
};

/** A message in a saved chat. `tools_used` is what Finlyt looked at to answer. */
export type AskMessage = {
  id: number;
  role: "user" | "finlyt";
  text: string;
  tools_used: string[];
  options: string[];
  report?: MonthReport | null;
  followups?: string[];
  memory_updates?: MemoryUpdate[];
  created_at: string;
};

export type AskThreadSummary = { id: number; title: string; updated_at: string; preview: string };

export type AskThreadList = { items: AskThreadSummary[]; keep_days: number };

export type AskThread = { id: number; title: string; created_at: string; updated_at: string; messages: AskMessage[] };

// ── Import from an AI chat ───────────────────────────────────────────────────

export type ImportSource = "claude" | "chatgpt" | "gemini" | "other";

export type ImportEntry = {
  index: number;
  /** "skip" for income, transfers and entries that can't be saved (see skip_reason). */
  kind: "expense" | "payback" | "owe" | "repay" | "skip";
  skip_reason: string | null;
  occurred_at: string | null;
  day: string | null;
  description: string;
  category_id: number | null;
  amount_paise: number;
  my_share_paise: number | null;
  payments: { account_id: number; amount_paise: number; bank_txn_id: number | null }[];
  dues: { person_name: string; amount_paise: number }[];
  person_name: string | null;
  note_raw: string | null;
  warnings: string[];
  /** An expense on the same day for the same amount is already logged. */
  duplicate: boolean;
  include: boolean;
};

/** The chat's budget or plan for this month (a weekly budget comes as a daily limit). */
export type ImportedPlan = ProposedPlan & {
  /** "YYYY-MM": always this month. */
  month: string;
  weekly_budget_paise: number | null;
  /** This month already has a budget or plan, which this one replaces. */
  replaces: boolean;
};

export type ImportPreview = {
  source: ImportSource;
  /** The reply wasn't in the format, so the AI tidied it up. */
  repaired: boolean;
  entries: ImportEntry[];
  /** Older servers leave these out. */
  plan?: ImportedPlan | null;
  /** Why the chat's plan isn't coming in (another month, no budget), if it had one. */
  plan_note?: string | null;
  summary: {
    found: number;
    importable: number;
    duplicates: number;
    skipped: number;
    first_day: string | null;
    last_day: string | null;
    spent_paise: number;
  };
};

export type ImportResult = {
  /** Null when only the plan came in. */
  batch_id: number | null;
  imported: number;
  plan_saved?: boolean;
  saved: { expense: number; payback: number; owe: number; repay: number };
  skipped: { index: number; description: string; reason: string }[];
};

export type ImportBatch = {
  id: number;
  source: ImportSource;
  source_name: string;
  entry_count: number;
  created_at: string;
  first_day: string | null;
  last_day: string | null;
};

// ── Month reports and what Finlyt remembers ──────────────────────────────────

export type MonthReport = {
  month: string; // YYYY-MM
  label: string; // "November 2026"
  period?: Period;
  first_day: string;
  last_day: string;
  current: boolean;
  days_counted: number;
  days_in_month: number;
  spent_paise: number;
  entries: number;
  per_day_paise: number;
  /** Day-to-day spending, and one-offs (rent, bills, investments, anything ₹2,000+). */
  everyday_paise: number;
  one_off_paise: number;
  /** The month at today's rate: one-offs once, everyday spending projected (= spent for a past month). */
  pace_paise: number;
  last_month: { label: string; total_paise: number; same_point_paise: number };
  usual: { total_paise: number; months: number };
  categories: {
    category_id: number | null;
    name: string;
    spent_paise: number;
    entries: number;
    share: number;
    usual_paise: number | null;
    pace_paise: number;
  }[];
  by_day: { day: string; spent_paise: number }[];
  paid_from: { account_id: number; name: string; paid_paise: number }[];
  money_in: {
    income_paise: number;
    income_count: number;
    paybacks_paise: number;
    unexplained_credits: { count: number; paise: number };
    /** The monthly income Finlyt remembers (used when no bank credit is marked as income). */
    salary_paise: number | null;
    income_source: "bank" | "memory" | null;
    commitments_paise: number;
    /** Income left after spending, on pace for the current month. */
    left_paise: number | null;
    saved_share: number | null;
    /** Share of the month's income spent so far. */
    spent_share: number | null;
  };
  biggest: { expense_id: number; description: string; day: string; category: string; my_share_paise: number }[];
  regular: { description: string; category: string; typical_paise: number; months: number; last_day: string }[];
  /** Small habits this month, each against last month (older servers leave it out). */
  habits?: MonthHabits;
  owed: { to_me_paise: number; i_owe_paise: number };
  budget: {
    budget_paise: number | null;
    plan: PlanStatus["plan"];
    days_over_limit: number | null;
  };
  unlogged: { count: number; paise: number };
  notes: string[];
};

export type MemoryUpdate = { kind: "income" | "commitment" | "note" | "habit"; text: string };

export type Commitment = {
  id: number;
  title: string;
  monthly_paise: number;
  category_id: number | null;
  category: string | null;
  total_paise: number | null;
  paid_paise: number;
  left_paise: number | null;
  months_left: number | null;
  done: boolean;
  rules: { min_income_paise: number; monthly_paise: number }[];
  match_words: string[];
  starts_on: string;
  active: boolean;
  notes: string | null;
};

export type MoneyMemory = {
  monthly_income_paise: number | null;
  income_note: string | null;
  committed_paise: number;
  after_commitments_paise: number | null;
  commitments: Commitment[];
  notes: { id: number; text: string; created_at: string }[];
  updates?: MemoryUpdate[];
};

/** Expenses that look like the same thing twice (e.g. two imports of the same chat). */
export type DuplicateGroup = {
  day: string;
  total_paise: number;
  items: {
    id: number;
    description: string;
    category_id: number | null;
    source: "log" | "manual" | "import";
    import_batch_id: number | null;
    occurred_at: string;
  }[];
};

// ── Savings goals ────────────────────────────────────────────────────────────

export type Goal = {
  id: number;
  name: string;
  target_paise: number;
  saved_paise: number;
  left_paise: number;
  progress: number;
  due_on: string | null;
  months_left: number | null;
  /** What a month it takes to reach the target by its date. */
  monthly_needed_paise: number | null;
  saved_this_month_paise: number;
  done: boolean;
  archived: boolean;
  created_at: string;
  deposits?: { id: number; amount_paise: number; note: string | null; created_at: string }[];
};

// ── Small habits and the saving plan ────────────────────────────────────────

/** A line after saving: past a limit, a big delivery order, or a habit just spotted. */
export type HabitAlert = { key: string; label: string; kind: "over_limit" | "big_order" | "spotted"; text: string };

export type HabitStatus = "limit" | "keep" | "need" | "later";

export type HabitRule = {
  status: HabitStatus;
  /** At most this many times a week (0: stop). */
  times_per_week: number | null;
  /** Or a weekly budget (food delivery as meals). */
  paise_per_week: number | null;
  /** What a week cost when the limit was set. */
  baseline_paise_per_week: number;
  goal_id: number | null;
  decided_on: string;
};

export type Habit = {
  key: string;
  label: string;
  kind: "treat" | "repeat" | "delivery";
  /** Over the last 4 weeks. */
  days: number;
  times: number;
  spent_paise: number;
  typical_paise: number;
  month_paise: number;
  year_paise: number;
  /** The 4 weeks before. */
  previous_paise: number;
  this_week: { starts_on: string; times: number; spent_paise: number };
  rule: HabitRule | null;
  over: boolean;
  /** Since the limit, in full weeks; last week's on its own (null before a full week). */
  saved_paise: number | null;
  saved_last_week_paise: number | null;
  per_week: number;
  /** Food delivery: a weekly budget a little under a usual week. */
  suggested_budget_paise: number | null;
  /** Food delivery, before you've said how you use it. */
  needs_answer: boolean;
  last_on: string | null;
};

export type Habits = {
  window_days: number;
  week_starts_on: string;
  items: Habit[];
  needs: { key: string; label: string }[];
  total_month_paise: number;
  total_year_paise: number;
  update?: MemoryUpdate | null;
};

/** The month report's small habits: that calendar month, each against the month before. */
export type MonthHabits = {
  items: {
    key: string;
    label: string;
    kind: Habit["kind"];
    days: number;
    times: number;
    spent_paise: number;
    typical_paise: number;
    previous_paise: number;
    year_paise: number;
    rule: HabitRule | null;
  }[];
  /** Habits past the six shown. */
  more: number;
  spent_paise: number;
  previous_paise: number;
  previous_label: string;
  /** A year at this month's rate. */
  year_paise: number;
  /** Of the month's spending. */
  share: number;
};

/** A decision about a habit: the body of PUT /api/habits/<key>. */
export type HabitDecision = {
  status: HabitStatus;
  times_per_week?: number | null;
  paise_per_week?: number | null;
  label?: string;
  goal_id?: number | null;
  note?: string;
};

export type HabitQuestion = {
  key: string;
  label: string;
  kind: Habit["kind"];
  text: string;
  options: (HabitDecision & { label: string })[];
};

export type SavingPlan = {
  monthly_income_paise: number | null;
  committed_paise: number;
  after_commitments_paise: number | null;
  suggested_paise: number | null;
  target_paise: number | null;
  target_is_set: boolean;
  /** The target as a share of take-home income, when it was set that way. */
  target_percent?: number | null;
  /** The running count of money saved (older servers leave it out). */
  saved_total_paise?: number;
  /** This month's budget, or usual spending plus commitments. */
  spending_paise: number | null;
  spending_basis: "budget" | "usual" | null;
  usual_months: number;
  room_paise: number | null;
  fits: boolean | null;
  short_paise: number | null;
  goals: { id: number; name: string; left_paise: number; due_on: string | null; monthly_needed_paise: number | null }[];
  goals_monthly_paise: number;
  goals_need_more: boolean;
  habits_month_paise: number;
  habits_half_paise: number;
  habits_saved_paise: number;
  top_habit: { key: string; label: string; year_paise: number } | null;
  month: { spent_paise: number; left_to_spend_paise: number | null; days_left: number; per_day_paise: number | null };
  needs_income: boolean;
};

export type FeedbackKind = "idea" | "problem" | "praise";

export type FeedbackIn = {
  kind: FeedbackKind;
  message: string;
  app_version: string | null;
  device: string | null;
};

// ── Trip budgets: limits to stay inside for a trip (backend services/trips.py) ──

export type TripKind =
  | "travel"
  | "travel_snacks"
  | "stay"
  | "breakfast"
  | "brunch"
  | "lunch"
  | "snacks"
  | "dinner"
  | "activity"
  | "other";

/** One part of a trip's budget, as Finlyt proposes it or as I send it to be saved. */
export type TripItemDraft = {
  kind: TripKind;
  /** YYYY-MM-DD, or null for the whole trip (the stay, a round trip). */
  day: string | null;
  label: string;
  /** sorted: nothing to spend (included, at home, someone else's). */
  status: "to_spend" | "sorted";
  limit_paise: number;
  /** How much of the limit is already paid (a stay's advance). */
  paid_paise: number;
  /** Is that payment among my entries? null: nobody has said, so the app asks. */
  paid_logged: boolean | null;
  /** The limit is Finlyt's estimate, not a number I gave or confirmed. */
  estimate: boolean;
};

export type TripItem = TripItemDraft & { id: number; spent_paise: number; left_paise: number };

/** The budget Finlyt proposes at the end of the trip chat. `issues` is everything still unknown. */
export type ProposedTrip = {
  name: string;
  place: string | null;
  starts_on: string;
  ends_on: string;
  people: number;
  people_known: boolean;
  items: TripItemDraft[];
  total_paise: number;
  paid_paise: number;
  to_pay_paise: number;
  cap_paise: number | null;
  month: { available_paise: number; left_after_paise: number } | null;
  issues: string[];
};

export type TripTurn = { reply: string; options: string[]; trip: ProposedTrip | null; model: string };

export type TripQuestion = { item_id: number; kind: "paid_logged" | "no_limit" | "estimate"; text: string };

export type TripEntry = {
  id: number;
  description: string;
  my_share_paise: number;
  total_paise: number;
  occurred_at: string;
  category_id: number | null;
  trip_item_id: number | null;
  trip_prepaid: boolean;
};

export type TripSummary = {
  id: number;
  name: string;
  place: string | null;
  starts_on: string;
  ends_on: string;
  people: number;
  notes: string | null;
  state: "upcoming" | "active" | "done";
  limit_paise: number;
  paid_paise: number;
  spent_paise: number;
  other_spent_paise: number;
  /** Limits minus what's paid and spent; negative when the trip is over its budget. */
  left_paise: number;
  question_count: number;
};

export type Trip = TripSummary & {
  items: TripItem[];
  questions: TripQuestion[];
  entries: TripEntry[];
  /** Entries on the trip's days that aren't in any trip. */
  other_entries: TripEntry[];
};

export type TripOption = { trip_id: number | null; trip_item_id: number | null; label: string };

/** After saving an entry on a trip day: where it went (`tagged`), or a question with parts to tap. */
export type TripNote = {
  expense_id: number;
  trip_id: number;
  trip_name: string;
  description: string;
  kind: "tagged" | "ask";
  text: string;
  options: TripOption[];
};
