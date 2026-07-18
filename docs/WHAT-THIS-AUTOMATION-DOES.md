# FitReply — What This Automation Does

A plain-English guide to the WhatsApp assistant in this project: what it can do **today**,
what the demo page promises for the **near future**, how it works under the hood, and what
it costs to run. Use this to explain the product to trainers (or anyone) without overselling.

---

## The one-line pitch

> A trainer's WhatsApp number answers client questions instantly, 24/7, using only the
> trainer's own information — and alerts the trainer the moment a real human is needed.

---

## What it can do TODAY (built and working)

These features exist in this codebase right now and work end-to-end.

### 1. Answers customer questions on WhatsApp, instantly, 24/7

When someone messages the business's WhatsApp number, the assistant replies within seconds —
at 2 AM, during sessions, on holidays. No app for the customer to install; it's just WhatsApp.

### 2. Answers ONLY from the trainer's own information

The trainer gives us their real info — rates, packages, timings, gym address, policies,
diet plan FAQs — as pasted text or a PDF. That becomes the assistant's **only** source of
truth. It will quote the trainer's actual price of ₹4,500/month; it will never invent a
discount, a medical opinion, or a policy that doesn't exist.

Technically this is called RAG (retrieval-augmented generation): every question is matched
against the trainer's stored knowledge, and the AI is instructed to answer strictly from
what it finds.

### 3. Honestly says "I don't know" instead of guessing

If a question doesn't match anything in the trainer's info (e.g. "can you train my mother
after knee surgery?"), the assistant does **not** bluff. It tells the customer the trainer
will follow up personally. This protects the trainer's reputation — a wrong answer about
pricing or injuries costs clients.

### 4. Supports many trainers on one system (multi-tenant)

Each trainer is a separate "business" in the database with their own WhatsApp number and
their own isolated knowledge. Trainer A's clients can never see Trainer B's prices.
Onboarding trainer #2 requires zero new code — just a database row and their FAQ.

### 5. Never double-replies, even when WhatsApp misbehaves

Meta sometimes delivers the same message twice. The system uses the WhatsApp message ID as
an idempotency key, so each customer message is answered exactly once.

### 6. Easy knowledge updates

When a trainer changes their rates or adds a new package, we re-run the ingest task with
the new text or PDF and the old information is replaced. Takes about a minute.

---

## Fitness trainer features (built July 2026)

Everything the demo page shows is now implemented, plus a full client-management layer:

| Demo scenario | Status |
|---|---|
| **2 AM lead** — instant answer with real prices, lead captured, trainer alerted | ✅ Built |
| **No-show saver** — evening session reminders with YES/MOVE handling | ✅ Built |
| **Check-in** — "rate your workout 1–5", logged with streak tracking | ✅ Built |
| **Knows its limits** — honest fallback + instant alert to the trainer's phone | ✅ Built |

### The Google Sheet is the trainer's dashboard

One spreadsheet per trainer with three tabs the bot reads and writes:

- **Clients** — one row per client/lead: phone, name, status, age, goal,
  injuries, height/weight, experience, mode, preferred slot, workout days,
  session time, workout split, package, fee, membership dates, payment due,
  last check-in, streak, notes. The trainer edits this directly — changes take
  effect on the bot's very next message.
- **CheckIns** — append-only log: date, client, workout, rating, notes.
- **Alerts** — permanent record of every trainer alert (new lead, injury flag,
  payment due, quiet client, ...).

### What happens automatically

- **New client onboarding** — an unknown number gets its question answered, then is
  offered sign-up. The bot collects name, age, goal, injuries/medical, height & weight,
  experience, online/in-person, preferred slot — one question at a time, answering the
  client's own questions mid-flow — then writes the Clients row and alerts the trainer.
- **Conversation memory** — the last 12 messages are remembered per customer, so
  "Do you do PT?" → "How much?" works naturally.
- **7 PM daily digest** (per active client, one combined message): workout check-in for
  today, reminder for tomorrow's session, membership-expiry nudge (3 days out and on the
  day), payment-due nudge (3 days out and overdue). The trainer gets one summary message
  listing everything that needs attention, including clients quiet for 5+ days.
