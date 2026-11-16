import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { ApiError } from '../web/src/lib/api-error';
import {
  attempt,
  dismissToast,
  holdToasts,
  releaseToasts,
  showTicketToast,
  showToast,
  toasts,
} from '../web/src/composables/toast';

describe('toasts', () => {
  beforeEach(() => jest.useFakeTimers());

  afterEach(() => {
    releaseToasts();
    for (const toast of toasts.value) dismissToast(toast.id);
    jest.useRealTimers();
  });

  test('a toast about a ticket already showing updates it in place and starts its time again', () => {
    showTicketToast('STOIC-8', 'added');
    showToast('Nothing was heard');
    const [added] = toasts.value;
    jest.advanceTimersByTime(4000);
    showTicketToast('STOIC-8', 'agent launched');
    expect(toasts.value.map((t) => [t.ticketId, t.message])).toEqual([
      ['STOIC-8', 'agent launched'],
      [undefined, 'Nothing was heard'],
    ]);
    expect(toasts.value[0]?.id).toBe(added?.id ?? -1);
    expect(toasts.value[0]?.to).toBe('/t/STOIC-8');
    jest.advanceTimersByTime(4000);
    expect(toasts.value.map((t) => t.message)).toEqual(['agent launched']);
  });

  test('a failure told in full in the journal opens its entry, any other failure opens nothing', async () => {
    await attempt(() => Promise.reject(new ApiError('Agent not launched on STOIC-8', 502, 2290)));
    await attempt(() => Promise.reject(new ApiError('Internal error', 500, null)));
    await attempt(() => Promise.reject(new ApiError('STOIC-8 is held', 409)));
    expect(toasts.value.map((t) => [t.message, t.tone, t.to])).toEqual([
      ['Agent not launched on STOIC-8', 'error', '/journal#2290'],
      ['Internal error', 'error', '/journal'],
      ['STOIC-8 is held', 'error', undefined],
    ]);
  });

  test('held toasts stay, and get the time they had left once released', () => {
    showToast('Agent stopped');
    jest.advanceTimersByTime(3000);
    holdToasts();
    jest.advanceTimersByTime(60_000);
    expect(toasts.value).toHaveLength(1);
    releaseToasts();
    jest.advanceTimersByTime(1999);
    expect(toasts.value).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(toasts.value).toHaveLength(0);
  });

  test('an error stays longer than the rest', () => {
    showToast('Could not copy: the browser refused clipboard access.', 'error');
    showToast('Nothing was heard');
    jest.advanceTimersByTime(5000);
    expect(toasts.value.map((t) => t.tone)).toEqual(['error']);
  });
});
