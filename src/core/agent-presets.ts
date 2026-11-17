import { writeTx, type Store } from './db';
import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from './types';

// The setups one click away on the launcher, chosen in Settings. They come by model then effort, so that each keeps
// its place as others come and go.
export function agentPresets(store: Store): AgentLaunch[] {
  const rows = store.db.query<{ model: string; effort: string }, []>('SELECT model, effort FROM agent_presets').all();
  return rows.flatMap((row) => offered(row)).sort((a, b) => rank(a) - rank(b));
}

// Replaces them all: a setup given twice is kept once.
export function setAgentPresets(store: Store, presets: AgentLaunch[]): AgentLaunch[] {
  writeTx(store, () => {
    store.db.run('DELETE FROM agent_presets');
    const insert = store.db.query('INSERT OR IGNORE INTO agent_presets (model, effort) VALUES (?, ?)');
    for (const { model, effort } of presets) insert.run(model, effort);
  });
  return agentPresets(store);
}

// Without the models and efforts no longer offered.
function offered(row: { model: string; effort: string }): AgentLaunch[] {
  const model = AGENT_MODELS.find((known) => known === row.model);
  const effort = AGENT_EFFORTS.find((known) => known === row.effort);
  return model && effort ? [{ model, effort }] : [];
}

function rank(launch: AgentLaunch): number {
  return AGENT_MODELS.indexOf(launch.model) * AGENT_EFFORTS.length + AGENT_EFFORTS.indexOf(launch.effort);
}
