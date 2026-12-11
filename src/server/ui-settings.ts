import { pageBoot, setUiSettings, uiSettings } from '../core/ui-settings';
import { guarded, json, type ServerContext } from './http';
import { parseUiSettingsPatch } from './input';

// What the pages remember of the owner: the theme, private apps hidden or not, the agent launched last. Every page
// open takes a change.
export function uiSettingsRoutes(ctx: ServerContext) {
  return {
    '/api/settings/ui': {
      GET: guarded(ctx, () => json(uiSettings(ctx.store.home))),
      PATCH: guarded(ctx, async (req) => json(setUiSettings(ctx.store.home, parseUiSettingsPatch(await req.json())))),
    },
    // A script in the head of the page, run before the page draws: it opens in its theme and its color, with
    // nothing to read from the browser.
    '/api/boot.js': {
      GET: guarded(ctx, () => script(`window.stripbayBoot = ${inScript(pageBoot(ctx.store.home))};`)),
    },
  };
}

function script(source: string): Response {
  return new Response(source, {
    headers: { 'Content-Type': 'text/javascript;charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// JSON that no text inside can take out of its script.
function inScript(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}
