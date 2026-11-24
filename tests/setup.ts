import { removeFinishedRuns, tempDir } from './helpers';

// Preloaded by bunfig.toml, once per run.
removeFinishedRuns();
// No Claude Code session of the owner reaches the tests: a test that wants one writes it there.
process.env.CLAUDE_CONFIG_DIR = tempDir();
