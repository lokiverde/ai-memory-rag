/**
 * Clay Memory - Session Transcript Ingester
 * 
 * Ingests full conversation transcripts from Clawdbot session files
 */

import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';

interface SessionMessage {
  type: string;
  id: string;
  timestamp: string;
  message?: {
    role: 'user' | 'assistant';
    content: Array<{ type: string; text?: string }>;
  };
}

interface IngestConfig {
  supabaseUrl: string;
  supabaseKey: string;
  openaiKey: string;
}

// Track what we've already ingested
const INGESTED_TRACKER = path.join(__dirname, '..', '.ingested-sessions.json');

function loadIngestedTracker(): Record<string, string> {
  try {
    if (fs.existsSync(INGESTED_TRACKER)) {
      return JSON.parse(fs.readFileSync(INGESTED_TRACKER, 'utf-8'));
    }
  } catch (e) {
    console.error('Error loading tracker:', e);
  }
  return {};
}

function saveIngestedTracker(tracker: Record<string, string>): void {
  fs.writeFileSync(INGESTED_TRACKER, JSON.stringify(tracker, null, 2));
}

export class SessionIngester {
  private supabase;
  private openai;
  
  constructor(config: IngestConfig) {
    this.supabase = createClient(config.supabaseUrl, config.supabaseKey);
    this.openai = new OpenAI({ apiKey: config.openaiKey });
  }
  
  async embed(text: string): Promise<number[]> {
    const response = await this.openai.embeddings.create({
      model: 'text-embedding-ada-002',
      input: text.slice(0, 8000),
    });
    return response.data[0].embedding;
  }
  
  async ingestSessionFile(filePath: string, sessionId: string): Promise<number> {
    const fileStream = fs.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });
    
    let ingested = 0;
    let sessionTimestamp: string | null = null;
    
    for await (const line of rl) {
      try {
        const entry: SessionMessage = JSON.parse(line);
        
        // Get session start time
        if (entry.type === 'session') {
          sessionTimestamp = entry.timestamp;
          continue;
        }
        
        // Only process actual messages
        if (entry.type !== 'message' || !entry.message) continue;
        
        const { role, content } = entry.message;
        if (!role || !content || !content[0]?.text) continue;
        
        const text = content[0].text;
        
        // Skip very short messages and heartbeat acks
        if (text.length < 20) continue;
        if (text === 'HEARTBEAT_OK') continue;
        
        // Skip system prompts (too long, not useful for recall)
        if (text.length > 10000) continue;
        
        const embedding = await this.embed(text);
        
        const { error } = await this.supabase
          .from('conversations')
          .insert({
            session_id: sessionId,
            channel: 'clawdbot-session',
            role,
            content: text.slice(0, 15000), // Truncate very long messages
            created_at: entry.timestamp,
            embedding,
            metadata: { source: 'session-transcript', messageId: entry.id },
          });
        
        if (error) {
          console.error(`Error inserting message: ${error.message}`);
        } else {
          ingested++;
        }
        
        // Rate limiting - OpenAI embedding calls
        await new Promise(r => setTimeout(r, 50));
        
      } catch (e) {
        // Skip malformed lines
        continue;
      }
    }
    
    return ingested;
  }
  
  async ingestAllSessions(sessionsDir: string, forceAll = false): Promise<number> {
    const tracker = forceAll ? {} : loadIngestedTracker();
    const files = fs.readdirSync(sessionsDir)
      .filter(f => f.endsWith('.jsonl') && !f.includes('.lock') && !f.includes('.deleted'));
    
    let totalIngested = 0;
    
    for (const file of files) {
      const filePath = path.join(sessionsDir, file);
      const stats = fs.statSync(filePath);
      const sessionId = file.replace('.jsonl', '');
      const lastModified = stats.mtime.toISOString();
      
      // Skip if already ingested and not modified
      if (tracker[sessionId] === lastModified) {
        console.log(`Skipping ${sessionId} (already ingested)`);
        continue;
      }
      
      console.log(`Ingesting session ${sessionId}...`);
      const count = await this.ingestSessionFile(filePath, sessionId);
      console.log(`  → ${count} messages`);
      
      totalIngested += count;
      tracker[sessionId] = lastModified;
      saveIngestedTracker(tracker);
    }
    
    return totalIngested;
  }
}

// CLI
if (require.main === module) {
  // Load env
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
  
  const ingester = new SessionIngester(config);
  const sessionsDir = process.argv[2] || path.join(
    process.env.HOME || '',
    '.clawdbot/agents/main/sessions'
  );
  const forceAll = process.argv.includes('--force');
  
  console.log(`Ingesting sessions from ${sessionsDir}...`);
  
  ingester.ingestAllSessions(sessionsDir, forceAll)
    .then(count => {
      console.log(`\n✓ Total ingested: ${count} messages`);
    })
    .catch(e => {
      console.error('Error:', e);
      process.exit(1);
    });
}

export default SessionIngester;
