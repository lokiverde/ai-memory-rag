-- Clay Memory RAG Schema
-- Run this in Supabase SQL Editor

-- Enable pgvector extension (if not already enabled)
create extension if not exists vector;

-- Conversations table
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  session_id text not null,
  channel text,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  metadata jsonb default '{}',
  embedding vector(1536)
);

-- Index for faster vector similarity search
create index if not exists conversations_embedding_idx 
  on conversations 
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- Index for session lookups
create index if not exists conversations_session_idx on conversations(session_id);
create index if not exists conversations_created_idx on conversations(created_at desc);

-- Semantic search function
create or replace function search_memory(
  query_embedding vector(1536),
  match_threshold float default 0.7,
  match_count int default 10
)
returns table (
  id uuid,
  created_at timestamptz,
  session_id text,
  role text,
  content text,
  similarity float
)
language sql stable
as $$
  select
    c.id,
    c.created_at,
    c.session_id,
    c.role,
    c.content,
    1 - (c.embedding <=> query_embedding) as similarity
  from conversations c
  where 1 - (c.embedding <=> query_embedding) > match_threshold
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- Get conversation context around a message
create or replace function get_conversation_context(
  message_id uuid,
  context_window int default 5
)
returns table (
  id uuid,
  created_at timestamptz,
  session_id text,
  role text,
  content text
)
language sql stable
as $$
  with target as (
    select created_at, session_id from conversations where id = message_id
  )
  select c.id, c.created_at, c.session_id, c.role, c.content
  from conversations c, target t
  where c.session_id = t.session_id
    and c.created_at between t.created_at - interval '1 hour' and t.created_at + interval '1 hour'
  order by c.created_at
  limit context_window * 2 + 1;
$$;
