// Scan & pay, the parts that are only text: reading a scanned UPI QR, building the link a payment
// app opens, and reading what the app says when you come back. No imports, so it can be run and
// checked on its own (node scripts/check-pay.mjs).
//
// A UPI QR is a link: upi://pay?pa=shop@bank&pn=Shop%20Name&mc=5812&am=120.00&cu=INR&sign=…
// pa is who gets paid (their UPI ID), pn their name, mc a merchant category code, am the amount
// when the QR sets one, sign a signature some shops' QRs carry.

export type UpiQr = {
  /** The upi://pay link to open: the QR's own text, untouched. */
  link: string;
  vpa: string;
  /** The name printed in the QR, if it has one. The payment app shows the bank's verified name. */
  name: string | null;
  /** Set when the QR fixes the amount (a bill's QR); null for a shop's standing QR. */
  amountPaise: number | null;
  merchantCode: string | null;
};

export type Outcome = "success" | "failed" | "pending" | "unknown";

/** More than any UPI payment can be; also the server's limit. */
export const MAX_PAISE = 10_00_000_00;

const VPA = /^[a-z0-9][a-z0-9._-]{0,254}@[a-z][a-z0-9.-]{1,63}$/i;

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

/** "a=1&B=two%20words" → Map { a → "1", b → "two words" }. The first of a repeated key wins. */
function fields(query: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    const key = (eq < 0 ? part : part.slice(0, eq)).trim().toLowerCase();
    if (key && !out.has(key)) out.set(key, eq < 0 ? "" : decode(part.slice(eq + 1)).trim());
  }
  return out;
}

/** "120", "120.5", "120.00" → paise; null for nothing, zero or not a number. */
function paise(amount: string | undefined): number | null {
  const clean = (amount ?? "").replace(/,/g, "").trim();
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const value = Math.round(Number(clean) * 100);
  return value > 0 ? value : null;
}

/** Bharat QR (the EMV kind on bank stickers and card machines) is tag-length-value text. */
function tlv(text: string): Map<string, string> | null {
  const out = new Map<string, string>();
  let i = 0;
  while (i < text.length) {
    const head = text.slice(i, i + 4);
    if (!/^\d{4}$/.test(head)) return null;
    const length = Number(head.slice(2));
    const value = text.slice(i + 4, i + 4 + length);
    if (value.length !== length) return null;
    if (!out.has(head.slice(0, 2))) out.set(head.slice(0, 2), value);
    i += 4 + length;
  }
  return out;
}

/** A Bharat QR that carries a UPI ID, as the link a payment app opens; null if it has none. */
function bharatQrLink(text: string): string | { error: string } | null {
  const top = tlv(text);
  if (!top) return null;
  let vpa: string | null = null;
  for (let tag = 26; tag <= 51 && !vpa; tag += 1) {
    const inner = tlv(top.get(String(tag)) ?? "");
    // A000000524 is NPCI's id; under it, 01 is the UPI ID.
    if (inner?.get("00") === "A000000524" && VPA.test(inner.get("01") ?? "")) vpa = inner.get("01") ?? null;
  }
  if (!vpa) return null;
  if (top.has("53") && top.get("53") !== "356") return { error: "That QR asks for a currency other than rupees." };
  const parts = [`pa=${vpa}`];
  if (top.get("59")) parts.push(`pn=${encodeURIComponent(top.get("59") ?? "")}`);
  if (/^\d{4}$/.test(top.get("52") ?? "")) parts.push(`mc=${top.get("52")}`);
  const amount = paise(top.get("54"));
  if (amount) parts.push(`am=${(amount / 100).toFixed(2)}`);
  parts.push("cu=INR");
  return `upi://pay?${parts.join("&")}`;
}

