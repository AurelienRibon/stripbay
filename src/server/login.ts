import { StripbayError } from '../core/errors';
import type { LoginSettings } from '../core/types';
import { installedApp } from '../desktop/app';
import { loginState, setOpenAtLogin } from '../desktop/login';
import { guarded, json, type ServerContext } from './http';
import { parseLoginPatch } from './input';

// The Open at login switch of Settings: the Stripbay.app of this home adds itself to Login Items, or leaves them. The
// checks of the machine follow at once.
export function loginRoutes(ctx: ServerContext) {
  return {
    '/api/settings/login': {
      GET: guarded(ctx, async () => json(await loginSettings(ctx.store.home))),
      PATCH: guarded(ctx, async (req) => {
        const { on } = parseLoginPatch(await req.json());
        const app = installedApp(ctx.store.home);
        if (!app) throw new StripbayError('conflict', 'This machine has no Stripbay.app to open at login');
        const settings: LoginSettings = { state: await setOpenAtLogin(app, on) };
        void ctx.doctor?.check();
        return json(settings);
      }),
    },
  };
}

async function loginSettings(home: string): Promise<LoginSettings> {
  const app = installedApp(home);
  return { state: app ? await loginState(app) : null };
}
