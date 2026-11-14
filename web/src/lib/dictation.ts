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
