/**
 * Clay Memory RAG - Ingestion Pipeline
 * 
 * Ingests conversation history from various sources into the memory store
 */

import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

interface IngestConfig {
  supabaseUrl: string;
  supabaseKey: string;
  openaiKey: string;
}

export class MemoryIngest {
  private supabase;
  private openai;
  
  constructor(config: IngestConfig) {
    this.supabase = createClient(config.supabaseUrl, config.supabaseKey);
    this.openai = new OpenAI({ apiKey: config.openaiKey });
  }
  
  /**
   * Generate embedding
   */
  async embed(text: string): Promise<number[]> {
    const response = await this.openai.embeddings.create({
      model: 'text-embedding-ada-002',
      input: text.slice(0, 8000), // Truncate if too long
    });
    return response.data[0].embedding;
  }
  
  /**
   * Ingest a single conversation session
   */
  async ingestSession(
    messages: Message[],
    sessionId: string,
    channel = 'unknown'
  ): Promise<number> {
    let ingested = 0;
    
    for (const msg of messages) {
      try {
        // Skip very short messages
        if (msg.content.length < 10) continue;
        
        const embedding = await this.embed(msg.content);
        
        const { error } = await this.supabase
          .from('conversations')
          .insert({
            session_id: sessionId,
            channel,
            role: msg.role,
            content: msg.content,
            created_at: msg.timestamp || new Date().toISOString(),
            embedding,
          });
        
        if (error) {
          console.error(`Failed to ingest message: ${error.message}`);
        } else {
          ingested++;
        }
        
        // Rate limiting
        await new Promise(r => setTimeout(r, 100));
      } catch (e) {
        console.error(`Error processing message: ${e}`);
      }
    }
    
    return ingested;
  }
  
  /**
   * Ingest from Clawdbot session history file
   */
  async ingestFromClawdbotHistory(historyPath: string): Promise<number> {
    if (!fs.existsSync(historyPath)) {
      throw new Error(`History file not found: ${historyPath}`);
    }
    
    const content = fs.readFileSync(historyPath, 'utf-8');
    const sessions = JSON.parse(content);
    
    let totalIngested = 0;
    
    for (const session of sessions) {
      const messages = session.messages?.map((m: any) => ({
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
      })) || [];
      
      const ingested = await this.ingestSession(
        messages,
        session.id || `session-${Date.now()}`,
        session.channel || 'clawdbot'
      );
      
      totalIngested += ingested;
      console.log(`Ingested ${ingested} messages from session ${session.id}`);
    }
    
    return totalIngested;
  }
  
  /**
   * Ingest from markdown memory files
   */
  async ingestFromMemoryFiles(memoryDir: string): Promise<number> {
    const files = fs.readdirSync(memoryDir)
      .filter(f => f.endsWith('.md'))
      .sort();
    
    let totalIngested = 0;
    
    for (const file of files) {
      const filePath = path.join(memoryDir, file);
      const content = fs.readFileSync(filePath, 'utf-8');
      
      // Parse date from filename (YYYY-MM-DD.md)
      const dateMatch = file.match(/(\d{4}-\d{2}-\d{2})/);
      const date = dateMatch ? dateMatch[1] : new Date().toISOString().split('T')[0];
      
      // Split into sections and ingest each
      const sections = content.split(/^## /m).filter(s => s.trim());
      
      for (const section of sections) {
        try {
          const embedding = await this.embed(section);
          
          const { error } = await this.supabase
            .from('conversations')
            .insert({
              session_id: `memory-${date}`,
              channel: 'memory-file',
              role: 'assistant',
              content: section.slice(0, 10000),
              created_at: `${date}T12:00:00Z`,
              embedding,
              metadata: { source: file },
            });
          
          if (!error) totalIngested++;
          
          await new Promise(r => setTimeout(r, 100));
        } catch (e) {
          console.error(`Error ingesting section from ${file}: ${e}`);
        }
      }
      
      console.log(`Processed ${file}`);
    }
    
    return totalIngested;
  }
  
  /**
   * Ingest MEMORY.md (long-term memory)
   */
  async ingestMemoryMd(filePath: string): Promise<number> {
    const content = fs.readFileSync(filePath, 'utf-8');
    const sections = content.split(/^## /m).filter(s => s.trim());
    
    let ingested = 0;
    
    for (const section of sections) {
      try {
        const embedding = await this.embed(section);
        
        const { error } = await this.supabase
          .from('conversations')
          .insert({
            session_id: 'long-term-memory',
            channel: 'memory-md',
            role: 'assistant',
            content: section,
            embedding,
            metadata: { source: 'MEMORY.md', type: 'curated' },
          });
        
        if (!error) ingested++;
        await new Promise(r => setTimeout(r, 100));
      } catch (e) {
        console.error(`Error ingesting MEMORY.md section: ${e}`);
      }
    }
    
    return ingested;
  }
}

// CLI
if (require.main === module) {
  const ingest = new MemoryIngest({
    supabaseUrl: process.env.SUPABASE_URL!,
    supabaseKey: process.env.SUPABASE_SERVICE_KEY!,
    openaiKey: process.env.OPENAI_API_KEY!,
  });
  
  const [,, command, ...args] = process.argv;
  
  (async () => {
    switch (command) {
      case 'memory-files':
        const memDir = args[0] || './memory';
        const count = await ingest.ingestFromMemoryFiles(memDir);
        console.log(`Ingested ${count} entries from memory files`);
        break;
      
      case 'memory-md':
        const mdPath = args[0] || './MEMORY.md';
        const mdCount = await ingest.ingestMemoryMd(mdPath);
        console.log(`Ingested ${mdCount} sections from MEMORY.md`);
        break;
      
      case 'clawdbot':
        const histPath = args[0];
        if (!histPath) {
          console.error('Usage: ingest.ts clawdbot <history-file.json>');
          process.exit(1);
        }
        const cbCount = await ingest.ingestFromClawdbotHistory(histPath);
        console.log(`Ingested ${cbCount} messages from Clawdbot history`);
        break;
      
      default:
        console.log('Usage: ingest.ts [memory-files|memory-md|clawdbot] [path]');
    }
  })();
}

export default MemoryIngest;
