// Added to the app before its own scripts, in its frame: a microphone, since a headless browser has none. The app
// records it as it would a real one, and the transcription is what the desk heard (page.js), after the moment a model
// takes, on the clock of the film.
(() => {
  if (window === top) return;
  const TRANSCRIPTION_MS = 700;
  const stream = { getTracks: () => [{ stop() {} }] };
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => stream } });
  window.MediaRecorder = class {
    state = 'inactive';
    mimeType = 'audio/webm';
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: new Blob(['spoken']) });
      this.onstop();
    }
  };
  const ask = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (!String(input?.url ?? input).includes('/api/transcriptions')) return ask(input, init);
    await new Promise((resolve) => setTimeout(resolve, TRANSCRIPTION_MS));
    return Response.json({ text: top.__studio.heard() });
  };
})();
