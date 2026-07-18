# WhatsApp RAG Support Bot — Setup Guide

A WhatsApp support bot that answers customer questions using **only** a business's
own FAQ/product info (retrieval-augmented generation), so it never makes things up.
Built for multiple businesses (clothing, health, finance) — each one is isolated.

**What runs where:**

```
Customer's WhatsApp
        │  (message)
        ▼
Meta WhatsApp Cloud API ──► Supabase Edge Function (webhook)
                                     │ triggers
                                     ▼
                          Trigger.dev: answer-question
                          ├─ embed question (Gemini)
                          ├─ retrieve top chunks (Supabase pgvector)
                          ├─ generate grounded answer (Gemini 2.5 Flash)
                          └─ send reply ──► Meta API ──► Customer
```

Cost at low volume: effectively **$0** (free WhatsApp service replies + free
Gemini/Supabase/Trigger.dev tiers).

---

## 0. Prerequisites

- **Node.js 20 or newer.** Check with `node --version`. If you're below 20:
  ```bash
  # If you use nvm:
  nvm install 20 && nvm use 20
  ```
- A terminal in this project folder.

Install dependencies:

```bash
npm install
```

---

## 1. Create the accounts (all free)

| Service | What you need | Where |
|---|---|---|
| **Google AI Studio** | A Gemini API key | https://aistudio.google.com/apikey |
| **Supabase** | A new project (database + edge functions) | https://supabase.com |
| **Trigger.dev** | A project (you may already have one) | https://cloud.trigger.dev |
| **Meta for Developers** | An app with WhatsApp added | https://developers.facebook.com |

---

## 2. Set up the database (Supabase)

1. In your Supabase project → **SQL Editor** → **New query**.
2. Paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. Paste the contents of [`supabase/seed-clothing.sql`](supabase/seed-clothing.sql) and click **Run**.
   - Copy the `id` it returns — this is your **businessId** for the clothing store.
4. From **Project Settings → API**, copy your **Project URL** and **service_role** key.

---

## 3. Fill in environment variables

```bash
cp .env.example .env
```

Open `.env` and fill in:

- `GEMINI_API_KEY` — from step 1
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — from step 2
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` — from Twilio (step 5)
- `TRIGGER_SECRET_KEY` — from Trigger.dev → your project → API keys

Also open [`trigger.config.ts`](trigger.config.ts) and set `project` to your
Trigger.dev **project ref** (`proj_...`, found in project settings).

---

## 4. Test the brain before touching WhatsApp

You can verify retrieval + answering works **without WhatsApp set up yet**.

1. Start the dev server:
   ```bash
   npm run dev
   ```
2. Ingest the sample clothing FAQ (replace `<businessId>` with the id from step 2).
   Use the Trigger.dev dashboard **Test** tab for the `ingest-knowledge` task, or
   ask Claude to trigger it. Example payload — paste the FAQ text from
   [`data/clothing-faq.md`](data/clothing-faq.md) into `text`:
   ```json
   {
     "businessId": "<businessId>",
     "source": "faq",
     "text": "<paste the FAQ markdown here>"
   }
   ```
3. The sending step needs `WHATSAPP_*` values, so full end-to-end testing happens
   after step 5–6. To test retrieval alone earlier, you can temporarily trigger
   `answer-question` once those are set.

---

## 5. Set up WhatsApp (Twilio Sandbox)

1. Sign up free at https://www.twilio.com/try-twilio (trial credit included).
2. On the console homepage, scroll to **Account Info** and copy the
   **Account SID** → `TWILIO_ACCOUNT_SID` and **Auth Token** → `TWILIO_AUTH_TOKEN`.
3. Go to **Messaging → Try it out → Send a WhatsApp message**. This is the
   **Sandbox**: Twilio's shared WhatsApp number (usually `+14155238886`) plus a
   join code like `join copper-lion`.
   - Put the sandbox number (with the `+`) in `TWILIO_WHATSAPP_FROM`.
   - Put the same value in your business row:
     `update businesses set whatsapp_phone_number_id = '+14155238886' where name = '...';`
4. **From every phone that will chat with the bot** (yours, the trainer's),
   send `join <your-code>` to the sandbox number on WhatsApp once. Twilio
   replies confirming you're connected.

> The sandbox is free and instant, but shows "Twilio Sandbox" branding and
> requires the join step. For production, register your own WhatsApp sender
> in Twilio (needs a Meta business verification — a one-time form).

---

## 6. Deploy the webhook (Supabase Edge Function)

1. Install the Supabase CLI and log in: https://supabase.com/docs/guides/cli
2. Link your project and set the function's secrets:
   ```bash
   supabase functions secrets set \
     TRIGGER_SECRET_KEY="<your tr_prod_ or tr_dev_ key>"
   ```
3. Deploy:
   ```bash
   supabase functions deploy whatsapp-webhook --no-verify-jwt
   ```
   This gives you a URL like
   `https://<project>.functions.supabase.co/whatsapp-webhook`.
