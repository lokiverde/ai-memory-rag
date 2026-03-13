-- Enable pgvector extension
create extension if not exists vector;

-- Conversations table - stores all message exchanges
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  session_id text,
  channel text, -- telegram, signal, etc
  role text not null, -- 'user' or 'assistant'
  content text not null,
  metadata jsonb default '{}'::jsonb,
  embedding vector(1536) -- OpenAI ada-002 embedding dimension
);

-- Create index for vector similarity search
create index if not exists conversations_embedding_idx 
  on conversations 
  using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

-- Create index for timestamp queries
create index if not exists conversations_created_at_idx 
  on conversations (created_at desc);

-- Create index for session lookups
create index if not exists conversations_session_id_idx 
  on conversations (session_id);

-- Function for semantic search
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
language plpgsql
as $$
begin
  return query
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
end;
$$;

-- Function to get conversation context (messages before/after a match)
create or replace function get_conversation_context(
  message_id uuid,
  context_window int default 5
)
returns table (
  id uuid,
  created_at timestamptz,
  role text,
  content text
)
language plpgsql
as $$
declare
  target_session text;
  target_time timestamptz;
begin
  -- Get the session and time of the target message
  select session_id, created_at into target_session, target_time
  from conversations
  where id = message_id;
  
  -- Return surrounding messages from same session
  return query
  select c.id, c.created_at, c.role, c.content
  from conversations c
  where c.session_id = target_session
    and c.created_at between target_time - interval '1 hour' and target_time + interval '1 hour'
  order by c.created_at
  limit context_window * 2;
end;
$$;

-- Summary table for daily digests
create table if not exists memory_summaries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  date date unique not null,
  summary text not null,
  key_topics text[] default '{}',
  embedding vector(1536)
);

-- RLS policies (enable row level security)
alter table conversations enable row level security;
alter table memory_summaries enable row level security;

-- Allow service role full access
create policy "Service role has full access to conversations"
  on conversations for all
  using (true)
  with check (true);

create policy "Service role has full access to summaries"
  on memory_summaries for all
  using (true)
  with check (true);
