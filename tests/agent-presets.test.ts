import { describe, expect, test } from 'bun:test';
import { agentPresets, recordLaunch } from '../src/core/agent-presets';
import type { Store } from '../src/core/db';
import type { AgentLaunch } from '../src/core/types';
import { testStore } from './helpers';

const FABLE_MEDIUM: AgentLaunch = { model: 'claude-fable-5-2', effort: 'medium' };
const FABLE_HIGH: AgentLaunch = { model: 'claude-fable-5-2', effort: 'high' };
const OPUS_XHIGH: AgentLaunch = { model: 'claude-opus-5-5', effort: 'xhigh' };
const OPUS_HIGH: AgentLaunch = { model: 'claude-opus-5-5', effort: 'high' };
const HAIKU_LOW: AgentLaunch = { model: 'claude-haiku-5-5', effort: 'low' };

describe('agent presets', () => {
  test('are none before the first launch', () => {
    expect(agentPresets(testStore())).toEqual([]);
  });

  test('are the three setups launched most, by model then effort whatever their counts', () => {
    const store = testStore();
    launch(store, FABLE_HIGH, 5);
    launch(store, OPUS_XHIGH, 4);
    launch(store, HAIKU_LOW, 1);
    launch(store, FABLE_MEDIUM, 3);
    expect(agentPresets(store)).toEqual([OPUS_XHIGH, FABLE_MEDIUM, FABLE_HIGH]);
  });

  test('count only the last 20 launches', () => {
    const store = testStore();
    launch(store, HAIKU_LOW, 10);
    launch(store, FABLE_HIGH, 9);
    launch(store, OPUS_XHIGH, 8);
    launch(store, FABLE_MEDIUM, 3);
    expect(agentPresets(store)).toEqual([OPUS_XHIGH, FABLE_MEDIUM, FABLE_HIGH]);
  });

  test('keep the setup used last on a tie', () => {
    const store = testStore();
    for (const setup of [OPUS_HIGH, FABLE_MEDIUM, HAIKU_LOW, OPUS_XHIGH]) launch(store, setup, 1);
    expect(agentPresets(store)).toEqual([HAIKU_LOW, OPUS_XHIGH, FABLE_MEDIUM]);
  });

  test('leave out the models and efforts no longer offered', () => {
    const store = testStore();
    launch(store, FABLE_HIGH, 1);
    store.db.run(`INSERT INTO agent_launches (model, effort, launched_at) VALUES ('claude-opus-4', 'high', 'x')`);
    store.db.run(`INSERT INTO agent_launches (model, effort, launched_at) VALUES ('claude-fable-5-2', 'turbo', 'x')`);
    expect(agentPresets(store)).toEqual([FABLE_HIGH]);
  });
});

function launch(store: Store, setup: AgentLaunch, times: number): void {
  for (let i = 0; i < times; i++) recordLaunch(store, setup);
}
