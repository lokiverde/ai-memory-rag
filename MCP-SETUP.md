# MCP Server Setup Guide

Deploy your memory as an MCP server so Claude Desktop, Claude Code, Cursor, and other MCP-compatible tools can query your brain.

## Prerequisites

- Completed basic setup (see SETUP.md)
- Supabase CLI installed: `npm install -g supabase`
- Data already ingested into your memory

## Generate Access Key

Create a secure access key:

```bash
openssl rand -hex 32
```

Save this - you'll need it for the MCP config.

## Deployment Steps

### 1. Log in to Supabase CLI

```bash
supabase login
```

### 2. Link to your project

```bash
supabase link --project-ref YOUR_PROJECT_REF
```

(Find your project ref in Supabase dashboard URL)

### 3. Set secrets

```bash
supabase secrets set MCP_ACCESS_KEY=your-generated-key
supabase secrets set OPENAI_API_KEY=your-openai-key
```

### 4. Deploy the function

```bash
supabase functions deploy open-brain-mcp --no-verify-jwt
```

### 5. Test it

```bash
curl -X GET "https://YOUR_PROJECT_REF.supabase.co/functions/v1/open-brain-mcp/health"
```

Should return: `{"status":"ok","server":"brain-mcp"}`

## Connect Your AI Tools

### Claude Desktop

1. Open **Settings → Developer → Edit Config**
2. Add:

```json
{
  "mcpServers": {
    "my-brain": {
      "type": "http",
      "url": "https://YOUR_PROJECT_REF.supabase.co/functions/v1/open-brain-mcp",
      "headers": {
        "x-brain-key": "YOUR_ACCESS_KEY"
      }
    }
  }
}
```

3. Restart Claude Desktop

### Claude Code

```bash
claude mcp add my-brain \
  --transport http \
  --url https://YOUR_PROJECT_REF.supabase.co/functions/v1/open-brain-mcp \
  --header "x-brain-key: YOUR_ACCESS_KEY"
```

### Cursor

1. **Settings → Features → MCP Servers**
2. Add:
   - Name: `my-brain`
   - URL: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/open-brain-mcp`
   - Headers: `x-brain-key: YOUR_ACCESS_KEY`

## Available Tools

Once connected, your AI can use:

| Tool | Description |
|------|-------------|
| `search_brain` | Semantic search across all memories |
| `recent_thoughts` | Browse recent entries |
| `brain_stats` | Total entries, date range |

### Example Prompts

- "Search my brain for discussions about project X"
- "What have I noted about customer Y?"
- "Show me my recent thoughts"
- "What decisions did I make last week?"

## Security Notes

- Keep your access key secret
- Use environment variables, never commit keys
- The MCP server only allows read operations
- Consider IP allowlisting in Supabase for extra security

## Troubleshooting

**Unauthorized error:** Check x-brain-key header is correct, no extra whitespace

**Function not found:** Run deploy again, check `supabase functions list`

**Empty results:** Lower the search threshold, verify data was ingested
