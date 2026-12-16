// Checks Scan & pay's text handling (src/lib/pay.ts) without a phone. Run from mobile/:
//   node --experimental-strip-types scripts/check-pay.mjs
import assert from "node:assert/strict";

import { parseUpiQr, payLink, payNote, readReply } from "../src/lib/pay.ts";

// A shop's standing QR: no amount, a merchant code, a signature.
const SHOP = "upi://pay?pa=chaipoint.1234@ybl&pn=CHAI%20POINT&mc=5814&mode=01&orgid=000000&sign=MEUCIQ+abc/def==";
const shop = parseUpiQr(`  ${SHOP}\n`);
assert.deepEqual(shop, { link: SHOP, vpa: "chaipoint.1234@ybl", name: "CHAI POINT", amountPaise: null, merchantCode: "5814" });
// The amount goes at the end, after the signature, and the QR's own text is untouched before it.
assert.equal(payLink(shop, 12000), `${SHOP}&am=120.00&cu=INR`);
assert.equal(payLink(shop, 12050), `${SHOP}&am=120.50&cu=INR`);
assert.equal(payLink(shop, 12000, true), SHOP);

// A bill's QR sets the amount: opened exactly as scanned.
const BILL = "UPI://PAY?pa=store@icici&pn=D+Mart&am=1249.50&cu=INR&tr=INV99&tn=Bill%2099";
const bill = parseUpiQr(BILL);
assert.equal(bill.amountPaise, 124950);
assert.equal(bill.name, "D Mart");
assert.equal(payLink(bill, 5000), BILL);

// A person's QR: no name worth showing, an empty amount that is replaced, cu kept once.
const person = parseUpiQr("upi://pay?pa=9876543210@ybl&pn=9876543210@ybl&am=&cu=INR&mc=0000");
assert.deepEqual([person.name, person.amountPaise, person.merchantCode], [null, null, "0000"]);
assert.equal(payLink(person, 50000), "upi://pay?pa=9876543210@ybl&pn=9876543210@ybl&cu=INR&mc=0000&am=500.00");
assert.equal(parseUpiQr("upi://pay?pa=a.b-c_d@okhdfcbank&am=0.00").amountPaise, null);

// Not payable.
for (const [text, word] of [
  ["", "empty"],
  ["https://example.com/menu", "website"],
  ["upi://mandate?pa=x@ybl", "autopay"],
  ["upi://pay?pn=Nobody", "who to pay"],
  ["upi://pay?pa=not-a-upi-id", "who to pay"],
  ["upi://pay?pa=shop@ybl&cu=USD&am=5", "rupees"],
  ["WIFI:S:cafe;T:WPA;P:secret;;", "isn't a UPI"],
  ["00020101021102164403840000000000520458125802IN5909Some Cafe6304ABCD", "card machines"],
]) {
  const result = parseUpiQr(text);
  assert.ok("error" in result && result.error.includes(word), `${text} → ${JSON.stringify(result)}`);
}

// A Bharat QR with a UPI ID inside (tag 26, under NPCI's id).
const t = (tag, value) => `${tag}${String(value.length).padStart(2, "0")}${value}`;
const emv =
  t("00", "01") + t("01", "11") + t("26", t("00", "A000000524") + t("01", "greenleaf@icici")) +
  t("52", "5812") + t("53", "356") + t("54", "120.00") + t("58", "IN") + t("59", "Green Leaf Cafe") + t("63", "ABCD");
const green = parseUpiQr(emv);
assert.deepEqual(green, {
  link: "upi://pay?pa=greenleaf@icici&pn=Green%20Leaf%20Cafe&mc=5812&am=120.00&cu=INR",
  vpa: "greenleaf@icici",
  name: "Green Leaf Cafe",
  amountPaise: 12000,
  merchantCode: "5812",
});

// What payment apps hand back.
const said = (response, extras = {}) => readReply({ resultCode: -1, response, extras });
assert.deepEqual(said("txnId=AXI123&responseCode=00&Status=SUCCESS&txnRef=T1&ApprovalRefNo=634512345678"), { outcome: "success", ref: "634512345678" });
assert.deepEqual(said("txnId=PTM9&responseCode=00&Status=Success&txnRef=null&ApprovalRefNo=null"), { outcome: "success", ref: "PTM9" });
assert.deepEqual(said("txnId=&responseCode=ZD&Status=FAILURE&txnRef="), { outcome: "failed", ref: null });
assert.equal(said("Status=SUBMITTED&txnId=X1").outcome, "pending");
assert.equal(said(null, { Status: "SUCCESS", txnId: "E1" }).outcome, "success"); // loose extras
assert.deepEqual(said(null), { outcome: "unknown", ref: null }); // pressed back, or an app that says nothing
assert.equal(said("responseCode=00").outcome, "unknown"); // no Status: ask, don't assume
assert.deepEqual(readReply(null), { outcome: "unknown", ref: null });

assert.equal(
  payNote({ payee: "CHAI POINT", vpa: "chaipoint.1234@ybl", app: "GPay", ref: "634512345678" }, " chai "),
  "chai\nPaid with Scan & pay: CHAI POINT (chaipoint.1234@ybl), GPay, UPI ref 634512345678",
);
assert.equal(payNote({ payee: "x@ybl", vpa: "x@ybl", app: "PhonePe", ref: null }, ""), "Paid with Scan & pay: x@ybl, PhonePe");

console.log("pay.ts: all checks passed");
