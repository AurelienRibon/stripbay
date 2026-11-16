import { onScopeDispose, ref, type Ref } from 'vue';
import { transcribe } from '../lib/api';
import { withDictation } from '../lib/dictation';
import { attempt, showToast } from './toast';

export type DictationState = 'idle' | 'recording' | 'transcribing';

export interface Dictation {
  state: Ref<DictationState>;
  seconds: Ref<number>; // how long the recording has run
  toggle: () => void;
}

// A recording running this long is a forgotten microphone: it stops by itself and delivers what it caught.
const MAX_RECORDING_SECONDS = 5 * 60;

// Speaking into a text field: a first press records, a second (or Enter, wherever the focus is) has the model write
// it down at the caret, in place of the selection, and Escape drops it unheard. The field takes the text as if it
// were typed, so its v-model follows. A recording still running when the field goes away is dropped, and the
// microphone released.
export function useDictation(field: Ref<HTMLTextAreaElement | undefined>): Dictation {
  const state = ref<DictationState>('idle');
  const seconds = ref(0);
  let recording: Recording | null = null;
  let starting = false; // the browser may be asking for the microphone
  let disposed = false;

  async function start(): Promise<void> {
    if (starting) return;
    starting = true;
    seconds.value = 0;
    recording = await record(() => {
      if (++seconds.value >= MAX_RECORDING_SECONDS) void stop();
    });
    starting = false;
    if (disposed) void recording?.stop();
    else if (recording) {
      state.value = 'recording';
      window.addEventListener('keydown', onKeydown, true);
    }
  }

  async function stop(): Promise<void> {
    const stopping = release();
    state.value = 'transcribing';
    const audio = await stopping?.stop();
    const text = audio?.size ? await attempt(() => transcribe(audio)) : null;
    state.value = 'idle';
    if (text === '') showToast('Nothing was heard', 'info');
    if (text && field.value) insert(field.value, text);
  }

  function cancel(): void {
    void release()?.stop();
    state.value = 'idle';
  }

  // Caught before the page sees them: Enter never reaches the field (a new line, a sent comment) nor the button,
  // and Escape never closes the dialog around it nor leaves the page.
  function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') void stop();
    else cancel();
  }

  // The running recording, no longer listening to the keys: the caller stops it.
  function release(): Recording | null {
    window.removeEventListener('keydown', onKeydown, true);
    const running = recording;
    recording = null;
    return running;
  }

  onScopeDispose(() => {
    disposed = true;
    void release()?.stop();
  });

  return {
    state,
    seconds,
    toggle: () => {
      if (state.value === 'idle') void start();
      else if (state.value === 'recording') void stop();
    },
  };
}

interface Recording {
  stop: () => Promise<Blob>; // what was recorded, the microphone released
}

// Records the microphone, ticking every second. Null when the browser has none or does not allow it, said in a toast.
async function record(tick: () => void): Promise<Recording | null> {
  const stream = await microphone();
  if (!stream) return null;
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => chunks.push(event.data);
  recorder.start();
  const timer = setInterval(tick, 1000);
  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
  });
  return {
    stop: () => {
      clearInterval(timer);
      if (recorder.state !== 'inactive') recorder.stop();
      stream.getTracks().forEach((track) => track.stop());
      return stopped;
    },
  };
}

async function microphone(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
    const reason = error instanceof Error ? error.message : String(error);
    showToast(
      blocked ? 'The browser blocks the microphone: allow it for this page' : `No microphone: ${reason}`,
      'error',
    );
    return null;
  }
}

function insert(field: HTMLTextAreaElement, spoken: string): void {
  const { value, caret } = withDictation(field.value, field.selectionStart, field.selectionEnd, spoken);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.focus();
  field.setSelectionRange(caret, caret);
}
