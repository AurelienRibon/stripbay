import type { Story } from '../film/stage';

// What the film of the rewrite tells: a bug of Craftly, the marketplace of handmade goods of the demo, told in the
// bar as one says it out loud, and the ticket a language model makes of it. Before the film, the owner dropped one
// ticket and the pull request of another was merged: one ticket is left open, and the new one has the room to move.

// Typed as fast as one speaks: a dictation, written down.
export const DICTATED =
  'ok so when a buyer leaves a review with a photo, the photo shows up sideways on the product page. not all of ' +
  "them, i think it's only photos taken with a phone, from a computer they look fine. and in the list of reviews " +
  'the little thumbnail is sideways too. when they upload it in the form it looks right, it turns after that. so ' +
  'yeah the photo should just show the right way up, like they took it';

export const REWRITE: Story = {
  app: 'craftly',
  closedBefore: [{ id: 'CRAFT-2', status: 'dropped' }],
  mergedOnGitHub: { ticketId: 'CRAFT-1', url: 'https://github.com/craftly/api/pull/88' },
  typed: DICTATED,
  // As the prompt of the rewrite asks (src/llm/rewriter.ts): the outcome in the title, the line reworded in the body,
  // its doubt kept as a doubt.
  rewrite: {
    title: 'Show review photos the right way up',
    body: [
      'Photos that buyers attach to a review should show the way they were taken. They show sideways:',
      '',
      '- on the product page',
      '- in the thumbnails of the list of reviews',
      '',
      'They look right in the review form when uploaded, and turn after that. It seems to happen only with photos ' +
        'taken with a phone: those from a computer look fine.',
    ].join('\n'),
    type: 'bug',
    priority: 'normal',
    slug: 'review-photo-orientation',
    tags: [],
  },
  sessionName: 'craftly-review-photos',
  delivery: null,
};
