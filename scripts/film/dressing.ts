// What the film leaves out of the pages, so that the text it keeps is big on a phone: a narrow window shows the
// story at a large scale, and what does not tell it goes rather than shrinking everything else.

const HIDDEN = [
  '.sidebar', // the apps and the menu: the film stays in one app
  '.dock', // the button of the chat with an agent
  '.shelf', // the pinned artifacts of the app
  '.filters', // the type filters of the list
  // A ticket: its timeline tells the story.
  '.crumbs',
  '.side', // the context panel: its agents, branch, dates
  '.banner', // what calls for the owner, which the timeline shows too
  '.strip', // the artifacts, above the description
  '.description', // the typed line says it all
  'section.timeline > .composer', // the comment box under the timeline
  // The answers the timeline asks for: their buttons stay.
  '.timeline .composer .text',
  '.timeline .composer .wake-note',
  '.timeline .composer .tools',
  '.timeline .composer .hint',
  '.timeline .reply .btn-ghost', // to open the session in a terminal
  '.timeline .denied-call .source', // where the explanation comes from
  '.timeline .denied-call .call-box', // the command as it runs, which the steps explain
];

const CSS = [
  '.shell { display: block !important }', // the app without its sidebar column
  '.main > .header { position: static !important }', // the timeline takes the whole window as it grows
  '.page { padding-bottom: 12px !important }', // the end of the timeline at the bottom of the window
  // The buttons of an answer, without the frame of its emptied box.
  '.timeline .composer { border-color: transparent !important; background: none !important; box-shadow: none !important }',
  '.timeline .composer .bar { padding: 0 !important }',
  `${HIDDEN.join(', ')} { display: none !important }`,
].join('\n');

// The script that dresses the page: its pages to come too, the app changing them without a reload.
export const DRESSING = `document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(`<style>${CSS}</style>`)})`;
