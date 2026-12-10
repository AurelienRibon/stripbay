import { REPO_URL } from '../desktop/product';

// The notes of a version: its section of CHANGELOG.md, written by hand in the pull request that bumps package.json.
// They go on its GitHub release, and into the window Sparkle shows before it installs the version. GitHub breaks the
// line at each newline of a release: Prettier keeps CHANGELOG.md to one line per paragraph and item (.prettierrc).

export const CHANGELOG = 'CHANGELOG.md';

export interface ReleaseNotes {
  markdown: string; // the body of the release on GitHub
  html: string; // what Sparkle shows before it installs the version
}

// `changelog`: the text of CHANGELOG.md, a "## 1.2.3" heading per version. Null when the version has no notes there.
export function releaseNotes(changelog: string, version: string): ReleaseNotes | null {
  const section = sectionOf(changelog, version);
  if (!section) return null;
  return { markdown: `${section}\n`, html: Bun.markdown.html(linkPullRequests(section)) };
}

// The lines under "## <version>", up to the next heading of a version.
function sectionOf(changelog: string, version: string): string | null {
  const lines = changelog.split('\n');
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^## /.test(line));
  const section = lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
  return section.trim() || null;
}

// GitHub links "#280" in a release by itself, Sparkle's window does not.
function linkPullRequests(markdown: string): string {
  return markdown.replace(/(^|[\s(])#(\d+)\b/g, (_, before: string, pr: string) => {
    return `${before}[#${pr}](${REPO_URL}/pull/${pr})`;
  });
}
