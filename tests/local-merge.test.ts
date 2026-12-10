import { describe, expect, test } from 'bun:test';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFLICT } from '../src/core/pr-rules';
import { squashLocally } from '../src/git/local-merge';
import { commitAsync, gitAsync, repos } from './repos';

const BRANCH = 'storm-1-chart';
const MESSAGE = { subject: 'Keep the chart points (STORM-1)', body: 'The points were dropped on `tabChange`.' };

// A checkout on main, and a branch of work with a commit of its own, cut from main.
async function workOnBranch(files: Record<string, string> = { 'chart.ts': 'points' }) {
  const checkout = realpathSync(repos().checkout);
  const base = await gitAsync(checkout, 'rev-parse', 'main');
  await gitAsync(checkout, 'checkout', '--quiet', '-b', BRANCH);
  const head = await commitAsync(checkout, files);
  await gitAsync(checkout, 'checkout', '--quiet', 'main');
  return { checkout, base, head };
}

describe.concurrent('local merge', () => {
  test('squashes the branch into main, whose checkout fast-forwards to it, signed like the work', async () => {
    const { checkout, base, head } = await workOnBranch();
    const merged = await squashLocally(checkout, BRANCH, 'main', MESSAGE);
    const main = await gitAsync(checkout, 'rev-parse', 'main');
    expect(merged).toEqual({ merged: true, commit: main, head });
    expect(await gitAsync(checkout, 'log', '-1', '--format=%P%n%an <%ae>%n%B', 'main')).toBe(
      `${base}\nTest <test@example.com>\n${MESSAGE.subject}\n\n${MESSAGE.body}`,
    );
    expect(readFileSync(join(checkout, 'chart.ts'), 'utf8')).toBe('points');
    expect(await gitAsync(checkout, 'status', '--porcelain')).toBe('');
  });

  test('leaves main and its checkout as they are on a conflict', async () => {
    const { checkout } = await workOnBranch({ 'README.md': 'from the branch' });
    const main = await commitAsync(checkout, { 'README.md': 'from main' });
    expect(await squashLocally(checkout, BRANCH, 'main', MESSAGE)).toEqual({ merged: false, why: CONFLICT });
    expect(await gitAsync(checkout, 'rev-parse', 'main')).toBe(main);
    expect(await gitAsync(checkout, 'status', '--porcelain')).toBe('');
  });

  test('keeps the changes made by hand in the checkout, and refuses to overwrite one', async () => {
    const { checkout, base } = await workOnBranch({ 'chart.ts': 'points', 'README.md': 'from the branch' });
    writeFileSync(join(checkout, 'README.md'), 'edited by hand');
    const refused = await squashLocally(checkout, BRANCH, 'main', MESSAGE);
    expect(refused).toEqual({
      merged: false,
      why: `files changed by hand in ${checkout} would be overwritten: README.md`,
    });
    expect(await gitAsync(checkout, 'rev-parse', 'main')).toBe(base);
    expect(readFileSync(join(checkout, 'README.md'), 'utf8')).toBe('edited by hand');

    await gitAsync(checkout, 'checkout', '--quiet', 'README.md');
    writeFileSync(join(checkout, 'package.json'), 'edited by hand');
    expect((await squashLocally(checkout, BRANCH, 'main', MESSAGE)).merged).toBe(true);
    expect(readFileSync(join(checkout, 'package.json'), 'utf8')).toBe('edited by hand');
    expect(readFileSync(join(checkout, 'chart.ts'), 'utf8')).toBe('points');
  });

  test('moves main alone when no checkout has it', async () => {
    const { checkout, base } = await workOnBranch();
    await gitAsync(checkout, 'checkout', '--quiet', '--detach');
    const merged = await squashLocally(checkout, BRANCH, 'main', MESSAGE);
    expect(merged.merged).toBe(true);
    expect(await gitAsync(checkout, 'rev-parse', 'main^')).toBe(base);
    expect(await gitAsync(checkout, 'rev-parse', 'HEAD')).toBe(base);
  });

  test('makes no commit when main has the work already', async () => {
    const { checkout, head } = await workOnBranch();
    await squashLocally(checkout, BRANCH, 'main', MESSAGE);
    const main = await gitAsync(checkout, 'rev-parse', 'main');
    expect(await squashLocally(checkout, BRANCH, 'main', MESSAGE)).toEqual({ merged: true, commit: null, head });
    expect(await gitAsync(checkout, 'rev-parse', 'main')).toBe(main);
  });

  test('says when the branch is gone', async () => {
    const { checkout } = await workOnBranch();
    await gitAsync(checkout, 'branch', '--quiet', '-D', BRANCH);
    expect(await squashLocally(checkout, BRANCH, 'main', MESSAGE)).toEqual({
      merged: false,
      why: `the branch ${BRANCH} is gone`,
    });
  });
});