/** What the scanner read → who to pay, or a line saying why Finlyt can't pay it. */
export function parseUpiQr(scanned: string): UpiQr | { error: string } {
  let text = scanned.trim();
  if (!text) return { error: "That QR was empty. Try scanning it again." };
  if (/^0002\d\d/.test(text)) {
    const link = bharatQrLink(text);
    if (link && typeof link !== "string") return link;
    if (!link) {
      return { error: "That QR is for card machines and has no UPI ID in it. Ask for the shop's UPI QR." };
    }
    text = link;
  }
  if (/^upi:\/\/mandate/i.test(text)) {
    return { error: "That QR sets up autopay, not a one-time payment. Open it in your payment app instead." };
  }
  if (!/^upi:\/\/pay\b/i.test(text)) {
    return {
      error: /^https?:\/\//i.test(text)
        ? "That QR opens a website, not a UPI payment."
        : "That isn't a UPI payment QR. Point the scanner at the shop's UPI QR.",
    };
  }
  const query = text.includes("?") ? text.slice(text.indexOf("?") + 1).split("#")[0] : "";
  const q = fields(query);
  const vpa = q.get("pa") ?? "";
  if (!VPA.test(vpa)) return { error: "That QR doesn't say who to pay. Try scanning it again." };
  const currency = q.get("cu");
  if (currency && currency.toUpperCase() !== "INR") return { error: "That QR asks for a currency other than rupees." };
  const amountPaise = paise(q.get("am"));
  if (amountPaise != null && amountPaise > MAX_PAISE) return { error: "That QR asks for more than a UPI payment can be." };
  const name = (q.get("pn") ?? "").replace(/\s+/g, " ").trim();
  const code = (q.get("mc") ?? "").trim();
  return {
    link: text,
    vpa: vpa.toLowerCase(),
    name: name && name.toLowerCase() !== vpa.toLowerCase() ? name.slice(0, 120) : null,
    amountPaise,
    merchantCode: /^\d{4}$/.test(code) ? code : null,
  };
}

/**
 * The link handed to the payment app. A QR that sets its own amount goes exactly as scanned.
 * Otherwise the amount typed in Finlyt is added at the end, after everything the QR said, so a
 * signed QR's own text stays as it was. `asScanned` leaves the amount out (for apps that refuse
 * one filled in by another app): you type it there yourself.
 */
export function payLink(qr: UpiQr, amountPaise: number, asScanned = false): string {
  if (asScanned || qr.amountPaise != null) return qr.link;
  const at = qr.link.indexOf("?");
  const head = at < 0 ? qr.link : qr.link.slice(0, at);
  const kept = (at < 0 ? "" : qr.link.slice(at + 1)).split("&").filter((part) => part && !/^am=/i.test(part));
  kept.push(`am=${(amountPaise / 100).toFixed(2)}`);
  if (!kept.some((part) => /^cu=/i.test(part))) kept.push("cu=INR");
  return `${head}?${kept.join("&")}`;
}

/** Digits and one dot, two decimals at most: what an amount box should hold. */
export function tidyAmount(typed: string): string {
  const [whole, ...rest] = typed.replace(/[^\d.]/g, "").split(".");
  return rest.length ? `${whole}.${rest.join("").slice(0, 2)}` : whole;
}

/** 12050 → "120.5", for putting an amount back in its box. */
export function rupeesText(paise: number | null): string {
  return paise == null ? "" : String(paise / 100);
}

const EMPTY = new Set(["", "null", "undefined", "na", "n/a", "none"]);

/**
 * How the payment went, from what the app handed back. Only an app that says SUCCESS counts as
 * paid; one that says nothing (many do, and so does pressing back) is "unknown", and Finlyt asks.
 */
export function readReply(
  reply: { response: string | null; extras: Record<string, string> } | null,
): { outcome: Outcome; ref: string | null } {
  const said = new Map<string, string>();
  for (const [key, value] of Object.entries(reply?.extras ?? {})) said.set(key.toLowerCase(), String(value));
  for (const [key, value] of fields(reply?.response ?? "")) said.set(key, value);
  const status = (said.get("status") ?? "").toLowerCase();
  let outcome: Outcome = "unknown";
  if (status.includes("success")) outcome = "success";
  else if (/fail|declin|reject|cancel|abort|error/.test(status)) outcome = "failed";
  else if (/submit|pending|process|initiat/.test(status)) outcome = "pending";
  const ref = [said.get("approvalrefno"), said.get("txnid")].find((v) => v && !EMPTY.has(v.toLowerCase())) ?? null;
  return { outcome, ref: ref ? ref.slice(0, 64) : null };
}

/** The payee's name as shown in Finlyt: the QR's name, or the UPI ID when it has none. */
export function payeeLabel(qr: Pick<UpiQr, "name" | "vpa">): string {
  return qr.name ?? qr.vpa;
}

/** Kept with the entry ("What you said"), so the payee and the UPI reference can be searched. */
export function payNote(
  paid: { payee: string; vpa: string; app: string; ref: string | null },
  note: string,
): string {
  const who = paid.payee === paid.vpa ? paid.vpa : `${paid.payee} (${paid.vpa})`;
  const line = `Paid with Scan & pay: ${who}, ${paid.app}${paid.ref ? `, UPI ref ${paid.ref}` : ""}`;
  return note.trim() ? `${note.trim()}\n${line}` : line;
}
