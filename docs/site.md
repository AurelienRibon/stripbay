# The site

The page of Stripbay for the public, at https://aurelienribon.github.io/stripbay/: what it is for, a tour in images,
the download. Its words come from the README. One hand-written page, no build step, no dependency.

```
site/
├── index.html      the page
├── site.css        the look of the app: its sidebar as the outline of the page, its fonts, its colors
├── site.js         the stop of the outline the page is on
├── card.html       the image a shared link shows, captured to docs/images/card.png
├── favicon.svg     the mark
├── fonts/          the two fonts of the app
└── images ─▶ ../docs/images
```

- Its images are the README's: `bun scripts/readme-media.ts` captures both again. Links between the files stay
  relative, so the site works under another domain as it is.
- After a change to `card.html` or to the capture it shows, capture the card again:
  `stripbay shot site/card.html docs/images/card.png --size 1200x630`.

To look at it locally, serve `site/` with any static server:

```
python3 -m http.server 8000 --directory site
```

then open http://localhost:8000.

## Publishing

`.github/workflows/site.yml` publishes it to GitHub Pages on each push to `main` that changes `site/`, `docs/images/`
or the workflow itself, and on demand from the Actions tab. It copies `site/` with the images its link points to, then
deploys the copy. Pages must be set to "GitHub Actions" in the settings of the repository (Settings > Pages > Source).
