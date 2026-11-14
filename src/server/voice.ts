import { DocketError } from '../core/errors';
import { updateVoiceSettings, voiceSettings } from '../core/voice';
import { guarded, json, type ServerContext } from './http';
import { parseRecording, parseVoicePatch } from './input';

// Voice dictation: its settings, and the recordings the browser sends to be written down. The Mistral key stays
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
  if (!ctx.transcriber) throw new DocketError('invalid', 'Voice dictation is off on this server');
  return ctx.transcriber(audio);
}
