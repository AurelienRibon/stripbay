import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { transcriptPath } from '../../src/core/agent-setup';
import type { AgentSetup } from '../../src/core/types';

// The transcript of a demo session, down to the one answer that tells the model and effort it runs with.
export function writeTranscript(config: string, sessionId: string, cwd: string, setup: AgentSetup): void {
  const path = transcriptPath(join(config, 'projects'), sessionId, cwd);
  const answer = { type: 'assistant', isSidechain: false, effort: setup.effort, message: { model: setup.model } };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(answer)}\n`);
}
