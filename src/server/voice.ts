import { listApps } from '../core/apps';
import type { Store } from '../core/db';
import { StripbayError } from '../core/errors';
import { updateVoiceSettings, voiceKeywords, voiceSettings } from '../core/voice';
import { guarded, json, type ServerContext } from './http';
import { parseRecording, parseVoicePatch } from './input';

// Voice dictation: its settings, and the recordings the browser sends to be written down. The API keys stay
// on the server, which makes the call itself.
export function voiceRoutes(ctx: ServerContext) {
  return {
    '/api/settings/voice': {
      GET: guarded(ctx, () => json(voiceSettings(ctx.store.home))),
      PATCH: guarded(ctx, async (req) => json(updateVoiceSettings(ctx.store.home, parseVoicePatch(await req.json())))),
    },
    '/api/transcriptions': {
      POST: guarded(ctx, async (req) => json({ text: await transcribe(ctx, await parseRecording(req)) }), {
        writes: false,
      }),
    },
  };
}

function transcribe(ctx: ServerContext, audio: File): Promise<string> {
  if (!ctx.transcriber) throw new StripbayError('invalid', 'Voice dictation is off on this server');
  return ctx.transcriber(audio, vocabulary(ctx.store));
}

// The owner's keywords, then the names of the apps and of their tags: what the owner talks about, and what a
// transcription would misspell. The keywords come first, so a provider that takes only so many keeps them.
function vocabulary(store: Store): string[] {
  const names = listApps(store).flatMap((app) => [app.name, ...app.tags.map((tag) => tag.name)]);
  return [...new Set([...voiceKeywords(store.home), ...names])];
}
