import { dirname, join } from 'node:path';
import { removeFinishedRuns, tempDir } from './helpers';

// Preloaded by bunfig.toml, once per run.
removeFinishedRuns();
// No Claude Code session of the owner reaches the tests: a test that wants one writes it there.
process.env.CLAUDE_CONFIG_DIR = tempDir();
// Nor the GitLabs glab is logged in to on this machine: a test that wants one points this at a fake glab.
process.env.STRIPBAY_GLAB = join(tempDir(), 'no-glab');
// Xcode's /usr/bin/git looks for the real git at each call, which takes as long as the call itself.
if (process.platform === 'darwin') {
  const git = Bun.spawnSync(['xcrun', '--find', 'git']);
  if (git.success) process.env.PATH = `${dirname(git.stdout.toString().trim())}:${process.env.PATH}`;
}
