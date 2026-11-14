// A field's text once the dictation took the place of its selection, a space apart from the words around it,
// and the caret, right after it.
export function withDictation(
  value: string,
  start: number,
  end: number,
  spoken: string,
): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = /^[\p{L}\p{N}]/u.test(after) ? ' ' : '';
  const written = `${before}${lead}${spoken}`;
  return { value: `${written}${trail}${after}`, caret: written.length };
}

// The name a recording goes by: Mistral and OpenAI take its extension for the format, so it must say what the browser
// recorded (webm in Chrome, mp4 in Safari).
export function recordingName(mimeType: string): string {
  const container = mimeType.split(';')[0]?.trim() ?? '';
  return `dictation.${EXTENSIONS[container] ?? 'webm'}`;
}

const EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};
