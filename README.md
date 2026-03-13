# AI Memory RAG

Give your AI agent persistent memory using Supabase + pgvector. Semantic search across all past conversations.

**Based on work by [Nate Herkelman](https://twitter.com/nateherk)**

## What It Does

```
Conversations → Embed (OpenAI) → Store in Supabase (pgvector)
                                        ↓
Query → Embed → Similarity Search → Relevant Context → Response
```

Your AI agent can:
- **Remember** everything you've discussed
- **Search** semantically across all past conversations
- **Recall** relevant context before responding
- **Learn** from accumulated knowledge over time

## Quick Start (5 minutes)

### 1. Create Supabase Project

1. Go to [supabase.com](https://supabase.com) → New Project
2. Enable pgvector: **Database → Extensions → vector**
3. Run `schema.sql` in **SQL Editor**

### 2. Configure Environment

```bash
cp .env.example .env
# Edit with your credentials:
# SUPABASE_URL=https://your-project.supabase.co
# SUPABASE_SERVICE_KEY=your-service-key
# OPENAI_API_KEY=your-openai-key
```

### 3. Install & Test

```bash
npm install
npm run build

# Store a test memory
npm run dev -- store assistant "This is a test memory"

# Search for it
npm run dev -- search "test memory"
```

## Usage

### CLI Commands

```bash
# Semantic search
npm run dev -- search "what we discussed about project X"

# Get formatted context for AI injection
npm run dev -- recall "pricing strategy decisions"

# View recent memories
npm run dev -- recent 20

# Ingest existing markdown files
npm run dev -- ingest memory-files ./memory
npm run dev -- ingest memory-md ./MEMORY.md

# Ingest session transcripts (Clawdbot compatible)
npm run dev -- ingest sessions ~/.clawdbot/agents/main/sessions
```

### Programmatic Use

```typescript
import ClayMemory from './src/memory';

const memory = new ClayMemory({
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_SERVICE_KEY,
  openaiKey: process.env.OPENAI_API_KEY,
});

// Store a conversation turn
await memory.store({
  session_id: 'chat-123',
  role: 'assistant',
  content: 'We discussed implementing the new feature...',
});

// Semantic search
const results = await memory.search('feature implementation');

// Get formatted context for injection
const context = await memory.recall('what did we decide about the feature?');
```

## Connecting to AI Agents

### Claude Code / CLAUDE.md

Add to your CLAUDE.md or system prompt:

```markdown
## Memory System

Before answering questions about past work, decisions, or conversations:
1. Run: `npm run dev -- recall "<user's question>"` in the memory-rag directory
2. Include relevant results in your context
3. Reference specific dates/conversations when available
```

### MCP Server (Claude Desktop, Cursor, etc.)

See `MCP-SETUP.md` for deploying as an MCP server that any compatible tool can query.

### Clawdbot Integration

Copy `SKILL.md` to your Clawdbot skills directory for automatic integration.

## Architecture

### Database Schema

- **conversations** - Stores message content with vector embeddings
- **Indexes** - IVFFlat for fast similarity search
- **Functions** - `search_memory()` and `get_conversation_context()`

### Embedding Model

Uses OpenAI `text-embedding-ada-002` (1536 dimensions). Can be swapped for:
- OpenAI `text-embedding-3-small` (faster, cheaper)
- Local models via Ollama
- Any embedding API that returns vectors

## Files

```
├── schema.sql          # Supabase database schema
├── src/
│   ├── memory.ts       # Core memory class
│   ├── cli.ts          # Command-line interface
│   ├── ingest.ts       # Ingestion from files
│   └── ingest-sessions.ts  # Session transcript ingestion
├── SETUP.md            # Detailed setup guide
├── MCP-SETUP.md        # MCP server deployment
└── SKILL.md            # Clawdbot skill definition
```

## Use Cases

- **AI Assistants** - Give your assistant perfect recall of all past interactions
- **Knowledge Management** - Semantic search across notes and documents
- **Customer Support** - Remember all past conversations with each customer
- **Personal CRM** - Track all interactions and context automatically

## Credits

- Inspired by [Nate Herkelman's](https://twitter.com/nateherk) memory patterns
- Built with [Supabase](https://supabase.com) + [pgvector](https://github.com/pgvector/pgvector)
- Embeddings via [OpenAI](https://openai.com)

## License

MIT
