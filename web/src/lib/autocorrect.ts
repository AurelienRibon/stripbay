import { textFieldOf } from './text-field';

// The system writes in no field of Stripbay: no bubble turning "ok" into "Ok", no prediction in gray after the caret,
// no list of past entries under the field. WebKit reads `autocorrect` on the field alone, never on its parents, so
// each field gets it as it takes focus, new ones included; `writingsuggestions` holds for the whole page.
export function turnOffAutocorrect(): void {
  document.documentElement.setAttribute('writingsuggestions', 'false');
  document.addEventListener('focusin', (event) => {
    const field = textFieldOf(event.target);
    field?.setAttribute('autocorrect', 'off');
    field?.setAttribute('autocomplete', 'off');
  });
}
