-- =============================================================================
-- WhatsApp RAG Support Bot — database schema
-- Run this ONCE in your Supabase project:
--   Supabase dashboard → SQL Editor → New query → paste this → Run.
-- =============================================================================

-- pgvector: stores and searches the embeddings (the "memory" of the bot)
create extension if not exists vector;

-- One row per business the bot serves (clothing store, clinic, advisor, ...).
-- This is what makes the bot multi-tenant: each business is fully isolated.
create table if not exists businesses (
  id                       uuid primary key default gen_random_uuid(),
  name                     text not null,
  type                     text not null,           -- e.g. 'clothing', 'health', 'finance'
  -- Meta "Phone number ID" for this business's WhatsApp number.
  -- Inbound messages are routed to the right business using this value.
  whatsapp_phone_number_id text unique,
  -- Optional per-business tone/persona override for the assistant.
  system_persona           text,
  created_at               timestamptz not null default now()
);

-- Chunks of each business's FAQ / product knowledge, with their embeddings.
create table if not exists knowledge_chunks (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  content     text not null,
  source      text,                                 -- label, e.g. 'faq' or 'returns-policy.pdf'
  embedding   vector(768),                          -- Gemini text-embedding-004 = 768 dims
  created_at  timestamptz not null default now()
);

create index if not exists knowledge_chunks_business_idx
  on knowledge_chunks (business_id);

-- Approximate-nearest-neighbour index for fast similarity search.
create index if not exists knowledge_chunks_embedding_idx
  on knowledge_chunks using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- Similarity search, scoped to ONE business so knowledge never leaks across tenants.
-- Returns the closest chunks plus a 0..1 similarity score (1 = identical).
create or replace function match_knowledge_chunks(
  query_embedding   vector(768),
  match_business_id uuid,
  match_count       int default 5
)
returns table (
  id         uuid,
  content    text,
  source     text,
  similarity float
)
language sql stable
as $$
  select
    kc.id,
    kc.content,
    kc.source,
    1 - (kc.embedding <=> query_embedding) as similarity
  from knowledge_chunks kc
  where kc.business_id = match_business_id
  order by kc.embedding <=> query_embedding
  limit match_count;
$$;
