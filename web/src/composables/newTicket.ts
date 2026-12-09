import { useOverlay } from './overlay';
import { noAppShown } from './privacy';
import { showToast } from './toast';
import { voiceReady } from './voice';

let dictateOnOpen = false;

// The new ticket popup, to type a ticket (C) or to dictate it (D): then it opens recording. That wish stays out of
// the URL, unlike the popup itself: a reload must not turn the microphone on. A ticket lives in an app: before the
// first one, asking for a ticket opens the form of an app instead.
export function useNewTicket() {
  const overlay = useOverlay('new');
  const newApp = useOverlay('new-app');

  function open(app: string | null, dictate: boolean): void {
    if (noAppShown.value) return newApp.open();
    if (dictate && !voiceReady.value)
      return showToast('Set the key of the voice model in Settings to dictate', 'info', '/settings');
    dictateOnOpen = dictate;
    overlay.open(app ?? '1');
  }

  return {
    type: (app: string | null) => open(app, false),
    dictate: (app: string | null) => open(app, true),
  };
}

// Whether the popup opening now was asked to dictate. Asked once: the next opening types again.
export function takeDictateOnOpen(): boolean {
  const asked = dictateOnOpen;
  dictateOnOpen = false;
  return asked;
}
