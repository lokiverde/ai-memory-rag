#!/usr/bin/env node
/**
 * Clay Memory CLI
 * 
 * Commands:
 *   search <query>     - Semantic search over memory
 *   recall <query>     - Get formatted context for a query
 *   recent [n]         - Get n most recent messages
 *   ingest <source>    - Ingest from various sources
 *   store <message>    - Store a single message
 */

import ClayMemory from './memory';
import MemoryIngest from './ingest';
import SessionIngester from './ingest-sessions';
import * as fs from 'fs';
import * as path from 'path';

// Load env from .env file if present
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  for (const line of envContent.split('\n')) {
    const [key, ...valueParts] = line.split('=');
    if (key && valueParts.length > 0) {
      process.env[key.trim()] = valueParts.join('=').trim();
    }
  }
}

const config = {
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseKey: process.env.SUPABASE_SERVICE_KEY || '',
  openaiKey: process.env.OPENAI_API_KEY || '',
};

function checkConfig() {
  if (!config.supabaseUrl || !config.supabaseKey || !config.openaiKey) {
    console.error('Missing required environment variables:');
    if (!config.supabaseUrl) console.error('  - SUPABASE_URL');
    if (!config.supabaseKey) console.error('  - SUPABASE_SERVICE_KEY');
    if (!config.openaiKey) console.error('  - OPENAI_API_KEY');
    console.error('\nSet these in .env or environment');
    process.exit(1);
  }
}

async function main() {
  const [,, command, ...args] = process.argv;
  
  if (!command || command === 'help') {
    console.log(`
Clay Memory CLI

Usage: clay-memory <command> [args]

Commands:
  search <query>           Semantic search over memory
  recall <query>           Get formatted context for injection
  recent [count]           Get recent messages (default: 20)
  ingest memory-files      Ingest from memory/*.md files
  ingest memory-md         Ingest from MEMORY.md
  store <role> <message>   Store a single message (role: user|assistant)
  stats                    Show memory statistics
  help                     Show this help

Environment:
  SUPABASE_URL            Your Supabase project URL
  SUPABASE_SERVICE_KEY    Supabase service role key
  OPENAI_API_KEY          OpenAI API key for embeddings
`);
    return;
  }
  
  checkConfig();
  const memory = new ClayMemory(config);
  const ingest = new MemoryIngest(config);
  
  switch (command) {
    case 'search': {
      const query = args.join(' ');
      if (!query) {
        console.error('Usage: clay-memory search <query>');
        process.exit(1);
      }
      const results = await memory.search(query);
      console.log(JSON.stringify(results, null, 2));
      break;
    }
    
    case 'recall': {
      const query = args.join(' ');
      if (!query) {
        console.error('Usage: clay-memory recall <query>');
        process.exit(1);
      }
      const context = await memory.recall(query);
      console.log(context || 'No relevant memories found.');
      break;
    }
    
    case 'recent': {
      const count = parseInt(args[0]) || 20;
      const recent = await memory.getRecent(count);
      for (const msg of recent) {
        const date = new Date(msg.created_at!).toLocaleString();
        console.log(`[${date}] ${msg.role}: ${msg.content.slice(0, 100)}...`);
      }
      break;
    }
    
    case 'ingest': {
      const source = args[0];
      const sourcePath = args[1];
      
      switch (source) {
        case 'memory-files': {
          const dir = sourcePath || path.join(process.cwd(), 'memory');
          const count = await ingest.ingestFromMemoryFiles(dir);
          console.log(`✓ Ingested ${count} entries from memory files`);
          break;
        }
        case 'memory-md': {
          const mdPath = sourcePath || path.join(process.cwd(), 'MEMORY.md');
          const count = await ingest.ingestMemoryMd(mdPath);
          console.log(`✓ Ingested ${count} sections from MEMORY.md`);
          break;
        }
        case 'sessions': {
          const sessionsDir = sourcePath || path.join(
            process.env.HOME || '',
            '.clawdbot/agents/main/sessions'
          );
          const forceAll = args.includes('--force');
          const sessionIngester = new SessionIngester(config);
          const count = await sessionIngester.ingestAllSessions(sessionsDir, forceAll);
          console.log(`✓ Ingested ${count} messages from session transcripts`);
          break;
        }
        default:
          console.error('Usage: clay-memory ingest [memory-files|memory-md|sessions] [path]');
          process.exit(1);
      }
      break;
    }
    
    case 'store': {
      const role = args[0] as 'user' | 'assistant';
      const content = args.slice(1).join(' ');
      
      if (!role || !content || !['user', 'assistant'].includes(role)) {
        console.error('Usage: clay-memory store <user|assistant> <message>');
        process.exit(1);
      }
      
      await memory.store({
        session_id: `cli-${Date.now()}`,
        channel: 'cli',
        role,
        content,
      });
      console.log('✓ Message stored');
      break;
    }
    
    case 'stats': {
      // Get basic stats
      const recent = await memory.getRecent(1000);
      console.log(`Total messages (sampled): ${recent.length}`);
      console.log(`Date range: ${recent[recent.length-1]?.created_at} to ${recent[0]?.created_at}`);
      break;
    }
    
    default:
      console.error(`Unknown command: ${command}`);
      console.error('Run "clay-memory help" for usage');
      process.exit(1);
  }
}

main().catch(e => {
  console.error('Error:', e.message);
  process.exit(1);
});
