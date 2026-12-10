import { stripbayPort } from '../core/config';
import { StripbayError } from '../core/errors';
import { isRecord } from '../core/validate';
import { isUp } from './server';

// What the CLI asks of the server, which alone runs the agents: launch one, wake one.

// `does`: what the caller needs it for ("launches agents"), for the error.
export async function checkServerUp(does: string): Promise<void> {
  if (await isUp()) return;
  throw new StripbayError('conflict', `The Stripbay server, which ${does}, does not answer on ${stripbayPort()}`);
}

// Null once the server did it, else why not.
export async function postToServer(path: string, body: unknown, timeoutMs: number): Promise<string | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${stripbayPort()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return null;
    const answer: unknown = await response.json().catch(() => null);
    return errorOf(answer) ?? `the server answered ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function errorOf(body: unknown): string | null {
  return isRecord(body) && typeof body.error === 'string' ? body.error : null;
}
