import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from '../src/core/apps';
import { USER } from '../src/core/context';
import { nowIso } from '../src/core/db';
import { CLAUDE_MINIMUM, problemsLine, problemsOf } from '../src/core/doctor';
import { linkPr } from '../src/core/prs';
import { listJournal } from '../src/core/stripbay-journal';
import { createTicket } from '../src/core/tickets';
import type { DoctorCheck, DoctorCheckId, DoctorReport, JournalPage } from '../src/core/types';
import { environmentDoctor } from '../src/doctor/checks';
import { worksOn } from '../src/doctor/forges';
import type { ChangeHub } from '../src/server/changes';
import { doctorState, watchDoctor } from '../src/server/doctor';
import { startServer } from '../src/server/main';
import { fakeGh, fakeStripbayApp, linkScript, runCli, tempDir, testStore, until } from './helpers';
import { onHost, repos } from './repos';

const SKILL = join(import.meta.dir, '../skill/SKILL.md');
const LOGGED_IN = JSON.stringify({
  type: 'control_response',
  response: {
    subtype: 'success',
    request_id: 'usage',
    response: { subscription_type: 'max', rate_limits: { seven_day: { utilization: 10, resets_at: null } } },
  },
});
const GH_LOGGED_IN = 'github.com\n  ✓ Logged in to github.com account octocat (keyring)\n';
const GH_LOGGED_OUT = 'You are not logged into any GitHub hosts. To log in, run: gh auth login\n';

const saved = ['STRIPBAY_CLAUDE', 'STRIPBAY_GH', 'STRIPBAY_GLAB', 'CLAUDE_CONFIG_DIR', 'PATH', 'SHELL'].map((name) => [
  name,
  process.env[name],
]);
let home: string;
beforeEach(() => {
  home = tempDir();
  process.env.CLAUDE_CONFIG_DIR = tempDir();
  process.env.STRIPBAY_GH = fakeGh(GH_LOGGED_IN).binary;
});
afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name!];
    else process.env[name!] = value;
  }
});

describe('Claude Code', () => {
  test('installed, recent enough and logged in', async () => {
    fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, LOGGED_IN);
    const report = await environmentDoctor(home)();
    expect(checksOf(report, 'claude', 'claude-version', 'claude-login')).toEqual([
      { id: 'claude', name: 'Claude Code', state: 'ok', message: process.env.STRIPBAY_CLAUDE!, fix: null },
      { id: 'claude-version', name: 'Claude Code version', state: 'ok', message: CLAUDE_MINIMUM, fix: null },
      { id: 'claude-login', name: 'Claude Code login', state: 'ok', message: 'logged in, max plan', fix: null },
    ]);
  });

  test('missing: nothing else of it is checked', async () => {
    process.env.STRIPBAY_CLAUDE = join(tempDir(), 'claude');
    const report = await environmentDoctor(home)();
    expect(checksOf(report, 'claude', 'claude-version', 'claude-login')).toEqual([
      {
        id: 'claude',
        name: 'Claude Code',
        state: 'blocking',
        message: `not found at ${process.env.STRIPBAY_CLAUDE}`,
        fix: 'curl -fsSL https://claude.ai/install.sh | bash',
      },
    ]);
  });

  test('too old: says the version it needs, and checks no login', async () => {
    fakeClaude('2.1.99 (Claude Code)', LOGGED_IN);
    const report = await environmentDoctor(home)();
    expect(checksOf(report, 'claude-version', 'claude-login')).toEqual([
      {
        id: 'claude-version',
        name: 'Claude Code version',
        state: 'blocking',
        message: `2.1.99, Stripbay needs ${CLAUDE_MINIMUM} or later`,
        fix: 'claude update',
      },
    ]);
  });

  test("logged out: Claude Code's own words, and the command that logs in", async () => {
    fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, 'Not logged in · Please run /login', 1);
    const [login] = checksOf(await environmentDoctor(home)(), 'claude-login');
    expect(login).toMatchObject({ state: 'blocking', fix: 'claude auth login' });
    expect(login?.message).toContain('Not logged in');
  });
});

