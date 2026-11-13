import { nowIso, type Store } from './db';
import { AGENT_EFFORTS, AGENT_MODELS, type AgentLaunch } from './types';

const RECENT_LAUNCHES = 20;
const PRESET_COUNT = 3;

// The setups the owner launches agents with most, among the recent launches: one click on the launcher sets
// one. They come in a fixed order, by model then effort, so that a preset keeps its place as the counts move.
export function agentPresets(store: Store): AgentLaunch[] {
  const uses = new Map<string, { launch: AgentLaunch; count: number }>();
  for (const launch of recentLaunches(store)) {
    const key = `${launch.model} ${launch.effort}`;
    const use = uses.get(key) ?? { launch, count: 0 };
    use.count++;
    uses.set(key, use);
  }
  // The launches come most recent first: on a tie, the setup used last wins.
  const most = [...uses.values()].sort((a, b) => b.count - a.count).slice(0, PRESET_COUNT);
  return most.map((use) => use.launch).sort((a, b) => rank(a) - rank(b));
}

export function recordLaunch(store: Store, launch: AgentLaunch, at: string = nowIso()): void {
  store.db.run('INSERT INTO agent_launches (model, effort, launched_at) VALUES (?, ?, ?)', [
    launch.model,
    launch.effort,
    at,
  ]);
}

// Most recent first, without the models and efforts no longer offered.
function recentLaunches(store: Store): AgentLaunch[] {
  const rows = store.db
    .query<{ model: string; effort: string }, [number]>(
      'SELECT model, effort FROM agent_launches ORDER BY id DESC LIMIT ?',
    )
    .all(RECENT_LAUNCHES);
  return rows.flatMap((row) => {
    const model = AGENT_MODELS.find((known) => known === row.model);
    const effort = AGENT_EFFORTS.find((known) => known === row.effort);
    return model && effort ? [{ model, effort }] : [];
  });
}

function rank(launch: AgentLaunch): number {
  return AGENT_MODELS.indexOf(launch.model) * AGENT_EFFORTS.length + AGENT_EFFORTS.indexOf(launch.effort);
}
