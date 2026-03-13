# Detailed Setup Guide

## Step 1: Create Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in (or create account)
2. Click **New Project**
3. Choose a name (e.g., "ai-memory")
4. Set a database password (save this!)
5. Select region closest to you
6. Click **Create new project**

Wait 2-3 minutes for provisioning.

## Step 2: Get Your Credentials

In your Supabase project:

1. Go to **Settings → API**
2. Copy:
   - **Project URL** → `SUPABASE_URL`
   - **service_role key** → `SUPABASE_SERVICE_KEY`

⚠️ Use the **service_role** key, not the anon key. This bypasses RLS.

## Step 3: Enable pgvector Extension

1. Go to **Database → Extensions**
2. Search for "vector"
3. Enable the **vector** extension

## Step 4: Run the Schema

1. Go to **SQL Editor**
2. Click **New query**
3. Paste contents of `schema.sql`
4. Click **Run**

Verify in **Database → Tables** that `conversations` table exists.

## Step 5: Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

```
SUPABASE_URL=https://your-project-id.supabase.co
SUPABASE_SERVICE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
OPENAI_API_KEY=sk-...
```

## Step 6: Install Dependencies

```bash
npm install
npm run build
```

## Step 7: Test

```bash
# Store a test message
npm run dev -- store assistant "This is a test memory entry"

# Search for it
npm run dev -- search "test memory"
# Should return the message you just stored

# Check recent entries
npm run dev -- recent 5
```

## Step 8: Ingest Existing Data (Optional)

If you have existing markdown notes or conversation logs:

```bash
# Ingest daily memory files (expects YYYY-MM-DD.md format)
npm run dev -- ingest memory-files ./memory

# Ingest a single long-form memory document
npm run dev -- ingest memory-md ./MEMORY.md
```

## Troubleshooting

### "relation does not exist"
Run the `schema.sql` again in SQL Editor.

### "Could not find the function 'search_memory'"
Make sure entire schema.sql ran successfully, including function definitions.

### Empty search results
1. Check data was ingested: `npm run dev -- recent 10`
2. Try lowering threshold: modify search call to use `threshold: 0.5`

### Embedding errors
Verify `OPENAI_API_KEY` is valid and has credits.

### Rate limiting
The ingestion includes 50-100ms delays between embeddings. For large datasets, may need to increase.
