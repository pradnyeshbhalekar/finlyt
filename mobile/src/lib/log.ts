// Turning Gemini's proposal into what /api/log/commit saves.
import type { LogCommit, Proposal } from "./types";

export function proposalToCommit(p: Proposal, noteRaw: string | null): LogCommit {
  return {
    expenses: p.expenses.map((e) => ({
      occurred_at: e.occurred_at,
      description: e.description,
      category_id: e.category_id,
      payments: e.payments.map((x) => ({
        account_id: x.account_id,
        amount_paise: x.amount_paise,
        bank_txn_id: x.bank_txn_id,
      })),
      dues: e.dues,
      note_raw: noteRaw,
    })),
    settlements: p.settlements.map((s) => ({
      person_name: s.person_name,
      amount_paise: s.amount_paise,
      bank_txn_id: s.bank_txn_id,
      settled_at: s.settled_at,
      treat: s.treat,
    })),
    transfers: p.transfers.map((t) => t.bank_txn_id),
    ignored: p.ignored.map((t) => t.bank_txn_id),
    debts: (p.debts ?? []).map((d) => ({
      person_name: d.person_name,
      amount_paise: d.amount_paise,
      description: d.description,
      category_id: d.category_id,
      note_raw: noteRaw,
      occurred_at: d.occurred_at,
    })),
    repayments: (p.repayments ?? []).map((r) => ({
      person_name: r.person_name,
      amount_paise: r.amount_paise,
      bank_txn_id: r.bank_txn_id,
      account_id: r.account_id ?? undefined,
      paid_at: r.paid_at,
      treat: r.treat,
    })),
  };
}

export function entryCount(p: Proposal): number {
  return (
    p.expenses.length +
    p.settlements.length +
    p.transfers.length +
    p.ignored.length +
    (p.debts?.length ?? 0) +
    (p.repayments?.length ?? 0)
  );
}

/**
 * Anything flagged as not adding up, or that Finlyt asked about. Such proposals always get a
 * check, even with "Check before saving" off: nothing it wasn't sure of is saved unseen.
 */
export function hasIssues(p: Proposal): boolean {
  return (
    p.questions.length > 0 ||
    p.expenses.some((e) => e.issues.length > 0) ||
    p.settlements.some((s) => s.issues.length > 0) ||
    (p.debts ?? []).some((d) => d.issues.length > 0) ||
    (p.repayments ?? []).some((r) => r.issues.length > 0)
  );
}

export function savedMessage(body: LogCommit): string {
  const parts: string[] = [];
  const n = body.expenses.length;
  if (n) parts.push(`${n} ${n === 1 ? "entry" : "entries"}`);
  const treats = body.settlements.filter((x) => x.treat).length + (body.repayments ?? []).filter((x) => x.treat).length;
  const s = body.settlements.filter((x) => !x.treat).length;
  if (s) parts.push(`${s} payback${s === 1 ? "" : "s"}`);
  if (treats) parts.push(`${treats} treat${treats === 1 ? "" : "s"}`);
  const d = body.debts?.length ?? 0;
  if (d) parts.push(`${d} ${d === 1 ? "thing" : "things"} you owe`);
  const r = (body.repayments ?? []).filter((x) => !x.treat).length;
  if (r) parts.push(`${r} paid back`);
  return parts.length ? `Saved ${parts.join(" and ")}` : "Saved";
}

/** Undo deletes the saved entries, so only saves made of plain entries can be undone. */
export function isUndoable(body: LogCommit): boolean {
  return (
    body.settlements.length +
      body.transfers.length +
      body.ignored.length +
      (body.debts?.length ?? 0) +
      (body.repayments?.length ?? 0) ===
    0
  );
}

const QUESTION_START =
  /^(how|what|where|when|who|whom|which|why|show|list|tell|did|do|does|am|is|are|kitna|kitne|kitni|kab|kahan|kaha|kaun|kis|kya)\b/i;

/** "where did my money go?" goes to Ask; "chai 40 cash" gets logged. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  return t.endsWith("?") || (QUESTION_START.test(t) && !/\d/.test(t.split(/\s+/)[0] ?? ""));
}

const SMS_AMOUNT = /(?:rs\.?|inr|₹)\s*\d|(?:debited|credited)\s+(?:by|for|with)?\s*\d/i;
const SMS_VERB = /\b(?:debited|credited|sent|spent|received|withdrawn|paid|deducted|purchase)\b/i;
const SMS_BANK = /\b(?:a\/c|acct|account|card|upi|vpa|ref\s*no|refno|neft|imps|bank)\b|\b[x*]+\d{3,4}\b/i;

/**
 * A bank's SMS ("Sent Rs.450 from HDFC Bank A/C *1234 to …"), pasted in. The server reads these
 * by rules, without AI (backend bank_sms.py); this only decides it isn't a question for Ask and
 * that "Paste a bank SMS" found one.
 */
export function looksLikeBankSms(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length >= 30 && SMS_AMOUNT.test(t) && SMS_VERB.test(t) && SMS_BANK.test(t);
}
