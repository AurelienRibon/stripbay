import { dirname } from 'node:path';
import { removeFinishedRuns, removeRunOnceOver, tempDir } from './helpers';

// Preloaded by bunfig.toml, once per run.
removeFinishedRuns();
removeRunOnceOver();
// No Claude Code session of the owner reaches the tests: a test that wants one writes it there.
process.env.CLAUDE_CONFIG_DIR = tempDir();
// Xcode's /usr/bin/git looks for the real git at each call, which takes as long as the call itself.
if (process.platform === 'darwin') {
  const git = Bun.spawnSync(['xcrun', '--find', 'git']);
  if (git.success) process.env.PATH = `${dirname(git.stdout.toString().trim())}:${process.env.PATH}`;
}
