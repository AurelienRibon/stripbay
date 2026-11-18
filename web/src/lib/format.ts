// French typography for text that wraps: the space before ! ? ; : » and the one after « become
// non-breaking, so the mark never starts a line on its own.
export function injectNonBreakingSpaces(text: string): string {
  return text.replace(/ ([!?;:»])/g, ' $1').replace(/« /g, '« ');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// "850", "52k", "1.2M": a count of tokens at a glance.
export function formatTokens(tokens: number): string {
  if (tokens < 1000) return `${tokens}`;
  if (tokens < 999_500) return `${Math.round(tokens / 1000)}k`;
  return `${(tokens / 1_000_000).toFixed(1)}M`;
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// "github.com/owner/repo/pull/42": an external URL without its scheme.
export function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${hostname(url)}${parsed.pathname.replace(/\/$/, '')}`;
  } catch {
    return url;
  }
}

// Last segment of a path: the project folder of a session's cwd.
export function baseName(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() || path;
}

// Shortens the home directory to ~ in paths shown to the user.
export function tildePath(path: string): string {
  return path.replace(/^\/Users\/[^/]+/, '~');
}

// The end of a long path, where the project or the worktree is named: "…/worktrees/dock-7".
export function pathTail(path: string, segments = 2): string {
  const short = tildePath(path);
  const parts = short.split('/').filter(Boolean);
  return parts.length <= segments + 1 ? short : `…/${parts.slice(-segments).join('/')}`;
}