describe('GitHub CLI', () => {
  beforeEach(() => fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, LOGGED_IN));

  test('logged in: says as whom', async () => {
    const gh = fakeGh(GH_LOGGED_IN);
    process.env.STRIPBAY_GH = gh.binary;
    const [check] = checksOf(await environmentDoctor(home)(), 'gh');
    expect(check).toMatchObject({ state: 'ok', message: 'logged in as octocat', fix: null });
    expect(gh.calls()).toEqual(['auth status']);
  });

  test('logged out, or missing: optional, unless the work of the owner is on GitHub', async () => {
    const ghChecks = async () => {
      const optional = checksOf(await environmentDoctor(home)(), 'gh');
      return [
        ...optional,
        ...checksOf(await environmentDoctor(home, undefined, async (forge) => forge === 'github')(), 'gh'),
      ];
    };
    process.env.STRIPBAY_GH = fakeGh(GH_LOGGED_OUT, 1).binary;
    expect(await ghChecks()).toMatchObject([
      { state: 'info', message: 'not logged in: optional, for pull requests on GitHub', fix: 'gh auth login' },
      { state: 'warning', message: 'not logged in: needed for pull requests on GitHub', fix: 'gh auth login' },
    ]);
    process.env.STRIPBAY_GH = join(tempDir(), 'gh');
    expect(await ghChecks()).toMatchObject([
      { state: 'info', fix: 'brew install gh' },
      { state: 'warning', fix: 'brew install gh' },
    ]);
  });

  test('needed by an app whose folder is on GitHub, or a pull request still open', async () => {
    const store = testStore();
    const checkout = repos().checkout;
    createApp(store, { key: 'notes', name: 'Notes', prefix: 'NOTES', paths: [tempDir()] });
    createApp(store, { key: 'lab', name: 'Lab', prefix: 'LAB', paths: [checkout] });
    expect(await worksOn(store, 'github')).toBe(false);

    const { id } = createTicket(store, { app: 'notes', title: 'Chart' }, USER);
    linkPr(store, id, 'https://github.com/acme/storm/pull/7', USER, nowIso());
    expect(await worksOn(store, 'github')).toBe(true);
    store.db.run("UPDATE pull_requests SET state = 'merged'");
    expect(await worksOn(store, 'github')).toBe(false);

    await onHost(checkout, 'https://github.com/acme/storm');
    expect(await worksOn(store, 'github')).toBe(true);
  });
});

describe('GitLab CLI', () => {
  beforeEach(() => fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, LOGGED_IN));

  test('says on which GitLab it is logged in, or what to run', async () => {
    const glabCheck = async (needed: boolean) =>
      checksOf(await environmentDoctor(home, undefined, async (forge) => needed && forge === 'gitlab')(), 'glab')[0];
    const hosts = ['gitlab.com', 'git.acme.dev'].map((host) => `${host}\n  ✓ Logged in to ${host} as ada (keyring)\n`);
    process.env.STRIPBAY_GLAB = fakeGh(hosts.join('')).binary;
    expect(await glabCheck(true)).toMatchObject({
      state: 'ok',
      message: 'logged in as ada on gitlab.com, ada on git.acme.dev',
    });
    process.env.STRIPBAY_GLAB = fakeGh('No GitLab instances have been authenticated with glab.', 1).binary;
    expect(await glabCheck(false)).toMatchObject({
      state: 'info',
      message: 'not logged in: optional, for merge requests on GitLab',
      fix: 'glab auth login',
    });
    process.env.STRIPBAY_GLAB = join(tempDir(), 'glab');
    expect(await glabCheck(true)).toMatchObject({ state: 'warning', fix: 'brew install glab' });
  });

  test('needed by an app whose folder is on a GitLab glab is logged in to, or a merge request still open', async () => {
    const store = testStore();
    const checkout = repos().checkout;
    createApp(store, { key: 'lab', name: 'Lab', prefix: 'LAB', paths: [checkout] });
    await onHost(checkout, 'https://gitlab.acme.dev/web/storm');
    expect(await worksOn(store, 'gitlab')).toBe(false);
    process.env.STRIPBAY_GLAB = fakeGh('a-token').binary;
    expect(await worksOn(store, 'gitlab')).toBe(true);
    expect(await worksOn(store, 'github')).toBe(false);

    process.env.STRIPBAY_GLAB = join(tempDir(), 'glab');
    const { id } = createTicket(store, { app: 'lab', title: 'Chart' }, USER);
    linkPr(store, id, 'https://gitlab.acme.dev/web/storm/-/merge_requests/7', USER, nowIso());
    expect(await worksOn(store, 'gitlab')).toBe(true);
    expect(await worksOn(store, 'github')).toBe(false);
  });
});

