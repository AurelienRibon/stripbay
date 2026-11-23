import type { BunFile, BunRequest } from 'bun';
import { resolve, sep } from 'node:path';
import { artifactMime, ticketArtifactsDir } from '../core/artifacts';
import { guarded, json, rejectForeign, type DocketServer, type ServerContext } from './http';

// Artifacts can be HTML or SVG written by an agent: sandboxing gives them an opaque origin, so they cannot
// call the API even when opened directly. PDFs are left out because browsers refuse to render them sandboxed.
const ARTIFACT_CSP = { 'Content-Security-Policy': 'sandbox allow-scripts allow-popups' };

type ArtifactRequest = BunRequest<'/artifacts/:ticketId/:file'>;

export function artifactRoutes(ctx: ServerContext) {
  const serveArtifact = guarded(ctx, async (req: ArtifactRequest) => {
    const { ticketId, file } = req.params;
    if (!/^[A-Z][A-Z0-9]*-\d+$/.test(ticketId) || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file)) {
      return json({ error: 'Not found' }, 404);
    }
    const path = inside(ticketArtifactsDir(ctx.store.home, ticketId), file);
    if (!path || !(await Bun.file(path).exists())) return json({ error: 'Not found' }, 404);
    const type = artifactMime(path);
    const sandbox = type.startsWith('application/pdf') ? {} : ARTIFACT_CSP;
    return fileResponse(req, Bun.file(path), { 'Content-Type': type, ...sandbox });
  });
  return { '/artifacts/:ticketId/:file': { GET: serveArtifact, HEAD: serveArtifact } };
}

// Everything that is not a route: the built web UI, with SPA fallback to index.html.
export async function serveStatic(ctx: ServerContext, req: Request, server: DocketServer): Promise<Response> {
  const rejection = rejectForeign(req, server.port);
  if (rejection) return rejection;
  const { pathname } = new URL(req.url);
  if (pathname.startsWith('/api/') || pathname.startsWith('/artifacts/')) return json({ error: 'Not found' }, 404);
  const index = Bun.file(resolve(ctx.webDist, 'index.html'));
  if (!(await index.exists())) return new Response(PLACEHOLDER, { headers: { 'Content-Type': 'text/html' } });
  const relative = safeDecode(pathname.slice(1));
  if (relative === null) return json({ error: 'Not found' }, 404);
  const path = inside(ctx.webDist, relative);
  const asset = path ? Bun.file(path) : null;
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

// The absolute path of `relative` under `root`, or null when it would escape it.
function inside(root: string, relative: string | null): string | null {
  if (relative === null) return null;
  const base = resolve(root);
  const path = resolve(base, relative);
  return path.startsWith(base + sep) ? path : null;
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
<html><head><meta charset="utf-8"><title>Docket</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
<h1>Docket</h1>
<p>The API is running. The web UI is not built yet (<code>web/dist</code> is missing).</p>
<p>Try <a href="/api/apps">/api/apps</a> or <a href="/api/tickets?open=1">/api/tickets?open=1</a>.</p>
</body></html>
`;
