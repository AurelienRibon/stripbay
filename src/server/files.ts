import type { BunFile, BunRequest } from 'bun';
import { artifactMime, ticketArtifactsDir } from '../core/artifacts';
import { revealArtifact } from '../core/finder';
import { guarded, json, numericId, rejectForeign, type StripbayServer, type ServerContext } from './http';
import { thumbnailOf } from './thumbnails';
import { inside } from './web-ui';

// Artifacts can be HTML or SVG written by an agent: sandboxing gives them an opaque origin, so they cannot
// call the API even when opened directly. PDFs are left out because browsers refuse to render them sandboxed.
const ARTIFACT_CSP = { 'Content-Security-Policy': 'sandbox allow-scripts allow-popups' };

// A file Stripbay stored under a name it gave (`<eventId>-<name>`), and the files of a folder attached as it was.
const STORED_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

type ArtifactRequest = BunRequest<'/artifacts/:ticketId/*'>;
type RevealRequest = BunRequest<'/api/artifacts/:id/reveal'>;

export function artifactRoutes(ctx: ServerContext) {
  const serveArtifact = guarded(ctx, async (req: ArtifactRequest) => {
    const { ticketId } = req.params;
    const file = storedPath(req, STORED_NAME);
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(ticketId) || file === null) return json({ error: 'Not found' }, 404);
    return storedFile(req, inside(ticketArtifactsDir(ctx.store.home, ticketId), file), file.includes('/'));
  });
  // Shows the file in the Finder of this machine, to hand it over from there.
  const reveal = guarded(
    ctx,
    async (req: RevealRequest) => {
      await revealArtifact(ctx.store, ctx.finder, numericId(req.params.id));
      return json({ ok: true });
    },
    { writes: false },
  );
  return {
    '/artifacts/:ticketId/*': { GET: serveArtifact, HEAD: serveArtifact },
    '/api/artifacts/:id/reveal': { POST: reveal },
  };
}

// A file an agent or the owner gave, served so that it cannot call the API. 404 without a path, or a file there.
// A file of a folder keeps its own type, which the page that loads it needs (a script, a style sheet): only a file
// opened by itself shows any text as plain text. `?thumbnail` asks for what a thumbnail shows (thumbnails.ts).
export async function storedFile(req: Request, path: string | null, ofFolder = false): Promise<Response> {
  if (!path || !(await Bun.file(path).exists())) return json({ error: 'Not found' }, 404);
  const type = ofFolder ? Bun.file(path).type : artifactMime(path);
  const sandbox = type.startsWith('application/pdf') ? {} : ARTIFACT_CSP;
  const thumbnail = !ofFolder && new URL(req.url).searchParams.has('thumbnail');
  const served = thumbnail ? await thumbnailOf(path) : path;
  return fileResponse(req, Bun.file(served), { 'Content-Type': type, ...sandbox });
}

// The path below /<root>/<owner>/ of a stored file: a name Stripbay gave, then the path in its folder when it was
// attached as one. Null when malformed.
export function storedPath(req: Request, storedName: RegExp): string | null {
  const parts = new URL(req.url).pathname.split('/').slice(3).map(safeDecode);
  const [entry, ...inner] = parts;
  if (!entry || !storedName.test(entry)) return null;
  const valid = inner.every((part) => part && part !== '.' && part !== '..' && !part.includes('/'));
  return valid ? parts.join('/') : null;
}

// Everything that is not a route: the built web UI, with SPA fallback to index.html.
export async function serveStatic(ctx: ServerContext, req: Request, server: StripbayServer): Promise<Response> {
  const rejection = rejectForeign(req, server.port);
  if (rejection) return rejection;
  const { pathname } = new URL(req.url);
  if (['/api/', '/artifacts/', '/pins/'].some((root) => pathname.startsWith(root)))
    return json({ error: 'Not found' }, 404);
  const index = ctx.web.file('index.html');
  if (!index || !(await index.exists())) return new Response(PLACEHOLDER, { headers: { 'Content-Type': 'text/html' } });
  const relative = safeDecode(pathname.slice(1));
  if (relative === null) return json({ error: 'Not found' }, 404);
  const asset = ctx.web.file(relative);
  if (asset && (await asset.exists())) return fileResponse(req, asset, {});
  return new Response(index);
}

// Serves a file with single-range support, which video seeking needs.
function fileResponse(req: Request, file: BunFile, headers: Record<string, string>): Response {
  const base = { 'Content-Type': file.type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', ...headers };
  const range = parseRange(req.headers.get('range'), file.size);
  if (range === null) return new Response(file, { headers: base });
  if (range === 'invalid') {
    return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${file.size}` } });
  }
  return new Response(file.slice(range.start, range.end + 1), {
    status: 206,
    headers: { ...base, 'Content-Range': `bytes ${range.start}-${range.end}/${file.size}` },
  });
}

// `bytes=start-end`, `bytes=start-` or `bytes=-suffix`. Multiple ranges are served as the full file.
function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, from = '', to = ''] = match;
  if (!from && !to) return 'invalid';
  const start = from ? Number(from) : Math.max(size - Number(to), 0);
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start > end || start >= size ? 'invalid' : { start, end };
}

// The decoded path, or null when it is malformed or holds a NUL byte (which file APIs reject).
function safeDecode(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return decoded.includes('\0') ? null : decoded;
  } catch {
    return null;
  }
}

const PLACEHOLDER = `<!doctype html>
<html><head><meta charset="utf-8"><title>Stripbay</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
<h1>Stripbay</h1>
<p>The API is running. The web UI is not built yet (<code>web/dist</code> is missing).</p>
<p>Try <a href="/api/apps">/api/apps</a> or <a href="/api/tickets?open=1">/api/tickets?open=1</a>.</p>
</body></html>
`;