describe('the rest of the machine', () => {
  beforeEach(() => fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, LOGGED_IN));

  test("the skill: missing, then older than Stripbay's, then the same", async () => {
    const installed = join(process.env.CLAUDE_CONFIG_DIR!, 'skills/stripbay/SKILL.md');
    const [missing] = checksOf(await environmentDoctor(home)(), 'skill');
    expect(missing).toMatchObject({ state: 'warning', message: expect.stringMatching(/^not installed/) });
    expect(missing?.fix).toContain('ln -sfn');
    mkdirSync(dirname(installed), { recursive: true });
    writeFileSync(installed, 'an older skill');
    const [old] = checksOf(await environmentDoctor(home)(), 'skill');
    expect(old).toMatchObject({ state: 'warning', message: expect.stringMatching(/^out of date/) });
    expect(old?.fix).toEndWith(`skill/SKILL.md ${installed}`);
    copyFileSync(SKILL, installed);
    const [same] = checksOf(await environmentDoctor(home)(), 'skill');
    expect(same).toMatchObject({ state: 'ok', message: 'up to date', fix: null });
  });

  // What it says when not found depends on the HOME of the machine: see below.
  test('stripbay out of PATH: found in the shell of the owner, or not at all', async () => {
    process.env.PATH = tempDir();
    process.env.SHELL = fakeShell('/opt/stripbay/bin/stripbay');
    const [found] = checksOf(await environmentDoctor(home)(), 'stripbay-path');
    expect(found).toMatchObject({ state: 'ok', message: '/opt/stripbay/bin/stripbay' });
    process.env.SHELL = fakeShell('');
    const [lost] = checksOf(await environmentDoctor(home)(), 'stripbay-path');
    expect(lost).toMatchObject({ state: 'warning' });
  });
});

describe('stripbay doctor', () => {
  test('lists each check with its fix, and exits with 1 on a blocking problem', async () => {
    const env = cliEnv('2.1.99 (Claude Code)');
    const { code, stdout } = await runCli(home, ['doctor'], { env });
    expect(code).toBe(1);
    expect(stdout).toContain('blocking  Claude Code version');
    expect(stdout).toMatch(/\n {10,}fix: claude update\n/);
    expect(stdout).toContain('warning   Stripbay skill');
    expect(stdout.trim().split('\n').at(-1)).toBe('2 problems: Claude Code version, Stripbay skill');
  });

  test('exits with 0 when no problem blocks, gh missing included, and gives the report in JSON', async () => {
    const env = { ...cliEnv(`${CLAUDE_MINIMUM} (Claude)`), STRIPBAY_GH: join(tempDir(), 'gh') };
    const { code, stdout } = await runCli(home, ['doctor', '--json'], { env });
    expect(code).toBe(0);
    const report = JSON.parse(stdout) as DoctorReport;
    expect(report.checks.map((check) => check.id)).toEqual([
      'git',
      'claude',
      'claude-version',
      'claude-login',
      'gh',
      'glab',
      'skill',
      'stripbay-path',
      'service',
      'port',
      'browser',
      'ffmpeg',
    ]);
  });
});

