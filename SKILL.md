---
name: memory-rag
description: Semantic search over conversation history using Supabase RAG. Use before answering questions about past conversations, decisions, or work.
---

# Memory RAG Skill

Persistent semantic memory using Supabase + pgvector.

## When to Use

**ALWAYS use before answering:**
- "What did we discuss about X?"
- "When did I tell you to Y?"
- "What was the decision on Z?"
- "Do you remember when..."
- Any question about past conversations or decisions

## Commands

```bash
# Semantic search
npm run dev -- search "project planning discussions"

# Get formatted context for injection
npm run dev -- recall "pricing strategy decisions"

# Get recent messages
npm run dev -- recent 20

# Store a message
npm run dev -- store assistant "Today we discussed..."

# Ingest existing files
npm run dev -- ingest memory-files ./memory
npm run dev -- ingest memory-md ./MEMORY.md
```

## Integration Pattern

Before answering contextual questions:

```bash
cd /path/to/memory-rag
npm run dev -- recall "<user's question>"
```

If results found, include them in your context before responding.

## Environment

Requires `.env`:
```
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_SERVICE_KEY=eyJ...
OPENAI_API_KEY=sk-...
```
