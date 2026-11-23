// Rules about attached files that need no database: shared by the server and the web UI.

// The types every browser shows in a tab by itself. Other text is served as plain text (artifactMime).
const SHOWN_IN_TAB = /^(image|audio|video)\/|^text\/(plain|html)\b|^application\/(pdf|json)\b/;

export const PLAIN_TEXT = 'text/plain;charset=utf-8';

// Whether a stored file opens in a browser tab, rather than being downloaded.
export function opensInTab(mime: string | null): boolean {
  return mime !== null && SHOWN_IN_TAB.test(mime);
}
