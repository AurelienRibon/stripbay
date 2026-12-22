# The site

The page of Stripbay for the public, at https://aurelienribon.github.io/stripbay/: what it is for, a tour in images,
the download. The README sends to it for the tour. One hand-written page, no build step, no dependency.

```
site/
├── index.html      the page
├── site.css        its look: the strips of the mark, the fonts and colors of the app, its sidebar as the outline
├── site.js         the stop of the outline the page is on and how far it is read, the films that play in view, the
│                   details that wait for their turn on screen
├── ticket-*.svg    the three tickets beside the title of the hero
├── card.html       the image a shared link shows, captured to docs/images/card.png
├── favicon.svg     the mark
├── fonts/          the two fonts of the app
└── images ─▶ ../docs/images
```

- Its images sit with the README's in `docs/images/`: `bun scripts/readme-media.ts` captures them all again, the card included
  (`bun scripts/readme-media.ts card` after a change to `card.html` alone). Links between the files stay relative, so
  the site works under another domain as it is.
- The hero and four stops show a film: an MP4 in a `<video>`, with a PNG poster named after it (`rewrite.mp4`,
  `rewrite-poster.png`). Films are shot at 2 device pixels per CSS pixel, so the `width` and `height` of the tag are
  half the size of the file. A film plays muted from its start once half of it is in view, and pauses out of view.
  With reduced motion, it waits for a click on its controls.
- The film of the projects (`projects.mp4`) shows the whole window of the app, and the page draws its title bar above.
- The film of the hero (`hero.mp4`) loops with no seam: its last frame is its first. Its tickets move by themselves
  and come back where they were, the bug typed in its bar ends in Closed as the film opens on it, and it lasts
  28.8 s, a whole number of each pulse on screen. The page keeps the still `tickets-list.png` for the card only.

Search engines and assistants read the description of the page twice: in its `<meta>` tag, and in the JSON-LD block that
says what Stripbay is, its price and where to get it. Both change together.

The outline in the rail is a line with a station per stop, in the order of the page. The line fills as the page is
read, and the strip of the stop the page is on unrolls over the page as in the sidebar of the app. A new stop is a link
in `.stops`, under the title of its chapter, with its icon: a Lucide icon (the set of the app), its paths copied from
lucide.dev into a `<symbol>` of the sprite at the top of `index.html`, named after it.

The look comes from the mark, three strips. Each stop takes one in a color of the statuses of the app, set by its id
at the top of `site.css` (`--plate`): green for the work, amber where an agent waits for its owner, purple for the
review, blue for the projects. Its capture lies on a strip of that color, offset down to the left, and its station in
the rail takes it. The hero shows the three strips as tickets, and the end of the page brings them together into the
mark. The step of a stop (`06 / 09`) is written by hand: a new stop numbers them again.

The page is complete as it loads, and stays still with reduced motion. Otherwise `site.js` marks its details
`waiting` until they come into view (`seen`), and they move then: the strip under a capture slides out from under it
(with the scroll, where the browser ties an animation to it), in Why the terminal scrolls while the journal beside it
fills, and the boxes drawn over a still (`svg.traces`, in the coordinates of the image) trace themselves one after the
other. Then they loop (`looping`), every 8 s: held, wiped along their path, a rest on the bare capture, drawn again. A
box that comes back reads as a mark over the capture, not a part of it.

To look at it locally, serve `site/` with any static server:

```
python3 -m http.server 8000 --directory site
```

then open http://localhost:8000.

## Publishing

`.github/workflows/site.yml` publishes it to GitHub Pages on each push to `main` that changes `site/`, `docs/images/`
or the workflow itself, and on demand from the Actions tab. A first job copies `site/` with the images its link points
to and uploads the copy, a second one deploys it. Pages must be set to "GitHub Actions" in the settings of the
repository (Settings > Pages > Source).

A deploy that failed is run again alone ("Re-run failed jobs"). Running the whole workflow again uploads a second
copy in the same run, which the deploy refuses: start a new run instead (Actions > Site > Run workflow).
