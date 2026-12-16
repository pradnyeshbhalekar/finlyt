# Finlyt: personal expense tracker

> Resuming? Read [`handoff.md`](handoff.md) first. It has the current state, next steps and gotchas.

Finlyt is an Android app. It reminds me to log spending three times a day. I tell it what I spent, by voice or text. Gemini turns that into categorised expenses, and the app stores them in Postgres.

## Decisions

| Area | Choice |
|---|---|
| Mobile | Expo SDK 58 with TypeScript, Expo Router, NativeWind 4 (Tailwind 3) and TanStack Query. It runs as a development build, because Expo Go can't load custom native code |
| Brand | From the **"Finlyt logo" design canvas** (claude.ai artifact `9jkeZFe3PyLqAkFGZvnvrW`, board "final logo"): a rolling coin with eyes, the app's agent. Brand `#3355FF` (Tailwind `primary`, shades 50–950), Ink `#0B1033` (`ink`/`secondary`: text and secondary buttons), Tint `#AEBBFF` (`tint`). Dark mode keeps black backgrounds; secondary elements flip to white. Raw values in `mobile/src/lib/theme.ts`; the coin (moods: default, happy, thinking, sleepy) and wordmark are SVG components in `mobile/src/components/brand.tsx`; icon PNGs come from `mobile/scripts/render-brand.js` |
| Backend | Flask 3, SQLAlchemy 2, Alembic, Pydantic 2, `google-auth` and `google-genai`, managed with uv on Python 3.12 |
| Hosting | Vercel Python runtime, region `sin1` (Singapore) |
| Database | Neon Postgres in AWS Singapore. The API uses the pooled URL and migrations use the direct URL. A `dev` branch is used for local work |
| Sign-in | Google sign-in on the phone with the native account picker. The backend verifies the Google ID token, then issues its own 90-day session token, kept in expo-secure-store. Only emails in `ALLOWED_EMAILS` can sign in |
| Data | Every table is scoped per user, so the app can be shared later without a schema rewrite |
| AI | Gemini Flash through `google-genai`, structured JSON output. Models are tried in order until one answers: `gemini-2.5-flash` → `gemini-3.5-flash` → `gemini-3.8-flash` → the Flash-Lite models (since 2026-11-16 the stable 2.5 leads; the 3.x previews were taking 26–40 s or refusing). Earlier models get 15 s (30 s for audio and photos), and one that fails cools down for 10 minutes. `GEMINI_MODEL` overrides the list (comma-separated). **Groq** (`GROQ_API_KEY`, free tier) takes over after 20 s (45 s for photos and imports): `openai/gpt-oss-120b` for text, Ask and the check-in, `qwen/qwen3.8-27b` (`GROQ_VISION_MODEL`) for receipt photos. Not voice notes: Groq's Whisper refuses the app's AAC. Simple notes and bank SMS skip AI entirely (rules) |
| Accounts | A new user starts with Bank (the usual one) and Cash, and renames, adds or deletes them in Settings → Your accounts. The first user has Kotak, DNS Bank and Cash |
| Month | From its 1st, or from the day my salary came in when I log that (it lands a day or two before the month ends). Never guessed: Finlyt asks around the turn of the month. `services/periods.py` |
| Splits | Store the total paid, my share and who owes me. Paybacks are logged by saying so ("Rahul gave 200 back") |
| Input | Voice and text. Audio goes straight to Gemini, with no separate speech-to-text step |
| Reminders | Local notifications at 12:00, 18:00 and 23:00 IST, editable in Settings |
| Phone | Google Pixel 10a on the latest Android |

## How a day works

```
12:00 / 18:00 / 23:00   reminder (local notification)
        │ tap
        ▼
Log screen reads new Kotak/DNS SMS since last sync → backend parses them
   ₹450 → zomato@hdfcbank     Kotak   1:12 PM
   ₹120 → paytmqr…@paytm      Kotak   6:40 PM
        │
Voice: "zomato was lunch with Rahul, he owes me 200. the 120 was auto,
        plus 30 cash on top. chai 40 cash"
        ▼
Gemini → editable proposal → Save → Neon
   Lunch ₹450  Food       Kotak ₹450         share ₹250, Rahul owes ₹200
   Auto  ₹150  Transport  Kotak ₹120 + Cash ₹30
   Chai   ₹40  Food       Cash ₹40
```

When Rahul's ₹200 UPI credit arrives, the app asks "Rahul paying back for Lunch?" One tap settles it.

## Sign-in flow

1. The app calls `GoogleSignin.signIn()` with the **Web** OAuth client ID and gets back a Google ID token.
2. The app sends it to `POST /api/auth/google {id_token}`. The backend checks the token's signature, that its audience is `GOOGLE_WEB_CLIENT_ID`, and that the email is verified. It then checks the email against `ALLOWED_EMAILS`.
3. On first sign-in, the backend creates the user along with default categories and two accounts, Bank and Cash.
4. The backend returns a random session token and stores only its SHA-256 hash. The token lasts 90 days, and the expiry extends while the app is in use.
5. Every API call sends `Authorization: Bearer <session token>`. Signing out deletes the session.

On Android, the free sign-in library uses Google's legacy Sign-In SDK. If Google retires it, we replace the library with a small local module built on Credential Manager (`androidx.credentials` + `googleid`), and nothing else changes.

## Data model

