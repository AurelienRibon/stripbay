import type { BunRequest } from 'bun';
import { HELPERS } from '../core/helper-rules';
import { helperSetups, setHelperSetup } from '../core/helpers';
import { parseEnum } from '../core/validate';
import { guarded, json, type ServerContext } from './http';
import { parseHelperSetup } from './input';

// The model and the effort of each helper (core/helper-rules.ts), set in Settings: the next question of a helper
// runs on what was set.
export function helperRoutes(ctx: ServerContext) {
  return {
    '/api/settings/helpers': {
      GET: guarded(ctx, () => json(helperSetups(ctx.store.home))),
    },
    '/api/settings/helpers/:helper': {
      PUT: guarded(ctx, async (req: BunRequest<'/api/settings/helpers/:helper'>) => {
        const helper = parseEnum(req.params.helper, HELPERS, 'helper');
        return json(setHelperSetup(ctx.store.home, helper, parseHelperSetup(await req.json())));
      }),
    },
  };
}
