import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";

// Environment variables (set via supabase secrets)
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MCP_ACCESS_KEY = Deno.env.get("MCP_ACCESS_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// Generate embedding using OpenAI
async function generateEmbedding(text: string): Promise<number[]> {
  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "text-embedding-ada-002",
      input: text,
    }),
  });
  const data = await response.json();
  return data.data[0].embedding;
}

// Semantic search
async function semanticSearch(query: string, limit = 10, threshold = 0.65) {
  const embedding = await generateEmbedding(query);
  
  const { data, error } = await supabase.rpc("search_memory", {
    query_embedding: embedding,
    match_threshold: threshold,
    match_count: limit,
  });
  
  if (error) throw new Error(`Search failed: ${error.message}`);
  return data || [];
}

// Get recent entries
async function getRecent(limit = 20) {
  const { data, error } = await supabase
    .from("conversations")
    .select("id, created_at, session_id, role, content")
    .order("created_at", { ascending: false })
    .limit(limit);
  
  if (error) throw new Error(`Recent query failed: ${error.message}`);
  return data || [];
}

// Get stats
async function getStats() {
  const { count } = await supabase
    .from("conversations")
    .select("*", { count: "exact", head: true });
  
  const { data: recent } = await supabase
    .from("conversations")
    .select("created_at")
    .order("created_at", { ascending: false })
    .limit(1);
  
  const { data: oldest } = await supabase
    .from("conversations")
    .select("created_at")
    .order("created_at", { ascending: true })
    .limit(1);
  
  return {
    total_entries: count || 0,
    newest: recent?.[0]?.created_at || null,
    oldest: oldest?.[0]?.created_at || null,
  };
}

// Save to brain
async function saveToBrain(content: string, source: string = "mcp") {
  const embedding = await generateEmbedding(content);
  
  const { data, error } = await supabase
    .from("conversations")
    .insert({
      session_id: `mcp-${source}-${Date.now()}`,
      channel: source,
      role: "user",
      content: content,
      embedding: embedding,
    })
    .select()
    .single();
  
  if (error) throw new Error(`Save failed: ${error.message}`);
  return data;
}

// MCP Tool definitions
const tools = [
  {
    name: "search_brain",
    description: "Semantic search across stored thoughts, conversations, and memories. Finds entries by meaning, not just keywords.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to search for" },
        limit: { type: "number", description: "Max results (default 10)" },
        threshold: { type: "number", description: "Similarity threshold 0-1 (default 0.65)" },
      },
      required: ["query"],
    },
  },
  {
    name: "save_to_brain",
    description: "Save a thought, decision, insight, or any important information. Use this to capture things worth remembering: decisions made, insights discovered, meeting notes, or anything to recall later.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: "The thought, decision, or information to save" },
        source: { type: "string", description: "Where this came from (e.g., 'claude-desktop', 'claude-code', 'cursor')" },
      },
      required: ["content"],
    },
  },
  {
    name: "recent_thoughts",
    description: "Browse recently captured thoughts and conversations.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of entries (default 20)" },
      },
    },
  },
  {
    name: "brain_stats",
    description: "Get statistics about the brain - total entries, date range.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

// CORS headers
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-brain-key, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

// Check auth - accepts header OR query param OR bearer token
function checkAuth(req: Request): boolean {
  const headerKey = req.headers.get("x-brain-key");
  if (headerKey === MCP_ACCESS_KEY) return true;
  
  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ") && authHeader.slice(7) === MCP_ACCESS_KEY) return true;
  
  const url = new URL(req.url);
  const queryKey = url.searchParams.get("key");
  if (queryKey === MCP_ACCESS_KEY) return true;
  
  return false;
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Check auth
  if (!checkAuth(req)) {
    return new Response(
      JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Handle GET for info/health
  if (req.method === "GET") {
    return new Response(
      JSON.stringify({ 
        status: "ok",
        name: "ai-memory-mcp",
        version: "1.1.0",
        tools: tools.map(t => t.name),
        capabilities: ["read", "write"],
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Handle POST for MCP protocol
  if (req.method === "POST") {
    try {
      const body = await req.json();
      const { method, params, id } = body;

      let result;

      switch (method) {
        case "initialize":
          result = {
            protocolVersion: "2024-11-05",
            serverInfo: { name: "ai-memory", version: "1.1.0" },
            capabilities: { tools: {} },
          };
          break;

        case "initialized":
          result = {};
          break;

        case "tools/list":
          result = { tools };
          break;

        case "tools/call":
          const { name, arguments: args } = params;

          switch (name) {
            case "search_brain":
              const searchResults = await semanticSearch(
                args.query,
                args.limit || 10,
                args.threshold || 0.65
              );
              result = {
                content: [{
                  type: "text",
                  text: searchResults.length > 0 
                    ? JSON.stringify(searchResults, null, 2)
                    : "No matching memories found.",
                }],
              };
              break;

            case "save_to_brain":
              const saved = await saveToBrain(
                args.content,
                args.source || "mcp-unknown"
              );
              result = {
                content: [{
                  type: "text",
                  text: `✓ Saved to brain. ID: ${saved.id}, Timestamp: ${saved.created_at}`,
                }],
              };
              break;

            case "recent_thoughts":
              const recentResults = await getRecent(args?.limit || 20);
              result = {
                content: [{
                  type: "text",
                  text: JSON.stringify(recentResults, null, 2),
                }],
              };
              break;

            case "brain_stats":
              const stats = await getStats();
              result = {
                content: [{
                  type: "text",
                  text: `Brain Stats:\n- Total: ${stats.total_entries}\n- Oldest: ${stats.oldest}\n- Newest: ${stats.newest}`,
                }],
              };
              break;

            default:
              throw new Error(`Unknown tool: ${name}`);
          }
          break;

        default:
          return new Response(
            JSON.stringify({
              jsonrpc: "2.0",
              id,
              error: { code: -32601, message: `Method not found: ${method}` },
            }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
      }

      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id, result }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );

    } catch (error) {
      console.error("MCP Error:", error);
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32000, message: error.message },
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  return new Response("Method not allowed", { status: 405, headers: corsHeaders });
});
