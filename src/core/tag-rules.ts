import type { AppTag, TagEdit } from './types';

// Rules about tags that need no database: shared by the server, the CLI and the web UI.

// Each one far from the next: the first tags of an app never look alike.
export const TAG_COLORS = [
  '#0284c7',
  '#16a34a',
  '#ea580c',
  '#9333ea',
  '#ca8a04',
  '#db2777',
  '#0d9488',
  '#4f46e5',
  '#dc2626',
  '#65a30d',
] as const;

// The tags named, in that order. A tag the app had keeps its color, a new one takes the color its siblings use
// least, the first of the palette on a tie: a tag never changes color, and siblings differ while there are colors.
export function colorTags(names: string[], current: AppTag[]): AppTag[] {
  const known = new Map(current.map((tag) => [tag.name, tag.color]));
  const used = names.flatMap((name) => known.get(name) ?? []);
  return names.map((name) => {
    const color = known.get(name) ?? leastUsed(used);
    if (!known.has(name)) used.push(color);
    return { name, color };
  });
}

// The new tag list of an app, and what its tickets go through: tags renamed (former name → new one) and removed.
export interface Retag {
  tags: AppTag[];
  renamed: Map<string, string>;
  removed: Set<string>;
}

// A renamed tag keeps the color of its former name.
export function retagApp(current: AppTag[], edits: TagEdit[]): Retag {
  const renamed = new Map<string, string>();
  for (const edit of edits) {
    const [from] = tagNames([edit.from ?? '']);
    const [name] = tagNames([edit.name]);
    if (from && name && from !== name && current.some((tag) => tag.name === from)) renamed.set(from, name);
  }
  const carried = current.map((tag) => ({ name: renamed.get(tag.name) ?? tag.name, color: tag.color }));
  const tags = colorTags(tagNames(edits.map((edit) => edit.name)), carried);
  const kept = new Set(tags.map((tag) => tag.name));
  const removed = new Set(current.map((tag) => tag.name).filter((name) => !kept.has(renamed.get(name) ?? name)));
  return { tags, renamed, removed };
}

// Trimmed, lowercase, each once: "UI" and "ui" are the same tag.
export function tagNames(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))];
}

// The tags named that the app has, in its order: tickets with the same tags show them the same way.
export function inAppOrder(names: string[], appTags: AppTag[]): string[] {
  return appTags.map((tag) => tag.name).filter((name) => names.includes(name));
}

// Timeline title of a tag change, parsed back by the web UI: "Tags: none → health, live".
export function tagChangeTitle(before: string[], after: string[]): string {
  return `${TAG_CHANGE_PREFIX}${tagList(before)} → ${tagList(after)}`;
}

export function parseTagChange(title: string): { before: string[]; after: string[] } | null {
  if (!title.startsWith(TAG_CHANGE_PREFIX)) return null;
  const [before, after, ...rest] = title.slice(TAG_CHANGE_PREFIX.length).split(' → ');
  if (before === undefined || after === undefined || rest.length) return null;
  return { before: parseTagList(before), after: parseTagList(after) };
}

const TAG_CHANGE_PREFIX = 'Tags: ';
const NONE = 'none';

function leastUsed(used: string[]): string {
  const uses = (color: string) => used.filter((other) => other === color).length;
  return TAG_COLORS.reduce<string>((best, color) => (uses(color) < uses(best) ? color : best), TAG_COLORS[0]);
}

function tagList(names: string[]): string {
  return names.length ? names.join(', ') : NONE;
}

function parseTagList(text: string): string[] {
  return text === NONE ? [] : text.split(', ');
}
