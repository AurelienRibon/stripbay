import type { BunRequest } from 'bun';
import { getApp } from '../core/apps';
import { revealPin } from '../core/finder';
import { appPins, pinArtifact, pinsDir, renamePin, unpin } from '../core/pins';
import { storedFile, storedPath } from './files';
import { guarded, json, numericId, type ServerContext } from './http';
import { parsePinTitle } from './input';
import { inside } from './web-ui';

type AppPinsRequest = BunRequest<'/api/apps/:key/pins'>;
type ArtifactPinRequest = BunRequest<'/api/artifacts/:id/pin'>;
type PinRequest = BunRequest<'/api/pins/:id'>;
type PinFileRequest = BunRequest<'/pins/:app/*'>;
type PinRevealRequest = BunRequest<'/api/pins/:id/reveal'>;

// The artifacts the owner keeps on the page of an app (core/pins.ts), and their copies, served like artifacts.
export function pinRoutes(ctx: ServerContext) {
  const { store } = ctx;
  const servePin = guarded(ctx, async (req: PinFileRequest) => {
    const { app } = req.params;
    const file = storedPath(req, /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/);
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(app) || file === null) return json({ error: 'Not found' }, 404);
    return storedFile(req, inside(pinsDir(store.home, app), file), file.includes('/'));
  });
  return {
    '/api/apps/:key/pins': {
      GET: guarded(ctx, (req: AppPinsRequest) => json(appPins(store, getApp(store, req.params.key).key))),
    },
    '/api/artifacts/:id/pin': {
      POST: guarded(ctx, (req: ArtifactPinRequest) => json(pinArtifact(store, numericId(req.params.id)), 201)),
    },
    '/api/pins/:id': {
      PATCH: guarded(ctx, async (req: PinRequest) =>
        json(renamePin(store, numericId(req.params.id), parsePinTitle(await req.json()))),
      ),
      DELETE: guarded(ctx, (req: PinRequest) => {
        unpin(store, numericId(req.params.id));
        return json({ ok: true });
      }),
    },
    // Shows the copy in the Finder of this machine, to hand it over from there.
    '/api/pins/:id/reveal': {
      POST: guarded(
        ctx,
        async (req: PinRevealRequest) => {
          await revealPin(store, ctx.finder, numericId(req.params.id));
          return json({ ok: true });
        },
        { writes: false },
      ),
    },
    '/pins/:app/*': { GET: servePin, HEAD: servePin },
  };
}