4. In Twilio → **Messaging → Try it out → Send a WhatsApp message →
   Sandbox settings** tab:
   - **When a message comes in**: paste the function URL above, method `POST`.
   - Click **Save**.

---

## 7. Try it end-to-end

From your verified WhatsApp number, message the test number something like:
*"What's your return policy?"* or *"Do you ship to Canada?"*

You should get a grounded reply within a few seconds. Watch the run in the
Trigger.dev dashboard (or `npm run dev` logs) to see retrieval + generation.

Ask something **not** in the FAQ (e.g. *"Do you sell shoes?"*) — the bot should
honestly say it's not sure and offer a human follow-up, instead of guessing.

---

## Part 2 — Fitness trainer features (client sheet, onboarding, digests)

The bot now includes a full fitness-trainer assistant: a Google Sheet as the
client database, WhatsApp onboarding for new clients, a 7 PM daily digest
(check-ins, session reminders, membership/payment nudges), voice note support,
and trainer alerts. Extra setup:

### 2a. Run the conversations schema

Supabase → **SQL Editor** → paste [`supabase/schema-conversations.sql`](supabase/schema-conversations.sql) → **Run**.
This adds the table that stores chat memory and onboarding state.

### 2b. Create the Google Sheet + service account

1. Go to https://console.cloud.google.com → create a project (any name).
2. **APIs & Services → Library** → enable **Google Sheets API**.
3. **APIs & Services → Credentials → Create Credentials → Service account**
   (any name, no roles needed) → open it → **Keys → Add key → JSON**. A JSON
   file downloads.
4. Create a new Google Sheet (sheets.new), click **Share**, and share it as
   **Editor** with the service account's email (the `client_email` in the JSON).
5. Fill in `.env`:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL` — `client_email` from the JSON
   - `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` — `private_key` from the JSON, kept
     on one line with the `\n` sequences exactly as they appear
   - `GOOGLE_SHEET_ID` — from the sheet URL: `docs.google.com/spreadsheets/d/<THIS>/edit`
   - `TRAINER_WHATSAPP` — the trainer's WhatsApp number, digits only with
     country code (e.g. `9198xxxxxxxx`). Must be a verified recipient while on
     Meta's test number.

### 2c. Initialize the sheet

With the dev server running, trigger the `setup-client-sheet` task once with
payload `{ "withSampleClient": true }`. It creates the **Clients**, **CheckIns**
and **Alerts** tabs with headers, plus a sample row showing the expected format
(dates are `YYYY-MM-DD`; workout days like `Mon,Wed,Fri`; split like
`Mon:Push, Wed:Pull, Fri:Legs`).

### 2d. What to test

| Flow | How to test |
|---|---|
| New lead + onboarding | Message from a number NOT in the sheet: ask a question, then say yes when it offers to sign you up. Answer the intake questions → a new row appears in Clients, trainer gets an alert. |
| Client Q&A with memory | Add yourself to Clients (status `Active`), ask "when is my payment due?" then follow up with "and my schedule?" |
| Evening digest | Set your Workout Days to include today/tomorrow and trigger `evening-digest` manually (don't wait for 7 PM). You get the combined message; reply with a 1–5 rating → CheckIns row + streak update. |
| Membership/payment nudges | Set Membership End or Payment Due to a date within 3 days, trigger `evening-digest`. |
| Voice notes | Send a voice note asking a question — it's transcribed and answered. |

> **24-hour window caveat:** WhatsApp lets the bot *initiate* messages (the
> digest) only within 24h of the client's last message, unless you register a
> Meta **template message**. During demos, just message the bot first from the
> client phone. For production reminders, create a template in Meta →
> WhatsApp Manager and we'll switch the digest to it.

---

## Onboarding another business (clothing → health → finance)

1. Insert a new row in `businesses` with their name, type, and
   `whatsapp_phone_number_id`.
2. Trigger `ingest-knowledge` with that business's `businessId` and their FAQ
   `text` (or a `pdfUrl`).
3. Point that business's WhatsApp number's webhook to the same Edge Function.
   Routing is automatic — messages are matched to the business by phone number id.

That's it. Same code, new tenant.
