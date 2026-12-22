import { describe, expect, test } from 'bun:test';
import { agentPresets, setAgentPresets } from '../src/core/agent-presets';
import type { AgentLaunch } from '../src/core/types';
import { testStore } from './helpers';

const FABLE_MEDIUM: AgentLaunch = { model: 'fable', effort: 'medium' };
const FABLE_HIGH: AgentLaunch = { model: 'fable', effort: 'high' };
const OPUS_XHIGH: AgentLaunch = { model: 'opus', effort: 'xhigh' };
const OPUS_HIGH: AgentLaunch = { model: 'opus', effort: 'high' };
const HAIKU_LOW: AgentLaunch = { model: 'haiku', effort: 'low' };

describe('agent presets', () => {
  test('start as Opus High, Opus X-High and Fable High', () => {
    expect(agentPresets(testStore())).toEqual([OPUS_HIGH, OPUS_XHIGH, FABLE_HIGH]);
  });

  test('are the ones set, as many as wanted, by model then effort whatever the order given', () => {
    const store = testStore();
    const set = [FABLE_HIGH, OPUS_XHIGH, HAIKU_LOW, FABLE_MEDIUM, OPUS_HIGH];
    expect(setAgentPresets(store, set)).toEqual([HAIKU_LOW, OPUS_HIGH, OPUS_XHIGH, FABLE_MEDIUM, FABLE_HIGH]);
    expect(agentPresets(store)).toEqual([HAIKU_LOW, OPUS_HIGH, OPUS_XHIGH, FABLE_MEDIUM, FABLE_HIGH]);
  });

  test('can all be removed, and keep a setup given twice once', () => {
    const store = testStore();
    expect(setAgentPresets(store, [])).toEqual([]);
    expect(setAgentPresets(store, [FABLE_HIGH, FABLE_HIGH])).toEqual([FABLE_HIGH]);
  });

  test('leave out the models and efforts no longer offered', () => {
    const store = testStore();
    setAgentPresets(store, [FABLE_HIGH]);
    store.db.run(`INSERT INTO agent_presets (model, effort) VALUES ('gone', 'high')`);
    store.db.run(`INSERT INTO agent_presets (model, effort) VALUES ('fable', 'turbo')`);
    expect(agentPresets(store)).toEqual([FABLE_HIGH]);
  });
});
