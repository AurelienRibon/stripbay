import { useOverlay } from './overlay';
import { showToast } from './toast';
import { voiceReady } from './voice';

let dictateOnOpen = false;

// The new ticket popup, to type a ticket (C) or to dictate it (D): then it opens recording. That wish stays out of
// the URL, unlike the popup itself: a reload must not turn the microphone on.
export function useNewTicket() {
  const overlay = useOverlay('new');

  return {
    type: (app: string | null) => overlay.open(app ?? '1'),
    dictate: (app: string | null) => {
      if (!voiceReady.value)
        return showToast('Set the key of the voice model in Settings to dictate', 'info', '/settings');
      dictateOnOpen = true;
      overlay.open(app ?? '1');
    },
  };
}

// Whether the popup opening now was asked to dictate. Asked once: the next opening types again.
export function takeDictateOnOpen(): boolean {
  const asked = dictateOnOpen;
  dictateOnOpen = false;
  return asked;
}
