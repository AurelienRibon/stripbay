import { PRODUCT_NAME, REPO_URL } from '../desktop/product';

// The notes of a version, from the titles of the pull requests merged since the previous one: each lands on main as one
// commit under its title, "feat: …" or "fix: …" then its number. Chores stay out: nobody sees them.

export interface ReleaseNotes {
  markdown: string; // the body of the release on GitHub
  html: string; // what Sparkle shows before it installs the version
}

const SECTIONS = [
  { kind: 'feat', title: 'Features' },
  { kind: 'fix', title: 'Fixes' },
];

// `subjects`: the commits since the previous version, null for the first version.
export function releaseNotes(subjects: string[] | null): ReleaseNotes {
  if (!subjects) return paragraph(`The first release of ${PRODUCT_NAME}.`);
  const changes = subjects.flatMap((subject) => changeOf(subject) ?? []);
  const sections = SECTIONS.map(({ kind, title }) => ({
    title,
    changes: changes.filter((change) => change.kind === kind),
  })).filter((section) => section.changes.length > 0);
  if (sections.length === 0) return paragraph('Maintenance only: nothing you would notice.');
  return {
    markdown: sections.map((section) => markdownSection(section.title, section.changes)).join('\n\n') + '\n',
    html: sections.map((section) => htmlSection(section.title, section.changes)).join('\n') + '\n',
  };
}

interface Change {
  kind: string;
  title: string;
  pr: string | null;
}

// "feat: rebuild the app at each merge (#259)", a scope or a "!" allowed after the kind.
function changeOf(subject: string): Change | null {
  const match = /^(\w+)(?:\([^)]*\))?!?: (.+?)(?: \(#(\d+)\))?$/.exec(subject.trim());
  if (!match) return null;
  const [, kind = '', title = '', pr] = match;
  return { kind, title: title.charAt(0).toUpperCase() + title.slice(1), pr: pr ?? null };
}

function markdownSection(title: string, changes: Change[]): string {
  const lines = changes.map((change) => `- ${change.title}${change.pr ? ` (#${change.pr})` : ''}`);
  return `## ${title}\n\n${lines.join('\n')}`;
}

function htmlSection(title: string, changes: Change[]): string {
  const items = changes.map((change) => {
    const link = change.pr ? ` (<a href="${REPO_URL}/pull/${change.pr}">#${change.pr}</a>)` : '';
    return `<li>${escapeHtml(change.title)}${link}</li>`;
  });
  return `<h2>${title}</h2>\n<ul>\n${items.join('\n')}\n</ul>`;
}

function paragraph(text: string): ReleaseNotes {
  return { markdown: `${text}\n`, html: `<p>${escapeHtml(text)}</p>\n` };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
