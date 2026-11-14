import { onScopeDispose, ref, type Ref } from 'vue';
import { transcribe } from '../lib/api';
import { withDictation } from '../lib/dictation';
import { encodeWav } from '../lib/wav';
import { attempt, showToast } from './toast';

export type DictationState = 'idle' | 'recording' | 'transcribing';

export interface Dictation {
  state: Ref<DictationState>;
  seconds: Ref<number>; // how long the recording has run
  toggle: () => void;
}

// Speaking into a text field: a first press records, a second has Mistral write it down at the caret, in place of
// the selection. The field takes the text as if it were typed, so its v-model follows. A recording still running
// when the field goes away is dropped, and the microphone released.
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
    recording = await record(() => seconds.value++);
    starting = false;
    if (disposed) void recording?.stop();
    else if (recording) state.value = 'recording';
  }

  async function stop(): Promise<void> {
    const stopping = recording;
    recording = null;
    state.value = 'transcribing';
    const audio = await stopping?.stop();
    const text = audio?.size ? await attempt(async () => transcribe(await toWav(audio))) : null;
    state.value = 'idle';
    if (text === '') showToast('Nothing was heard', 'info');
    if (text && field.value) insert(field.value, text);
  }

  onScopeDispose(() => {
    disposed = true;
    void recording?.stop();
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

// Recordings leave the browser as 16 kHz mono WAV, whatever it recorded them in (webm in Chrome, mp4 in Safari):
// the rate speech models listen at, in a format every transcription API reads. A context at that rate resamples
// what it decodes.
const SPEECH_RATE = 16_000;

async function toWav(recording: Blob): Promise<Blob> {
  const decoded = await new OfflineAudioContext(1, 1, SPEECH_RATE).decodeAudioData(await recording.arrayBuffer());
  return new Blob([encodeWav(mixDown(decoded), SPEECH_RATE)], { type: 'audio/wav' });
}

function mixDown(buffer: AudioBuffer): Float32Array {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
  if (channels.length === 1 && channels[0]) return channels[0];
  return Float32Array.from(
    { length: buffer.length },
    (_, index) => channels.reduce((sum, data) => sum + (data[index] ?? 0), 0) / channels.length,
  );
}