// What Stripbay.app writes in the home folder of the machine: a HOME of the test's own, in a CLI of its own.
describe('where Stripbay.app puts things', () => {
  let machine: string;
  beforeEach(() => (machine = tempDir()));

  test('stripbay out of PATH: the folder to add once the app linked it there, the link to make before', async () => {
    const env = { ...cliEnv(`${CLAUDE_MINIMUM} (Claude)`), HOME: machine, PATH: '/usr/bin:/bin', SHELL: fakeShell('') };
    const [unlinked] = checksOf(await doctorOf(env), 'stripbay-path');
    expect(unlinked).toMatchObject({
      state: 'warning',
      fix: expect.stringMatching(/^ln -sf \S+ ~\/\.local\/bin\/stripbay$/),
    });
    mkdirSync(join(machine, '.local/bin'), { recursive: true });
    writeFileSync(join(machine, '.local/bin/stripbay'), '');
    const [outside] = checksOf(await doctorOf(env), 'stripbay-path');
    expect(outside).toMatchObject({
      state: 'warning',
      message: '~/.local/bin is not in PATH: agents call stripbay by name',
    });
    expect(outside?.fix).toContain('export PATH="$HOME/.local/bin:$PATH"');
  });

  async function doctorOf(env: Record<string, string>): Promise<DoctorReport> {
    return JSON.parse((await runCli(home, ['doctor', '--json'], { env })).stdout);
  }
});

// Stripbay.app of the home tells whether it opens at login: a fake one answers here.
describe('start at login', () => {
  test('as Stripbay.app tells it: off without it, on, waiting for approval, failing, or built before it could tell', async () => {
    fakeClaude(`${CLAUDE_MINIMUM} (Claude Code)`, LOGGED_IN);
    expect(await serviceCheckOf(home)).toMatchObject({
      state: 'info',
      message: 'the server does not start at login',
      fix: 'stripbay service install',
    });
    fakeStripbayApp(home, 'echo on');
    expect(await serviceCheckOf(home)).toMatchObject({
      state: 'ok',
      message: 'Stripbay.app starts the server at login',
    });
    fakeStripbayApp(home, 'echo approval');
    expect(await serviceCheckOf(home)).toMatchObject({
      state: 'warning',
      fix: 'open x-apple.systempreferences:com.apple.LoginItems-Settings.extension',
    });
    fakeStripbayApp(home, 'echo Operation not permitted >&2; exit 1');
    expect(await serviceCheckOf(home)).toMatchObject({
      state: 'warning',
      message: 'Stripbay.app could not tell whether it opens at login: Operation not permitted',
    });
    fakeStripbayApp(home, 'echo on', false);
    expect(await serviceCheckOf(home)).toMatchObject({
      state: 'info',
      message: 'Stripbay.app cannot tell, it is built from older sources',
    });
  });

  async function serviceCheckOf(home: string): Promise<DoctorCheck | undefined> {
    return checksOf(await environmentDoctor(home)(), 'service')[0];
  }
});

describe('the checks on the server', () => {
  test('checks at once, tells the pages when a check changed, and keeps the report through a failed check', async () => {
    const store = testStore();
    const reports: Array<DoctorReport | Error> = [
      report(SKILL_OLD),
      report(SKILL_OLD),
      new Error('no shell'),
      report(),
    ];
    let notified = 0;
    const changes: ChangeHub = { notify: () => notified++, subscribe: () => () => {}, stop: () => {} };
    const doctor = async () => {
      const next = reports.shift() ?? report();
      if (next instanceof Error) throw next;
      return next;
    };
    let runs = 0;
    const watch = watchDoctor(store, doctor, changes, () => runs++, 5);
    try {
      await until(() => runs >= 4);
      expect(watch.latest()?.checks).toEqual([]);
      expect(notified).toBe(2); // the first report, then the skill fixed
      const problems = listJournal(store, { problemsOnly: true, source: 'doctor', limit: 5 });
      expect(problems.map((entry) => [entry.title, entry.detail])).toEqual([
        ['Could not check the machine', 'no shell'],
      ]);
    } finally {
      watch.stop();
    }
  });

  test('serves the last report, checks again on demand, and lists its loop on the Journal page', async () => {
    let checks = 0;
    const server = startServer({
      store: testStore(),
      port: 0,
      doctor: async () => report(...(checks++ ? [] : [SKILL_OLD])),
    });
    try {
      await until(() => checks === 1);
      await Bun.sleep(10);
      expect(((await (await fetch(`${server.url}/api/doctor`)).json()) as DoctorReport).checks).toEqual([SKILL_OLD]);
      const journal = (await (await fetch(`${server.url}/api/journal`)).json()) as JournalPage;
      const loop = journal.loops.find((each) => each.name === 'Machine checks');
      expect(loop?.state).toBe('Stripbay skill: out of date');
      const again = await fetch(`${server.url}/api/doctor`, { method: 'POST' });
      expect(((await again.json()) as DoctorReport).checks).toEqual([]);
    } finally {
      await server.stop();
    }
    const off = startServer({ store: testStore(), port: 0 });
    try {
      expect(await (await fetch(`${off.url}/api/doctor`)).json()).toBeNull();
    } finally {
      await off.stop();
    }
  });
});

