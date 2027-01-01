import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { claimTicket } from '../../../src/core/claim';
import type { AgentCaller } from '../../../src/core/context';
import { openStore, type Store } from '../../../src/core/db';
import { listEvents } from '../../../src/core/events';
import { addEntry } from '../../../src/core/journal';
import { markSeen } from '../../../src/core/sessions';
import { transcriptPath } from '../../../src/core/transcript-tail';
import type { Entry } from '../stage';

// The agent of the main film, for what the stage (stage.ts) leaves out: it asks the owner a question, takes the ticket
// back with his answer, and hands it over with a screenshot. It writes in the database as `stripbay` does, and rests
// while the owner has the ticket.

export interface TicketAgent {
  ask(question: string): void; // `stripbay blocked`
  takeBack(): void; // `stripbay claim` tells it the answer, and it goes on
  handOver(summary: HandOver): void; // `stripbay done`
}

interface HandOver {
  title: string;
  body: string;
  screenshot: string; // the path of its PNG
}

const SessionFile = z.looseObject({ sessionId: z.string() });
const TranscriptRecord = z.looseObject({ timestamp: z.string() });

// `lateMs`: how far the clock of the film is behind the one of the demo, which ran on while the film was rendered. The
// agent then started when the film shows it, and its page counts from there.
export function agentOn(home: string, ticketId: string, lateMs: number): TicketAgent {
  const store = openStore(home);
  const agent = callerOn(store, ticketId);
  setTranscriptBack(home, agent, lateMs);
  return {
    ask(question) {
      addEntry(store, ticketId, { kind: 'question', title: question }, agent);
      setSession(home, agent.sessionId, 'idle');
    },
    takeBack() {
      const told = listEvents(store, ticketId).at(-1);
      if (told) markSeen(store, [ticketId], agent.sessionId, told.id);
      claimTicket(store, ticketId, agent, new Map());
      setSession(home, agent.sessionId, 'busy');
    },
    handOver({ title, body, screenshot }) {
      const attachments = [{ type: 'file' as const, path: screenshot, caption: '' }];
      addEntry(store, ticketId, { kind: 'summary', title, body, attachments }, agent);
      setSession(home, agent.sessionId, 'idle');
    },
  };
}

// `stripbay log`, from the agent at work on another ticket of the demo.
export function writeAs(home: string, ticketId: string, entry: Entry): void {
  const store = openStore(home);
  addEntry(store, ticketId, entry, callerOn(store, ticketId));
}

// The agent at work on the ticket, as it signs what it writes.
function callerOn(store: Store, ticketId: string): AgentCaller {
  const row = store.db
    .query<{ session_id: string; cwd: string; branch: string | null; name: string | null }, [string]>(
      'SELECT session_id, cwd, branch, name FROM sessions WHERE ticket_id = ? ORDER BY first_seen_at DESC LIMIT 1',
    )
    .get(ticketId);
  if (!row) throw new Error(`No agent was launched on ${ticketId}`);
  return { author: 'agent', sessionId: row.session_id, cwd: row.cwd, branch: row.branch, name: row.name };
}

// What Claude Code says of the session, in the file the claude of the demo wrote for it (scripts/demo/claude.ts).
function setSession(home: string, sessionId: string, status: 'busy' | 'idle'): void {
  const path = join(home, 'claude/sessions', `agent-${sessionId.slice(0, 8)}.json`);
  const session = SessionFile.parse(JSON.parse(readFileSync(path, 'utf8')));
  writeFileSync(path, JSON.stringify({ ...session, status }));
}

function setTranscriptBack(home: string, { sessionId, cwd }: AgentCaller, ms: number): void {
  const path = transcriptPath(join(home, 'claude/projects'), sessionId, cwd);
  const records = readFileSync(path, 'utf8').trimEnd().split('\n');
  const moved = records.map((line) => {
    const record = TranscriptRecord.parse(JSON.parse(line));
    return JSON.stringify({ ...record, timestamp: new Date(Date.parse(record.timestamp) - ms).toISOString() });
  });
  writeFileSync(path, `${moved.join('\n')}\n`);
}