- **Client Q&A with their own record** — "when is my payment due?", "what's my schedule?"
  are answered from the client's sheet row, not just the business FAQ.
- **Voice notes** — transcribed by Gemini and handled like any text message.
- **Trainer alerts** — new lead, unanswerable question, injury mention in a check-in,
  reschedule requests, payments overdue: WhatsApp ping + Alerts tab row.

### Still on the roadmap

1. **Meta template messages** — required for the digest to reach clients who haven't
   messaged in the last 24 hours (WhatsApp platform rule). Demo works without it.
2. **Calendar integration** — offering real intro-call slots to new leads.
3. **Payment recording** — "PAID" reply updating Last Payment / next due date.
4. **Trainer self-service** — trainer texts the bot to update prices/knowledge.

---

## How it works (the 20-second technical tour)

```
Customer's WhatsApp message
        ▼
Twilio WhatsApp  →  Supabase Edge Function (webhook — just receives & forwards)
                                     ▼
                        Trigger.dev task: answer-question
                        1. Which trainer owns this number?
                        2. Find the most relevant pieces of that trainer's info
                           (Gemini embeddings + Supabase pgvector search)
                        3. Write a short, warm reply grounded ONLY in that info
                           (Gemini 2.5 Flash)
                        4. Send the reply back via the Twilio WhatsApp API
```

- **Ingestion** (`ingest-knowledge` task): takes a trainer's FAQ text or PDF, splits it
  into chunks, converts each chunk to an embedding, stores it in the database.
- **Answering** (`answer-question` task): one run per incoming message, typically finishes
  in a few seconds.

Key files:
- `src/trigger/whatsapp-bot/answer-question.ts` — the reply brain
- `src/trigger/whatsapp-bot/ingest-knowledge.ts` — trainer onboarding/updates
- `supabase/functions/whatsapp-webhook/index.ts` — the public webhook Twilio calls

---

## Security & trust

- All API keys and tokens live in environment variables — never in code, never logged.
- Each trainer's knowledge is isolated by business ID; retrieval is always scoped to one
  business.
- The AI is explicitly instructed to never fabricate prices, policies, or medical advice,
  and there's a similarity threshold below which it refuses to answer at all.

## What it costs to run

The messaging layer is **Twilio WhatsApp**. Everything else runs on free tiers.

**During the demo (Twilio Sandbox): effectively ₹0.**
- **Twilio Sandbox** — free. This is what we use now; the only catch is each phone must
  send the `join <code>` message once, and there's a "Twilio Sandbox" label on messages.
- **Gemini** (embeddings + Flash) — free tier covers hundreds of conversations/day.
- **Supabase** (database + webhook) — free tier.
- **Trigger.dev** (task runner) — free tier.

**In production (real Twilio WhatsApp sender), messaging is no longer free.** Two layers per message:
- **Twilio's fee** — roughly **$0.005 per message** (~₹0.4), sent or received.
- **Meta's WhatsApp fee** — set by Meta, varies by **country and message category**
  (utility/service vs marketing) and is billed per conversation/message. India utility &
  service messages are cheap (a few paise up to ~₹0.35); marketing costs more.
- Plus a small monthly **number rental** for a dedicated WhatsApp sender.

So a typical client exchange (a few messages) runs on the order of **₹1–3**, and the
bot-initiated reminders/check-ins are the paid part (they're business-initiated). Verify
current rates before quoting anyone — Twilio and Meta both publish live pricing:
- twilio.com/en-us/whatsapp/pricing
- Meta's WhatsApp Business pricing page

The AI/infra side stays near-free at pilot scale; the WhatsApp message fees are the real
cost, and they only kick in once you move off the sandbox to a live trainer.

## Onboarding a new trainer (current manual process)

1. Add a row in the `businesses` table (name, type, their WhatsApp phone number ID).
2. Collect their rates/packages/FAQs and run `ingest-knowledge` with that text or PDF.
3. Point their WhatsApp number's webhook at the shared Edge Function — routing to the right
   trainer happens automatically by phone number.

Total time: under an hour per trainer, most of it spent collecting their info.
