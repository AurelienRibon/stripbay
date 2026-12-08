import { computed, reactive, watch, type WritableComputedRef } from 'vue';

// Text typed in a composer, kept per scope (a ticket, an app) and purpose for the life of the tab: a live
// refresh that changes the ticket's status can unmount the composer while the owner types, and the owner
// may reload for a new version with text still in it. The text comes back when the composer shows again.
const STORAGE_KEY = 'stripbay-drafts';

const drafts = reactive(new Map<string, string>(stored()));

watch(drafts, () => sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...drafts])));

export function useDraft(scope: () => string, purpose: string): WritableComputedRef<string> {
  const key = () => `${scope()}/${purpose}`;
  return computed({
    get: () => drafts.get(key()) ?? '',
    set: (text) => (text ? drafts.set(key(), text) : drafts.delete(key())),
  });
}

function stored(): [string, string][] {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter(isEntry) : [];
  } catch {
    return [];
  }
}

function isEntry(value: unknown): value is [string, string] {
  return Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === 'string');
}