describe('the problems of a report', () => {
  test('blocking ones first, info ones never', () => {
    const checks = [SKILL_OLD, check('claude-login', 'blocking', 'Not logged in'), check('service', 'info', 'off')];
    const problems = problemsOf(report(...checks));
    expect(problems.map((each) => each.id)).toEqual(['claude-login', 'skill']);
    expect(problemsLine(problems)).toBe('2 problems: Claude Code login, Stripbay skill');
    expect(problemsLine([SKILL_OLD])).toBe('Stripbay skill: out of date');
    expect(doctorState(report())).toBe('Everything Stripbay needs is in place');
    expect(doctorState(null)).toBe('');
  });
});

const SKILL_OLD = check('skill', 'warning', 'out of date');

function check(id: DoctorCheckId, state: DoctorCheck['state'], message: string): DoctorCheck {
  const names: Partial<Record<DoctorCheckId, string>> = {
    skill: 'Stripbay skill',
    'claude-login': 'Claude Code login',
    service: 'Start at login',
  };
  return { id, name: names[id] ?? id, state, message, fix: null };
}

function report(...checks: DoctorCheck[]): DoctorReport {
  return { checks, checkedAt: '2026-11-27T10:00:00.000Z' };
}

function checksOf(report: DoctorReport, ...ids: DoctorCheckId[]): DoctorCheck[] {
  return report.checks.filter((check) => ids.includes(check.id));
}

// Claude Code answering `--version` with `version`, and the usage request with `output` (on stderr when it fails).
function fakeClaude(version: string, output: string, code = 0): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'version'), version);
  writeFileSync(join(dir, 'output'), output);
  writeFileSync(join(dir, 'code'), `${code}\n`);
  linkScript(join(dir, 'claude'), CLAUDE);
  process.env.STRIPBAY_CLAUDE = join(dir, 'claude');
  return join(dir, 'claude');
}

// A shell whose `command -v` prints `found`, or fails when it is empty.
function fakeShell(found: string): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'found'), found);
  linkScript(join(dir, 'shell'), SHELL);
  return join(dir, 'shell');
}

// The CLI finds a stripbay command in PATH, as on the owner's machine.
function cliEnv(version: string): Record<string, string> {
  const commands = tempDir();
  writeFileSync(join(commands, 'stripbay'), '', { mode: 0o755 });
  return {
    STRIPBAY_CLAUDE: fakeClaude(version, LOGGED_IN),
    STRIPBAY_GH: fakeGh(GH_LOGGED_IN).binary,
    PATH: `${commands}:${process.env.PATH ?? ''}`,
  };
}

const CLAUDE = `#!/bin/sh
dir="\${0%/*}"
if [ "$1" = --version ]; then cat "$dir/version"; exit 0; fi
cat > /dev/null
read -r code < "$dir/code"
if [ "$code" = 0 ]; then cat "$dir/output"; else cat "$dir/output" >&2; fi
exit "$code"
`;
const SHELL = `#!/bin/sh
read -r found < "\${0%/*}/found"
[ -n "$found" ] && echo "$found"
`;
