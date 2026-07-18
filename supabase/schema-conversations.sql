-- =============================================================================
-- Conversation memory + onboarding state (fitness trainer assistant)
-- Run this ONCE in your Supabase project, after schema.sql:
--   Supabase dashboard → SQL Editor → New query → paste this → Run.
-- =============================================================================

-- One row per (business, customer phone). Holds the recent chat history so the
-- bot can handle multi-turn conversations, plus a small state machine used for
-- the new-client onboarding flow and check-in replies.
create table if not exists conversations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references businesses(id) on delete cascade,
  -- Customer's WhatsApp id (the "from" field, digits only e.g. "9198xxxxxx").
  phone        text not null,
  -- Rolling window of recent messages: [{ role: 'customer'|'assistant', text, at }]
  messages     jsonb not null default '[]'::jsonb,
  -- Where this customer is in a flow:
  --   'idle'              → normal Q&A
  --   'offer_onboarding'  → we asked a new lead if they want to sign up
  --   'intake_*'          → mid-onboarding, waiting for a specific answer
  --   'awaiting_checkin'  → we asked how their workout went
  --   'awaiting_confirm'  → we asked them to confirm tomorrow's session
  state        text not null default 'idle',
  -- Scratch data for the current flow (partial intake answers, workout name...).
  state_data   jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (business_id, phone)
);

create index if not exists conversations_lookup_idx
  on conversations (business_id, phone);
