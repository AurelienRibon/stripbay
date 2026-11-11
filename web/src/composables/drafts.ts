import { computed, reactive, type WritableComputedRef } from 'vue';

// Text typed in a composer, kept per ticket and purpose for the life of the page: a live refresh that
// changes the ticket's status can unmount the composer while the owner types, and the text comes back
// when it shows again.
const drafts = reactive(new Map<string, string>());

export function useDraft(ticketId: () => string, purpose: string): WritableComputedRef<string> {
  const key = () => `${ticketId()}/${purpose}`;
  return computed({
    get: () => drafts.get(key()) ?? '',
    set: (text) => (text ? drafts.set(key(), text) : drafts.delete(key())),
  });
}
