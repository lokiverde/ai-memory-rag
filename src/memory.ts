/**
 * Clay Memory RAG - Core memory functions
 * 
 * Provides semantic search over conversation history using Supabase + pgvector
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import OpenAI from 'openai';

// Types
interface ConversationEntry {
  id?: string;
  created_at?: string;
  session_id: string;
  channel?: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: Record<string, unknown>;
  embedding?: number[];
}

interface MemorySearchResult {
  id: string;
  created_at: string;
  session_id: string;
  role: string;
  content: string;
  similarity: number;
}

interface MemoryConfig {
  supabaseUrl: string;
  supabaseKey: string;
  openaiKey: string;
}

export class ClayMemory {
  private supabase: SupabaseClient;
  private openai: OpenAI;
  
  constructor(config: MemoryConfig) {
    this.supabase = createClient(config.supabaseUrl, config.supabaseKey);
    this.openai = new OpenAI({ apiKey: config.openaiKey });
  }
  
  /**
   * Generate embedding for text using OpenAI ada-002
   */
  async embed(text: string): Promise<number[]> {
    const response = await this.openai.embeddings.create({
      model: 'text-embedding-ada-002',
      input: text,
    });
    return response.data[0].embedding;
  }
  
  /**
   * Store a conversation turn with embedding
   */
  async store(entry: ConversationEntry): Promise<void> {
    const embedding = await this.embed(entry.content);
    
    const { error } = await this.supabase
      .from('conversations')
      .insert({
        ...entry,
        embedding,
      });
    
    if (error) {
      throw new Error(`Failed to store memory: ${error.message}`);
    }
  }
  
  /**
   * Store multiple conversation turns efficiently
   */
  async storeBatch(entries: ConversationEntry[]): Promise<void> {
    // Generate embeddings in parallel
    const embeddings = await Promise.all(
      entries.map(e => this.embed(e.content))
    );
    
    const entriesWithEmbeddings = entries.map((entry, i) => ({
      ...entry,
      embedding: embeddings[i],
    }));
    
    const { error } = await this.supabase
      .from('conversations')
      .insert(entriesWithEmbeddings);
    
    if (error) {
      throw new Error(`Failed to store batch: ${error.message}`);
    }
  }
  
  /**
   * Semantic search over conversation history
   */
  async search(
    query: string,
    options: { threshold?: number; limit?: number } = {}
  ): Promise<MemorySearchResult[]> {
    const { threshold = 0.7, limit = 10 } = options;
    
    const queryEmbedding = await this.embed(query);
    
    const { data, error } = await this.supabase
      .rpc('search_memory', {
        query_embedding: queryEmbedding,
        match_threshold: threshold,
        match_count: limit,
      });
    
    if (error) {
      throw new Error(`Memory search failed: ${error.message}`);
    }
    
    return data || [];
  }
  
  /**
   * Get conversation context around a specific message
   */
  async getContext(messageId: string, windowSize = 5): Promise<ConversationEntry[]> {
    const { data, error } = await this.supabase
      .rpc('get_conversation_context', {
        message_id: messageId,
        context_window: windowSize,
      });
    
    if (error) {
      throw new Error(`Failed to get context: ${error.message}`);
    }
    
    return data || [];
  }
  
  /**
   * Get recent conversations
   */
  async getRecent(limit = 50): Promise<ConversationEntry[]> {
    const { data, error } = await this.supabase
      .from('conversations')
      .select('id, created_at, session_id, role, content')
      .order('created_at', { ascending: false })
      .limit(limit);
    
    if (error) {
      throw new Error(`Failed to get recent: ${error.message}`);
    }
    
    return data || [];
  }
  
  /**
   * Search and format results for context injection
   */
  async recall(query: string, maxTokens = 2000): Promise<string> {
    const results = await this.search(query, { limit: 15, threshold: 0.65 });
    
    if (results.length === 0) {
      return '';
    }
    
    // Format results for context
    let context = '## Relevant Past Conversations\n\n';
    let tokenEstimate = 0;
    
    for (const result of results) {
      const date = new Date(result.created_at).toLocaleDateString();
      const entry = `**${date}** (${result.role}): ${result.content}\n\n`;
      const entryTokens = entry.length / 4; // rough estimate
      
      if (tokenEstimate + entryTokens > maxTokens) break;
      
      context += entry;
      tokenEstimate += entryTokens;
    }
    
    return context;
  }
}

// CLI usage
if (require.main === module) {
  const memory = new ClayMemory({
    supabaseUrl: process.env.SUPABASE_URL!,
    supabaseKey: process.env.SUPABASE_SERVICE_KEY!,
    openaiKey: process.env.OPENAI_API_KEY!,
  });
  
  const [,, command, ...args] = process.argv;
  
  (async () => {
    switch (command) {
      case 'search':
        const results = await memory.search(args.join(' '));
        console.log(JSON.stringify(results, null, 2));
        break;
      
      case 'recall':
        const context = await memory.recall(args.join(' '));
        console.log(context);
        break;
      
      case 'recent':
        const recent = await memory.getRecent(parseInt(args[0]) || 20);
        console.log(JSON.stringify(recent, null, 2));
        break;
      
      default:
        console.log('Usage: memory.ts [search|recall|recent] [query/count]');
    }
  })();
}

export default ClayMemory;