| Table | Holds |
|---|---|
| `users` | Google `sub`, email, name, picture, last login |
| `sessions` | Hashed session tokens, with expiry and a device label |
| `accounts` | Per user: Kotak, DNS Bank, Cash. Each has a name, kind (`bank`/`cash`), `bank_code` (which picks the SMS parser) and last 4 digits |
| `categories` | Per user: Food, Transport, Groceries, Fitness and so on, with emoji, colour and order (editable) |
| `sms_messages` | Raw bank SMS, deduplicated by hash and kept so parsers can be re-run |
| `bank_txns` | A parsed debit or credit: amount, channel, UPI ID or name, ref, time and account. Status is `pending`, `logged`, `transfer`, `payback`, `income`, `refund` or `ignored` |
| `expenses` | What the money was for: description, category, total paid, **my share**, my original words, and source (`log` / `manual` / `import`) |
| `expense_payments` | How it was paid: account and amount, optionally linked to a bank txn. Half cash means two rows |
| `people` | Names plus aliases (the UPI IDs and bank display names they pay from), learned from confirmed paybacks |
| `dues` | Who owes me how much, for which expense |
| `settlements` | Paybacks against dues, made by credit txn, cash, an import, or a treat (`method = treat`: they bought me something instead of paying back; no money in, spending unchanged, left out of the report's paybacks). One credit can settle several dues |
| `import_batches` | Each Claude-chat import, so it can be undone |
| `ask_threads` · `ask_messages` | Ask Finlyt chats and their turns (with the model, data tools used, and answers to tap when Finlyt asked back). Deleted after `ASK_KEEP_DAYS` (10) without use |
| `money_profiles` · `commitments` · `money_notes` | What Finlyt remembers: monthly income; money promised every month (with income rules like ₹6,000 once salary is ₹55,000, and payoff progress); notes |
| `plans` | From each check-in: the usual-day limit, and optionally a bigger-day limit for N days a week. `users.check_in_weekday` is the check-in day; weeks start on it |
| `habit_rules` | What I decided about a small habit, by its key ("ice cream"): `limit` (times a week, 0 = stop, or a weekly budget for food delivery), `keep` (fine), `need` (not a habit), `later`. Keeps what a week cost when a limit was set, so its savings can be counted. `money_profiles.saving_target_paise` is my own saving target (null: 20% of income after commitments) |
| `trips` · `trip_items` | A trip's budget: its dates and people, and its parts (travel, stay, each meal on each day) with a limit that is my share, what's paid ahead, and whether a limit is still Finlyt's estimate. `expenses.trip_id` / `trip_item_id` say which trip and part an entry belongs to; `trip_prepaid` marks the entry that is a part's advance |

Invariants:

- Money is stored as integer paise (`*_paise BIGINT`). Times are `timestamptz`, and day boundaries use `Asia/Kolkata`.
- `expense.total = sum(payments)`.
- `expense.total = my_share + sum(dues)`.
  - Treating friends: no dues, and my share equals the total.
  - Lending ₹2,000: my share is 0 and there's a ₹2,000 due.
- The payment legs linked to a bank txn never add up to more than its amount.
- Every id in a request (account, category, txn, person) must belong to the signed-in user.
- Spend stats use my share. Per-account views use payments, which show what actually left Kotak, DNS or the wallet.

## API

All routes are under `/api` and use JSON. Every route needs `Authorization: Bearer <session>`, except `/api/health` and `/api/auth/google`. Amounts are integer paise.

| Method & path | Phase | Purpose |
|---|---|---|
| `GET /api/health` | 1 | Liveness check. Add `?db=1` to also ping the database |
| `POST /api/auth/google` | 1 | Exchange a Google ID token for a session |
| `GET /api/auth/me` · `POST /api/auth/logout` | 1 | Get the current user · end the session |
| `GET /api/meta` | 1 | Accounts, categories, people and the latest imported date |
| `GET/POST /api/accounts` · `PATCH/DELETE /api/accounts/:id` | — | The ways you pay: list, add, rename, make one the usual account, delete (not one with entries, not the last) |
| `GET /api/expenses` | 1 | List expenses. Filters: `from` and `to` (IST dates), `category_id`, `account_id`, `limit`, `offset` |
| `POST /api/expenses` | 1 | Add an expense manually, with payments and dues |
| `GET/PATCH/DELETE /api/expenses/:id` | 1 | Read, edit or delete an expense. Payments or dues sent with an edit replace the old ones. Deleting un-links any bank txns |
| `GET /api/stats` | 1 | Totals for a date range: spend, by category, by day, money out per account, open dues |
| `POST /api/log/propose` | 3 | Audio and/or text plus pending txn ids in, Gemini proposal and transcript out. Nothing is saved. A pasted bank SMS is read by rules (`model: "sms"`), simple notes too (`"quick"`) |
| `POST /api/log/receipt` | — | A scanned receipt (multipart, one `image` per page, up to 4, 4 MB together) in, a proposal of one expense paid in full by me out. Nothing is saved; the app asks who owes what and commits it |
| `POST /api/log/upi` | — | A payment made with Scan & pay in (`amount_paise`, `payee_vpa`, `payee_name`, `merchant_code`, `account_id`, `paid_at`, optional `note`), a proposal out. Nothing is saved. Rules without a note (`model: "upi"`) or with a simple one (`"quick"`), Gemini otherwise; `ask_category` when nothing says what it was for |
| `POST /api/log/commit` | 3 | Save a reviewed proposal in one database transaction |
| `GET /api/import/prompt` | 4 | The Claude prompt, built from the current categories and accounts |
| `POST /api/import/preview` | 4 | Pasted reply in, parsed entries and warnings out, plus `plan` (the chat's budget or plan for this month or week, checked like a check-in plan) or `plan_note` (why it can't come in). Gemini repairs bad JSON |
| `POST /api/import/commit` · `DELETE /api/import/:id` | 4 | Save an import as a batch, and `plan` (a `POST /api/plan` body) if it came along; entries can be empty when only the plan is imported · undo a batch (the plan stays) |
| `GET /api/txns` · `POST /api/txns/:id/resolve` | 5 | List pending txns · mark one as transfer, ignore or income |
| `GET /api/dues` · `POST /api/dues/settle` | 6 | What each person owes me · settle by cash or with a credit txn |
| `POST /api/ask` | — | Ask Finlyt: `{text, thread_id?}` in, answer and `thread_id` out. The chat is saved; older apps can send `messages` instead (not saved) |
| `GET /api/reports/month?month=` | — | The month report: by category vs usual, each day, money in and left, accounts, biggest, regular payments, small habits (that month, each against the month before), owed, unlogged SMS |
| `GET /api/memory` · `PUT/DELETE /api/memory/income` · `POST/PATCH/DELETE /api/memory/commitments` · `DELETE /api/memory/notes/:id` | — | What Finlyt remembers, to see and correct |
| `PUT /api/plan/check-in` | 3b | The weekly check-in day (Monday 0 to Sunday 6). The time stays on the phone |
| `GET /api/ask/threads` · `GET/DELETE /api/ask/threads/:id` | — | Past chats (newest first, with `keep_days`) · one chat's messages · delete it. Chats untouched for 10 days are deleted on any Ask call |
| `GET /api/habits` · `GET /api/habits/question` · `PUT/DELETE /api/habits/:key` | — | Small habits over 28 days (how often, a month, a year, this week against the limit, what a limit saved) · the check-in's closing question with answers that carry their decision · decide (`status`, `times_per_week`, `paise_per_week`, optional memory `note`) or forget. `POST /api/log/commit` and `POST /api/expenses` also return `habits`: lines for what was just saved (`over_limit`, `big_order`, `spotted`) |
| `GET/PUT /api/saving` | — | The saving plan: target (mine or the 20% suggestion), whether the budget or usual spending leaves room, goals, habits, this month's left-to-spend · set my own target (`null` goes back to the suggestion) |
| `GET/POST /api/trips` · `GET/DELETE /api/trips/:id` · `POST /api/trips/chat` | — | Trip budgets: list, save a confirmed one, read one (parts against spend, open questions, entries), delete (entries stay) · one turn of the trip chat: reply, answers to tap, and the budget once nothing is left to ask, with what's still unknown in `issues` |
| `POST /api/trips/:id/items` · `PATCH/DELETE /api/trips/:id/items/:item` · `POST …/items/:item/log-paid` · `PUT /api/expenses/:id/trip` | — | Add, change or remove a part · save a part's advance as an entry (account and day given) · put an entry in a trip and a part, or take it out. `POST /api/log/commit` and `POST /api/expenses` also return `trip`: where each entry on a trip day went, or a question with parts to tap |

## Screens

Redesigned on 2026-11-05 to be minimal: Lucide icons, Inter, and no emojis anywhere (notifications included). A bottom bar (Home, Ask, Plan, History) was added on 2026-11-06.

- **Sign in**: wordmark, one line of copy, "Continue with Google".
- **Onboarding** (first run after sign-in), five steps: how it works → try it once (a practice box, nothing saved, with the "Check before saving" switch) → reminder times (asks for notifications) → import from an AI chat (optional) → the weekly check-in day. Then the tour.
- **Bottom bar** (since 2026-11-06): Home, Ask, Plan and History are tabs. Settings, Owed, entries, Review and the check-in chat open on top without it.
- **Home** (where reminders land): wordmark and your photo, which opens Settings (your profile); the current check-in ("6 PM check-in"); today's spend (my share) and count; this month's total and a "₹X owed to you" link; today's entries; "All history". At the bottom: a "Try: …" hint and a chat-style composer. Type the way you talk (or record a voice note), then send.
  - **Check before saving on**: Gemini's entries appear in a card ("Look right?") with Save, Edit (opens the full editor) or discard (puts the words back in the composer).
  - **Off**: entries save straight away, and a toast offers Undo, which deletes them and puts the words back. Entries Gemini flags as not adding up are always shown for a check.
  - If Gemini finds nothing (e.g. "chai" with no amount), its question shows above the composer, with "Add it by hand instead".
- **Parsing**: simple notes ("chai 40 cash", "petrol 500 kotak, auto 120") are parsed by rules on the backend, instantly and with no AI. Only complex ones (people, splits, paybacks, times, extra amounts, unfamiliar words) go to Gemini. Voice is turned into text on the phone first, so it follows the same path.
- **Check entries** (`log/review`): the full editor, with description, category chips with icons, payment legs, who owes what, and an on/off switch per entry.
- **History**: entries grouped by day with day totals. Long-press to delete.
- **Owed to you**: total plus a per-person breakdown, worked out from open dues.
- **Check-in** (weekly, on the day and time you pick in onboarding, Plan or Settings): Finlyt asks what's coming up, with answers to tap or your own words. The plan has a usual-day limit and optional bigger days, and you can change the numbers on the card, which shows whether it fits the budget.
- **Ask Finlyt**: a chat about your money. If a question is unclear, Finlyt asks back with answers to tap. "Where did my money go?" comes with a report card (full report screen behind it) and follow-ups to tap. It remembers income, commitments and notes you tell it (the **What Finlyt remembers** screen shows them) and uses them for "am I saving enough?". Past chats sit behind the header's history icon (grouped by day, searchable, long-press to delete, kept 10 days), next to New chat. Long-press a message to copy it.
- **Settings**: profile; Appearance (Auto / Light / Dark / Ink); Check before saving; Add an entry by hand; Check-in times and a test reminder; How Finlyt works (the tour); Sign out.
- **Tour** (`lib/tour.ts`, `components/tour.tsx`): an overview of everything on one screen, then a guided walk through the real app that lights up one part at a time (the box, the mic, +, today, tiles, entries, Ask, Plan, History, Settings) with a short note. After onboarding, once after an update that changes it (`TOUR_VERSION`), and from Settings → How Finlyt works. Right after onboarding it's a short version: five stops, no overview.
- **Logging, for someone new**: tappable examples above the box fill it; before the first entry Home shows the ways to log (type, say, scan a receipt, a form).
- **+ in the box** (`components/add-sheet.tsx`, 2026-11-16): Scan a receipt, Paste a bank SMS, Fill in a form.
- **Talking** (`components/voice-overlay.tsx`): the mic opens a full-screen listening view over everything, kept minimal (the user asked for no gradients): the theme's plain background, a blue circle with the mic that grows a little with your voice, a waveform that follows your voice, a pulsing "Listening" dot, and the words in 28 pt as they're heard. Done (or a pause) and the words shrink and fly into the box while the view fades, then they're sent; "Reading that…" and the answer card slide in. Cancel (or back) puts the box back as it was. Builds without speech-to-text record a voice note in the same view.
- **Scan a receipt** (`app/receipt.tsx`, modal): Google's document scanner (`modules/doc-scanner`), then "Does this look right?" with the shop, total, day, category and account, and one question: does anyone owe you, and how is it split (Equal, I pay 25%, I pay 75%, They pay all, Custom). "Edit details" opens the full check screen. The scan is kept in `lib/receipt-draft.ts` while it's read, so leaving doesn't lose it and a notification says when it's ready.
- **Month report ⓘ** (`components/info.tsx`, `lib/report-help.ts`): every number and section has an ⓘ that explains it in a sheet, with that month's own figures.
- **Edit entry** (`expense/edit`): from the pencil on an entry's sheet. What for, category, and for a plain entry the amount and account, and who owes part of it (until someone has paid back).
- **Saving plan** (`app/saving.tsx`, from the Plan tab card or Settings): how much to save a month, suggested as 20% of income after commitments (or your own), whether your spending leaves room for it, how it adds up, this month's left-to-spend, and where it could go (goals, small habits). Asks for your income first if Finlyt doesn't know it.
- **Small habits** (`app/habits.tsx`, `components/habit-sheet.tsx`; Plan tab group, Settings): little non-essential spends that repeat. A watch-list item (cigarettes, paan, drinks, ice cream, chocolate and sweets, cold drinks, chai and coffee, snacks) counts on 6+ days in 4 weeks; anything else small (≤ ₹300 typical) on 8+. Needs never count: groceries, rent, bills, medicine, getting around, meals. Each shows its year cost and this week against your limit; the sheet has what-if limits with what they save a year, It's fine / It's a need, and "Put ₹X in <goal>" from last week's saving. Food delivery is asked first: meals or both get a weekly budget (and big orders are pointed out), treats a limit.
- **Habit alerts** (Settings → Logging): after saving, one line in the "Saved" toast about a habit: only past my limit (default), also when one is spotted, or off. The weekly check-in ends, after "Use this plan", with one question about the costliest habit with no decision, with answers to tap (no AI); the AI also saves a decision if I bring one up.
- **Salary month** (`app/salary-month.tsx`; Settings → Your money): this month's days, "My salary came in" with a day picker, and the salary days logged so far (change the day, or start that month on the 1st). Home asks "Has your January salary come in?" on the last two days of a month and the first five of the next; typing "got my salary" opens the same day picker.
- **Money saved** (`app/savings.tsx`; Settings → Your money, and a row on Saving plan): the total I have saved. It starts from what I say I have; once a month is over Finlyt asks what went to savings from it (shown: income, spending, what was left) and counts only my answer; Add money / Take out by hand; every line editable. The Saving plan's target can be a percentage of take-home income. The Plan tab asks what budget my limits don't use is for (cushion, saving, something set aside, higher limits). Onboarding asks all of this in a "Your savings" step.
- **Trip budget** (`app/trip/chat.tsx`, `app/trip/[id].tsx`; Plan tab → Trips): a chat that asks about every part of the trip it wasn't told about, then a budget card with editable limits. The trip screen shows what's left, each part against what's paid and spent, questions still open, and the entries. After logging on a trip day, the Saved toast says how that part is going, or Home asks which part it was.
- **Your accounts** (`accounts`): rename Bank and Cash to your own, add more, pick the usual one.
- The check-in chat and an import in progress are kept when you leave their screens (`lib/plan-chat.ts`, `lib/import-draft.ts`).
- **Answer notifications** (`lib/reply-alert.ts`): when the AI answers and you're not on that screen (or not in the app), a notification says so and opens it. Logging, Ask, the check-in chat and Import. Waits over 6 s say you can carry on.
- **Themes**: Auto is Light in light mode and Dark (black) in dark mode; Ink is a choice. The coin is always lively: normal, then a smile, over and over.

**Themes** (from the logo canvas): Light (white, ink text), Dark (black) and Ink (navy `#0B1033`). Auto follows the phone's light/dark setting. They're built on semantic Tailwind colours backed by CSS variables (`bg-bg`, `bg-surface`, `text-fg`, `text-muted`, `text-accent`…) set on the root view with NativeWind `vars()` (`src/lib/theme.ts`). Preferences (theme, check before saving, onboarded) are stored on the device in SecureStore (`finlyt.prefs`).

## SMS pipeline (phase 5): removed 2026-11-10

> **Removed at the user's request.** The app no longer asks for `READ_SMS` or reads any messages: `modules/sms-reader`, `src/lib/sms.ts`, the Home permission card and the onboarding step are gone, and so are `POST /api/sms/sync`, the parsers (`sms_parsers.py`, `banks.py`), `sms_filters` in `/api/meta` and the SMS auto-matching of paybacks (`debts.auto_repay`/`auto_payback`, `people.match_person`). The `sms_messages`/`bank_txns` tables and existing rows were kept (no migration), so `GET /api/txns`, `POST /api/txns/:id/resolve` (now `routes/txns.py`, `services/txns.py`), the "To log" list and links to old bank txns still work for data already there. `display_name` moved to `finlyt_api/counterparty.py`. The section below is history.

**On the phone:** a local Expo module, `mobile/modules/sms-reader` (Kotlin), queries `content://sms/inbox` for messages newer than the sync cursor. It keeps a message only if both of these are true:

- The sender is alphanumeric, not a phone number.
- The sender matches a bank pattern, or the body contains a bank marker. Kotak's sender pattern is `KOTAKB` and its marker is `Kotak Bank`. DNS Bank's sender ID is still unknown, so it's matched by the marker `-DNS Bank`.

It drops OTPs and posts the rest to `/api/sms/sync`. My other SMS never leave the phone.

**On the backend:**

1. Dedupe by hash.
2. Run the bank's regex parser, falling back to Gemini for unknown formats.
3. Store the result in `bank_txns` as `pending`.
4. Auto-link it to a payment I already logged that has no SMS yet, if the account, amount and day all match.

If the same ref arrives twice, the second copy is marked `duplicate`.

- Parsers live on the backend, so when a bank changes its SMS wording we redeploy Flask instead of rebuilding the app.
- ATM withdrawals and Kotak ↔ DNS transfers count as transfers, not spending.

Known formats, from real samples. Account digits, refs and counterparties are replaced with made-up values; test fixtures use made-up names and UPI IDs:

| Bank | Kind | Shape |
|---|---|---|
| Kotak | UPI debit | `Sent Rs.70.00 from Kotak Bank AC X1234 to <vpa> on 18-04-26.UPI Ref 600000000101. Not you, https://kotak.com/KBANKT/Fraud` |
| Kotak | UPI debit to a name | `Sent Rs.13.00 from Kotak Bank A/c X1234 to <NAME> on 04-11-26. UPI Ref 600000000202. Not done by you? Tap https://kotak.bank.in/KBANKT/Fraud` |
| Kotak | UPI credit | `Received Rs.1000.00 in your Kotak Bank AC X1234 from <vpa> on 22-07-26.UPI Ref:600000000303.` |
| DNS | Debit | `Your a/c no. XX5678 debited for Rs.9500.00 on 03-11-2026 19:24:08 trf to <vpa> (RefNo 600000000404). If not u? Call 18002331700-DNS Bank` |
| DNS | UPI credit | `Your a/c no. XX5678 is credited for Rs.9000.00 on 03-11-2026 19:26:47 and debited from VPA <vpa> (UPI Ref no 600000000505 )-DNS Bank` |

Parsing notes:

- The DNS credit message also says "debited from VPA", so the parser decides direction from the sentence structure, not from keywords.
- Kotak gives only a date (`dd-mm-yy`), so the time comes from when the SMS was received. DNS gives the full date and time.
- Kotak's counterparty can be a UPI ID or a name, and banks truncate both (for example `@hdfcban`).
- Still needed later (optional): sample SMS for Kotak debit card, ATM and NEFT/IMPS.

## Bank SMS paste and receipts (2026-11-16)

**Bank SMS, pasted.** Reading SMS was removed on 2026-11-10; this is the opt-in, one-at-a-time version: copy the SMS in Messages and paste it into the box (or + → Paste a bank SMS, which reads the clipboard and sends it). `finlyt_api/bank_sms.py` reads it by rules, for any bank: the amount (not the balance or limit after it), the direction (whichever money verb comes first, with "credit card"/"debit card" treated as card names), the masked account or card digits, the bank, the other side (UPI ID, name or shop), the date and time and the reference. A message only counts as a bank's when it also has something only a bank writes (X1234, a ref number, "a/c", a bank's name), so "paid rs 200 to rahul by upi" still goes to Gemini. `services/sms_paste.py` turns it into a proposal:
- money out → one expense, from the account whose last digits or bank match (else the usual account, flagged when there are several banks), described by the payee ("Zomato", "UPI to Rahul Sharma", "Dmart Avenue"), category from the payee's name, at the SMS's date and time; to someone I owe exactly that much → paying them back;
- money in from someone who owes me (name or alias) → their payback; other money in, ATM withdrawals, OTPs, requests and failed payments → nothing, with a line saying why;
- the same SMS already logged (it's kept as `note_raw`) → flagged before saving.
Messages the rules can't read go to Gemini, whose prompt now covers pasted SMS. Nothing is stored until it's saved, so `bank_txns` isn't used.

**Receipts.** `modules/doc-scanner` (Kotlin) opens ML Kit's document scanner (`play-services-mlkit-document-scanner`, run by Play services: edge detection, crop, retake, up to 3 pages, gallery import; no camera permission) and saves each page as a ≤2000 px JPEG (about 0.2–0.5 MB) in the cache. `POST /api/log/receipt` sends the pages to Gemini with `RECEIPT_PROMPT` (one expense for the final amount payable, the shop as the description, the printed date, cash if the receipt says so, the items as the transcript) and forces it to one expense paid in full by me; the phone asks who owes what. If Gemini can't, Groq's vision model reads the photos (and `gpt-oss-120b` reshapes an off-schema reading).

**Sheets and the keyboard.** A `Sheet` is a React Native Modal, which Android draws as its own edge-to-edge window that doesn't shrink for the keyboard, and React Native's and Reanimated's keyboard tracking only watch the main window, so text boxes in sheets sat under the keyboard (goal form, Add money, rename account, feedback, plan limits). `modules/ime-inset` is an invisible native view that reads its own window's IME insets; `Sheet` lifts its content by that height, timed with the keyboard's animation.

## Share to Finlyt (2026-12-15, Finlyt 0.1.8)

Automatic UPI pickup was looked at and dropped: Play Protect in India blocks apps installed from a browser if they ask for SMS, notification access or accessibility, and the user said no to screenshot pickup, clipboard watching and a permanent notification. This is the opt-in version: in GPay, PhonePe, Paytm or Messages, tap Share and pick Finlyt.
- `expo-sharing` (its config plugin in app.json, `singleShareMimeTypes: image/*, text/plain`) adds a SEND intent filter and opens `finlyt://expo-sharing`; `app/+native-intent.tsx` sends that to `app/share.tsx` (behind sign-in) and leaves every other link alone.
- **A picture** (a payment screen, a bill): `receiptDraft.readShared` makes it a smaller JPEG first (`DocScanner.shrink`, the scanner module's own resizer, because screenshots can pass the 4 MB limit), then the receipt screen reads it as usual. `RECEIPT_PROMPT` now covers payment screens: the amount paid, the payee ("Zomato", "UPI to Rahul Sharma", never the UPI ID), the time and the account shown; money received, requests and failed payments log nothing.
- **Text** (a bank SMS): goes into Home's box and is sent like + → Paste a bank SMS (`logBankText`); other text waits in the box.
- Not done: a payment to someone you owe is logged as an expense, not as paying them back (the receipt route empties settlements); sharing several pictures at once isn't offered.
- **Fixed again 2026-12-16 ("the share to finlyt aint working", with the first fix on the phone):** a shared picture was deleted before it was read. expo-sharing copies a shared file into `cache/expo-sharing`, and `clearSharedPayloads()` deletes that folder; `share.tsx` cleared the share straight after reading the list, so `readShared` found no file and the receipt screen failed. Now the share is cleared only once `receiptDraft.readShared` has its own copy (or has read the file). Also `lib/incoming-share.ts` looks for a waiting share whenever Finlyt comes to the front (as expo-sharing's `useIncomingShare` does) and opens `/share` if the link didn't, mounted by the tabs layout. `[share]` lines go to the log (`adb logcat ReactNativeJS:V *:S`) for the next time it misbehaves.
- **Fixed 2026-12-16 ("the share option doesnt work… after share it doesnt do anything"):** a share that starts the app was dropped. The root layout mounted the stack as soon as the fonts loaded, while sign-in was still loading, so `/share` counted as locked and Expo Router opened the first available screen, then Home once sign-in arrived. The root layout now renders nothing until fonts, preferences and sign-in are known (the native splash covers it), and `unstable_settings.anchor = "(tabs)"` puts Home under any screen opened by a link. The same fixes cold starts from the widgets and the app-icon shortcut. `share.tsx` now goes back to that Home with `dismissTo("/")` instead of replacing itself with a second Home, and shared text reaches Home through `logDraft.share()` / `takeShared()` instead of a `shared=text` URL param.
- Quick guide (2026-12-16): a deck of cards (`app/guide.tsx`, guides in `components/guides/`, the drawn phone in `components/phone.tsx`), three steps and a "Good to know" card. It opens by itself once for everyone (`prefs.guidesSeen`), after the welcome and the tour for new people, and from Settings → More. Scan & pay's guide follows it. Made-up data only, because the repo is public.

## Scan & pay (2026-12-16, Finlyt 0.1.9)

The user asked again for payments to arrive "directly". Reading SMS, notifications or accessibility is what Play Protect blocks on a Chrome install, so this goes the other way round: the payment starts in Finlyt. Finlyt scans the QR, a payment app on the phone pays it, and the entry is ready when you come back. No permission is needed. Finlyt never handles the money or the UPI PIN.

**The flow** (`app/pay.tsx` before paying, `components/pay-sheet.tsx` after, state in `lib/pay-draft.ts`, text handling in `lib/pay.ts`):
1. Scan. Google's code scanner (`play-services-code-scanner`, run by Play services: no camera permission) reads the QR. `parseUpiQr` takes `upi://pay?…` links and Bharat QR (the EMV kind) that carries a UPI ID; anything else gets a line saying why.
2. Amount and app. The amount is typed in Finlyt, or fixed when the QR sets it. "Pay with" lists every app on the phone that opens `upi://pay` (GPay, PhonePe, Paytm, bank apps), last used first. With several apps and none used yet, nothing is preselected.
3. Pay. `payLink` adds `am=` and `cu=INR` after everything the QR said, so a signed QR's own text is untouched, and the app is opened for a result. A QR with its own amount goes exactly as scanned.
4. Back. `readReply` reads the app's answer. Only an explicit `Status=SUCCESS` counts as paid. No answer (many apps, and pressing back) asks "Did ₹X reach …?". A failure offers the same app again, another app, or the QR without the amount filled in (some apps refuse an amount passed by another app); that last one asks what was paid before logging.
5. Save. Since 2026-12-16 (the user: "can the log page after payment only be half page?") everything after the payment app hands back is a half-height sheet over Home, mounted by the tabs layout; the pay page closes itself. Putting the sheet away keeps the payment, and the typed note with it. `POST /api/log/upi` turns the payment into a proposal and the sheet shows it: the entry, the account it left, an optional note. The user's choices: the account is asked once per payment app and remembered on the phone; the note box comes after paying; an unclear category is asked about with categories to tap. Save commits through `/api/log/commit`. A note is read first and shown before saving when "Check before saving" is on or something's flagged.

**All in one sheet (2026-12-16, at the user's "the payment screen should be half… dont want the whole payment also the scanner page", and "can u add a option for note"):** `components/pay-sheet.tsx` now holds every step, about half the screen over Home: the camera, the amount with an optional "What for?" note (the same note the save step reads, so a note given before paying needs nothing after), the app tiles and Pay, "Waiting for GPay…", then the steps after paying. `app/pay.tsx` is only a link that opens the sheet. The camera is expo-camera's `CameraView` (QR only, a square viewfinder with corners; asks for the camera once, with "Open settings" after a no and "Use Google's scanner" always there). It's loaded only when its native module exists, so 0.1.9 phones keep Google's full-screen scanner and open the sheet on the amount; the half-page camera arrives with the 0.1.10 APK (`expo-camera` is in package.json and its plugin in app.json, adding the CAMERA permission, which Play Protect doesn't block).

**Default app and apps Finlyt can't see (2026-12-16, 0.1.10; the user: "an option to set a default one and… compatibility for paying with kotak811"):** "Always pay with GPay" under the app row makes that app the default (`payDraft.setDefaultApp`, kept with the rest in SecureStore): it's first, picked already, and marked "Default". The app list now matches `upi://pay` filters with or without the DEFAULT and BROWSABLE categories (and the manifest's `<queries>` has both forms), and the chosen app is opened by its activity name, since an implicit intent needs DEFAULT, which some bank apps leave out. A last tile, "Other app", opens Android's own "Pay with" chooser (`appId ""`), which sees every UPI app, also ones hidden from Finlyt; the flight then calls it "the payment app". Why Kotak811 didn't work isn't known: it may not have been listed, or it may have refused the payment. These are the likely fixes for the first.

**A payment in flight** is written to SecureStore before the payment app opens, because Android can stop Finlyt meanwhile. On the next launch Home opens the pay screen on the question. It's cleared when the payment is logged or left out. Until then Home's button reads "Finish your ₹X payment".

**Where it starts** (the user chose all four): a button in the row above Home's box; + → Scan & pay; a new widget (`ScanPay`) and a QR button on the Log an expense widget; long-press on the app icon (`plugins/with-app-shortcuts.js`). The widget and the shortcut open `finlyt:///?pay=scan`, which Home reads like `?compose=`. All of them scan first and open the pay screen only once a QR was read.

**Backend** (`services/upi_pay.py`). The amount, payee, account and time are the app's, so none are guessed:
- no note: rules, like a pasted SMS. The payee's name or the QR's merchant category code picks the category; a shop goes by its name, a person as "UPI to Rahul Sharma"; a payment to someone I owe exactly that much is a repayment. When nothing says what it was for, `ask_category` is set.
- a simple note ("chai", "chai 40, samosa 80"): `quick_parse`, no AI.
- any other note: Gemini, then the amount, account and time are put back to what was paid; a reading that doesn't add up to the payment is flagged. If the AI fails, the payment is still proposed by rules and the note is kept. The UPI ID is never sent to the model.

**Native** (`modules/upi-pay`): `scan`, `apps` (with each app's icon as a PNG in the cache), `pay` (start for result) and `prepare` (asks Play services to fetch the scanner early). Its manifest adds a `<queries>` entry for `upi`, which Android 11+ needs to see payment apps.

**Not known until it runs on a phone:** whether GPay, PhonePe and bank apps accept a payment handed over by Finlyt, and what each sends back. Reports say some refuse amounts passed in to personal UPI IDs. The fallbacks above (ask when there's no answer, open the QR as scanned) are there for that.

## Gemini logging (phase 3)

**Input:**

- Pending txns as short labels (`T1`, `T2`…), each with amount, time, direction, counterparty and account label
- The voice note (AAC) and/or text
- The category list and known people
- The current IST time

**Output:** JSON validated against a Pydantic schema, with these fields:

- `expenses[]`: description, category, time, total, my share, payments (a txn label, cash or an account) and dues
- `settlements[]`
- `transfers[]`
- `ignored[]`
- `questions[]`
- `transcript`

**Checks:** the backend confirms that each label exists and is still pending, that payments add up to the total, and that total = my share + dues. Anything that fails is flagged for review.

**As built (2026-11-05):**

- Gemini answers in rupees with names and labels (`finlyt_api/gemini.py`). `services/proposals.py` maps that to ids and paise. It keeps whatever doesn't add up but lists it in each card's `issues`: an unknown account goes to the primary account, an unknown category to Other, an over-assigned txn or a mismatched total or share is flagged. Total always equals the sum of the payment legs, and my share equals the total minus dues.
- `POST /api/log/propose` takes JSON `{text, txn_ids?}` or multipart (`audio` file as `audio/aac`, `text`, `txn_ids`). Audio is capped at 4 MB, under Vercel's 4.5 MB body limit. Without `txn_ids` it uses pending txns from the last 14 days.
- `POST /api/log/commit` takes `{expenses: ExpenseIn[], settlements, transfers: txn_ids, ignored: txn_ids}` and saves it all or nothing. Expenses get `source = log` and the transcript, or typed text, as `note_raw`.
- Paybacks (`services/dues.py`) settle that person's open dues oldest first. Paying back more than is owed is rejected. A credit txn used for a payback becomes `payback`. Phase 4 import and phase 6 reuse this.

**Privacy:** account numbers, balances and refs are never sent. On the free tier, Google may use prompts to improve its models. Enabling billing stops that, and should cost about $1 a month at this volume.

## Import from an AI chat (phase 4; built 2026-11-07, any AI chat, in onboarding and Settings)

1. On the Import screen, tap **Copy prompt** and paste it into the old Claude chat.
2. Paste Claude's reply back into the app.
3. The backend extracts the JSON code block and validates it. If Claude drifted from the format, Gemini repairs it.
4. The preview groups entries by day, with day totals. Then save.

How entries are handled:

- `expense` entries become expenses with payments and dues.
- `payback` entries settle that person's open dues, oldest first.
- `income` and `transfer` entries are shown in the preview but skipped.
- Each import is a batch that can be undone.
- The SMS start date defaults to the day after the newest imported entry, so nothing is counted twice.

Prompt (the app fills in the live category list):

```
I'm moving my expense tracking into an app. Go through this ENTIRE conversation, from the very first message, and pull out every expense and money movement I've told you about.

Reply with ONLY one JSON code block, nothing before or after it, in exactly this shape:

{
  "version": 1,
  "entries": [
    {
      "date": "2026-10-30",
      "time": "13:30",
      "type": "expense",
      "description": "Lunch at Zomato with Rahul",
      "category": "Food",
      "amount": 450,
      "my_share": 250,
      "payments": [{ "method": "kotak", "amount": 450 }],
      "owed_by": [{ "person": "Rahul", "amount": 200 }],
      "notes": ""
    }
  ]
}

Rules:
- One entry per item, oldest first. Don't merge items, skip small ones, or invent anything. If I gave you daily totals, list the individual items instead.
- date: YYYY-MM-DD. If I only said "today" or "yesterday", work out the real date from context. If unsure, give your best guess and write "date uncertain" in notes.
- time: "HH:MM" (24-hour) if known, otherwise null.
- amount: the full amount paid, as a plain number in rupees (no ₹, no commas).
- payments: how it was paid. method is one of "kotak", "dns", "cash", "upi" (bank unknown), "card", "unknown". The amounts must add up to amount. Half cash, half GPay from Kotak → [{"method": "kotak", "amount": 250}, {"method": "cash", "amount": 250}].
- my_share: my part if it was split, otherwise the same as amount. owed_by: who owes me what (empty list if nobody).
- type: "expense", "income", "payback" (someone returning money they owed me), or "transfer" (ATM withdrawal or moving money between my own accounts).
- category: one of Food, Groceries, Transport, Shopping, Bills, Rent, Fitness, Entertainment, Health, Personal care, Education, Travel, Gifts, Investments, Other.
- notes: anything else useful (e.g. who paid me back), otherwise "".
```

## Trip budget (phase 8; built 2026-11-21, live 2026-11-22)

A budget to stay inside for a trip, not an itinerary. Example: Alibaug with friends, 28–29 Nov.

**Flow.** A chat like the weekly check-in (answers to tap). I describe the trip; Finlyt lays out every slot between leaving and coming back and asks only about the ones I didn't mention: how I'm travelling and from where, the stay (my share, how much is paid, is that payment logged), meals at either end. It never assumes a slot is covered. Then a budget card, every number editable.

**Parts** (`trip_items`): travel, timepass snacks while travelling (per travel day), stay, breakfast, brunch, lunch, evening snacks, dinner, activity, other; each with a day (or the whole trip). A part is `to_spend`, with a limit, how much of it is already paid, and whether that payment is among my entries (unknown until I say), or `sorted` (included, at home, someone else's: nothing to pay).

**Limits.** The AI proposes, the code checks: breakfast lowest, brunch above breakfast, lunch higher, dinner highest, snacks small. From typical prices for the place and my own eating-out history; fitted to a total if I give one. A limit is **my share**; the group size is kept so a ₹1,600 lunch for four counts as ₹400.

**Travel.** Ask the mode and whether I know the fare; a known fare is used as it is. Otherwise an estimate, tagged "estimate" until I confirm: ferry, bus or train from the AI's rough fare (no live prices); car or bike in code from distance, mileage, petrol price and tolls, divided by the people sharing; a cab only as a range, with a nudge to check the app. Ask about the small legs (auto to the jetty, the ride to the stay). After the trip, what I actually paid is remembered for the next one.

**Logging.** An entry saved on a trip day goes against a part only when its words name one ("lunch 320"): the time it was logged doesn't count, since lunch is often logged at night. Then the Saved toast says "Lunch: ₹320 of ₹400. ₹1,730 left for the trip." If no part or several fit, Home asks which part it was (or "Not the trip"), and until answered it's an ordinary entry. The trip screen lists the trip's entries and the other entries on those days, to place by hand. Limits stay fixed when one is under-spent; the trip's total left is shown.

**Month plan.** The trip's total is set aside from the month's budget (like planned items) and trip entries don't count against the daily limit.

**Nothing is assumed.** A limit Finlyt came up with is an estimate until I change or confirm it. Whatever is unknown when the budget is shown (a meal nobody mentioned, how many are going, a part with no limit) is listed on the card, and on the trip screen under "Finlyt needs to know" with answers to tap. The same rule now applies across the app: see handoff.md, 2026-11-21.

**As built (2026-11-21).** Migration `c1d5a9e3f7b2`; `services/trips.py`, `routes/trips.py`, `GTripTurn` in `gemini.py`; app: `app/trip/chat.tsx`, `app/trip/[id].tsx`, `components/trip-ask.tsx`, a Trips group on the Plan tab. No native change. Later: a month report section, an Ask tool, changing a trip by chatting.

## Editing after saving (2026-12-03)

The user: "let the user edit everything later, from budget to everything". Everything saved can be changed or removed afterwards, by hand, without the check-in chat or logging it again.

- **Entries:** any day (a month calendar, nothing after now) and any time (`components/when-sheet.tsx`: am/pm required, since "7:30" could be either), every payment's account and amount, a second payment, the split, the note. A payment matched to a bank payment keeps its amount, and the entry keeps the bank's date and time.
- **Paybacks:** amount, date, delete (`PATCH`/`DELETE /api/paybacks`, by the group's `settlement_ids`). A change removes the payback and runs `settle()` again, so it's still spread over the oldest dues first. Deleting a payback reopens its dues and unlocks the entry's split.
- **Monthly things (2026-12-12):** recharges and subscriptions, the user's own list plus repeats Finlyt asks about; set aside from the budget first and never against a day (`monthly_things`). **History search** by amount, name, category, account, person or day. **Over the limits:** choices on the Plan tab (make it up, take from savings, leave it). **Midweek warning** notification on the week's 4th day at 8 pm.
- **Your week ahead (2026-12-12):** a weekly AI forecast on the Plan tab: everyday spending for the check-in week (the next one from its 3rd day) and extras mentioned in notes and chats, kept in `forecasts` (one AI call a week unless asked again). Over the week's limits: by how much, with suggestions that change nothing until tapped. A "ready" notification on the check-in day.
- **Treats instead of money (2026-12-12):** either way round. Owed screen → tap a person → paid back (fills the Home box, as before) or treated instead (what it was worth; a smaller treat asks "clear all" or "keep the rest owed"). The log box understands it too (`GSettlement.treat`, `GRepay.treat`; it asks when a smaller treat's rest is unclear). They treat me: a `treat` settlement. I treat them: the debts are settled with `debts.settled_by = 'treat'` and no repayment expense (a partly cleared debt is split; the treat, if I paid, is logged as its own expense). Spending doesn't change either way, as the user chose.
- **Money I owe:** who, how much, what for, date, category, delete. Once paid back, the person and amount stay until the repayment entry is deleted. Deleting a repayment entry reopens the debt.
- **Bank payments set aside** (transfer, income, ignored): switch between them, or put one back to log (only within the 14 days To log looks back).
- **People** (Settings → People): rename, merge (asked, never automatic; the old name becomes an alias), forget an alias, delete someone nothing links to.
- **Bigger days are chosen, not guessed** (2026-12-10): which days get the bigger limit is the user's call. Chosen ahead in Plan → "This week and the next ones" (any day up to 8 weeks out, the plan's bigger limit or the day's own), or answered when Finlyt asks once after a day goes past its limit: yes raises that day's limit, no leaves it over. More bigger days than the plan's count are allowed; the fit says what they cost and nothing else is moved.
- **Plan tab:** the month's budget, daily limit, bigger days, and planned items (add, change, delete), directly. Whether it still fits is shown live; the only suggestion is a limit to tap, and nothing else changes on its own. Limits change from today; past days and past months stay as they were.
- **What Finlyt remembers:** income and its note, each EMI (name, monthly, total, paid before Finlyt, category, note, or add one), notes (edit or add). Habits: name and linked goal, once decided.
- **Categories** (Settings → Categories): add, rename, hide, show again, reorder. Never deleted: a hidden one stays on its entries (`/meta` lists it with `hidden: true`) and is left out of pickers. Renaming a default only means quick parse hands those words to Gemini.
- **Trips:** name, place, dates (the parts on days can move along, if the user says so), people, notes; a part's kind, day and name. **Goals:** money in or out (amount, note, when, delete), archive and bring back. **Accounts:** bank or cash (not a bank account that has bank messages).

## Environment files

Real values never get committed. Only the `.env.example` files are in git.

**`backend/.env`** is for local development and points at the Neon `dev` branch. Set the same keys in the Vercel project, pointing at Neon `main`.

| Key | Where it comes from |
|---|---|
| `DATABASE_URL` | Neon → project → **Connect**, the pooled connection string (its host contains `-pooler`) |
| `DATABASE_URL_UNPOOLED` | The same dialog with connection pooling turned off. Alembic uses this one for migrations |
| `GOOGLE_WEB_CLIENT_ID` | Google Cloud → Google Auth Platform → Clients → the **Web application** client ID |
| `ALLOWED_EMAILS` | Comma-separated Google emails allowed to sign in (`*` lets anyone in) |
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey (needed from phase 3) |
| `GEMINI_MODEL` | Optional comma-separated list of Gemini models to try in order. Default `gemini-3.5-flash,gemini-3.8-flash,gemini-2.5-flash` |

**`mobile/.env`**: `EXPO_PUBLIC_*` values are compiled into the app bundle, so they must not be secrets.

| Key | Value |
|---|---|
| `EXPO_PUBLIC_API_URL` | In development, `http://<Mac LAN IP>:5050`, or `http://localhost:5050` together with `adb reverse tcp:5050 tcp:5050`. After deploying, the Vercel URL |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | The same Web client ID as `GOOGLE_WEB_CLIENT_ID` |

## One-time setup

### Neon

1. Create a project named `finlyt` in the region **AWS Asia Pacific (Singapore)**. Postgres 17 is fine.
2. Create a `dev` branch from `main`. Put the `dev` pooled and direct URLs in `backend/.env`. The `main` URLs go into Vercel.
3. Run `cd backend && uv run alembic upgrade head` once against each branch.

### Google Cloud (sign-in)

1. Go to https://console.cloud.google.com and create a project named `Finlyt`.
2. Open **Google Auth Platform → Get started**. Set the app name to `Finlyt` and Audience to **External**. Add your Gmail under **Audience → Test users**. Testing mode is fine for personal use, because the app only asks for the basic `openid email profile` scopes.
3. Go to **Clients → Create client → Web application** and name it `Finlyt API`. Copy its client ID into both `GOOGLE_WEB_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`. You don't need the client secret.
4. Go to **Clients → Create client → Android**. Enter the package `com.finlyt.app` and the SHA-1 of the signing key. For dev builds, that's the debug keystore that `expo prebuild` generates (React Native's standard debug key):

   ```
   5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25
   ```

   To re-check it: `keytool -list -v -keystore mobile/android/app/debug.keystore -alias androiddebugkey -storepass android -keypass android | grep SHA1`

   There's nothing to copy from this client, because Google matches the app by package name and signature. A release build needs a second Android client with the release key's SHA-1. If the package or SHA-1 doesn't match, sign-in fails with `DEVELOPER_ERROR`.

### Vercel

Done on 2026-11-05: project `finlyt-api` (Hobby, team "pradnyeshbhalekar's projects"), region `sin1`, production URL **https://finlyt-api.vercel.app**.

1. `cd backend && npx vercel@65.11.0 login` (device-code flow), then `npx vercel@65.11.0 link --yes --project finlyt-api`. The link creates `backend/.vercel/` and `backend/.env.local` (OIDC token), both gitignored.
2. Production env: `DATABASE_URL` (pooled, secret), `GOOGLE_WEB_CLIENT_ID`, `ALLOWED_EMAILS`, `GEMINI_API_KEY` (secret). Add or replace one with `printf %s "$VALUE" | npx vercel@65.11.0 env add NAME production --force --sensitive`.
3. Deploy with `npx vercel@65.11.0 deploy --prod --yes` from `backend/`. It isn't connected to GitHub, so pushes don't deploy.
4. Logs: `npx vercel@65.11.0 logs requests --json`, or the dashboard.
5. Migrations run from the Mac (`uv run alembic upgrade head`, using `DATABASE_URL_UNPOOLED`). There's only one Neon database, so local dev and production share data.

### Expo (over-the-air updates)

Done on 2026-11-16: EAS project `@pradnyeshhhs-team/pradnyesh` (id `ed2c1d0d-ce65-4733-a49a-5a12c34893d5`), so the app's `slug` is `pradnyesh`. Builds are still made locally; `expo-updates` in the APK fetches JavaScript updates from channel `production` for builds with the same app version (`runtimeVersion` policy `appVersion`). Publish with `cd mobile && npm run ota -- "what changed"` (`scripts/ota.sh`). A native change (module, permission, plugin) needs a version bump and an APK.

### Phone

1. Turn on Developer options and USB debugging, then connect the phone to the Mac.
2. Install the app over USB with adb, not from a downloaded APK. (Play Protect used to block it while the app asked for SMS access; that permission is gone now.)
3. Set Finlyt's battery usage to Unrestricted.

## Gotchas

- Android builds need JDK 17, but this Mac defaults to 23. Run `export JAVA_HOME=$(/usr/libexec/java_home -v 17)` first.
- Use Node 22 via nvm (`nvm use` reads `.nvmrc`). The shell's default `node` is 20.18, which is too old for Expo SDK 58.
- The local backend runs on port 5050, because macOS AirPlay uses 5000.
- The app re-schedules reminders every time it opens. Android batches inexact alarms, so a reminder can arrive a few minutes late.

## Repo layout

```
finlyt/
├── plan.md
├── backend/              Flask API (deployed to Vercel)
│   ├── app.py            Vercel entrypoint: app = create_app()
│   ├── finlyt_api/       app factory, config, db, models, auth, schemas, routes/, services/
│   ├── migrations/       Alembic
│   └── tests/
└── mobile/               Expo app (Android), package com.finlyt.app
    ├── src/app/          Expo Router screens
    ├── src/lib/          API client, auth, notifications, money
    └── modules/splash-theme/ local Expo module (launch screen theme)
```

## Local development

- **Backend:** `cd backend && uv sync && uv run flask --app app run --host 0.0.0.0 --port 5050`
- **Migrations:** `uv run alembic upgrade head`. This uses `DATABASE_URL_UNPOOLED` if it's set, otherwise `DATABASE_URL`.
- **Tests:** `uv run pytest`. The DB tests need `TEST_DATABASE_URL` and are skipped without it.
- **App on the phone:** `cd mobile && npx expo run:android --device`

## Build order & status

- [x] **0. Setup**: git repo ✅ (github.com/pradnyeshbhalekar/finlyt), Android SDK ✅, env files ✅, scaffolds ✅, Neon ✅ (migrated), Google Web + Android clients ✅, Gemini key ✅, Vercel ✅
- [x] **1. Backend core**: models and migration ✅, Google sign-in and sessions ✅, per-user defaults ✅, meta, expenses and stats endpoints ✅, tests ✅, deployed to Vercel ✅ (https://finlyt-api.vercel.app)
- [x] **2. App shell**: sign-in screen ✅, navigation ✅, NativeWind ✅, 12/6/11 reminders ✅, manual add ✅, history ✅, home totals ✅, brand icon/splash/notification icon/logo ✅ (typecheck, lint and Android bundle pass). Installed on the Pixel and sign-in works ✅
- [x] **3. Gemini logging**: propose and commit endpoints ✅, paybacks ✅, 33 backend tests ✅, live Gemini check with text and an AAC voice note ✅, Log screen with recorder ✅, Review screen ✅, voice note → review → save works on the Pixel ✅
- [x] **3b. Weekly check-in planning**: monthly budget, planned items, daily limit and buffer; chat with Finlyt; Home strip; weekly reminder (deployed). 2026-11-07: usual + bigger days, check-in day of your choice, answers to tap, editable plan card (built, not deployed yet)
- [x] **4. Import from an AI chat** (Claude, ChatGPT, Gemini): prompt, preview with duplicates and SMS links, batch save, undo; onboarding step (optional, with a skip) and Settings (deployed 2026-11-07)
- [—] **5. SMS auto-fetch**: **removed 2026-11-10** at the user's request (see "SMS pipeline"). Existing bank txns and the "To log" list remain
- [ ] **6. Owed to me**: payback matching, charts, release APK
- [x] **7. Saving plan and small habits** (2026-11-17): migration on Neon, backend on Vercel, app over the air (OTA `01a1eabb`)
- [x] **8. Trip budget**, and "ask, don't assume" across the app (2026-11-21): migration on Neon, backend on Vercel, app over the air (OTA `01a201b1`, 2026-11-22)
- [x] **9. Bigger days I choose, and the weeks view** (2026-12-10): a day past its limit is asked about once (yes raises that day's limit, no keeps it over), never decided by Finlyt; "Your weeks" shows this week and the next seven, with days to mark as bigger (the plan's limit or their own). migration `f2a9c4d7e1b3` on Neon, backend on Vercel, app over the air (OTA `01a260c5`)

## Waiting on

Nothing right now.

Done 2026-11-05: Android OAuth client; dev build installed on the Pixel over wireless debugging; Google sign-in works on the phone.

Done 2026-11-05: Neon URL, Web client ID and Gemini key (in the root `.env`, copied into `backend/.env` and `mobile/.env`). `ALLOWED_EMAILS=*`, at the user's choice, because Google's Testing mode already limits sign-in to the test users.
