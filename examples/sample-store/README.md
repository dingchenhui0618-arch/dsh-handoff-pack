# Sample delivery — Halden Coffee Roasters

A worked example of what `dsh-handoff-pack` turns into a handoff page: a real
first screen, real screenshots with reproducing commands, design tokens read
from the shipped file, and a manifest that is honest about what it cannot prove.

`Halden` is a fictional roastery. Lots, prices, scores and dates are invented for
this demo and must not be read as claims about a real business.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css` | The delivered subscription first screen, 390 px to 1280 px |
| `tokens.css` | Six base colours, type sizes, 4/8-px spacing scale, radii, shadows |
| `PRD.md` | Goal, audience, scope, interaction, acceptance criteria, tokens, deployment note |
| `mock-wireframe.html` | Concept wireframe (a mock, kept separate from the real screens) |
| `tokens-card.html` | Source of the 320 x 180 token swatch card |
| `handoff.json` | The manifest this plugin reads |
| `docs/home-desktop.png` | Render, 1280 x 800 viewport at DPR 2 → 2560 x 1600 |
| `docs/home-mobile.png` | Render, 390 x 844 viewport at DPR 2 → 780 x 1688 |
| `docs/mock-wireframe.png` | Wireframe, 1280 x 800 → 2560 x 1600 |
| `docs/tokens-card.png` | Token card, 320 x 180 → 640 x 360 |

## Reproduce a screenshot

Run from the repository root. Every `render` item in `handoff.json` carries the
exact command that produced its PNG, so a reader can rebuild the evidence:

```
python scripts/shoot.py --file examples/sample-store/index.html --out examples/sample-store/docs/home-desktop.png --size 1280x800
python scripts/shoot.py --file examples/sample-store/index.html --out examples/sample-store/docs/home-mobile.png --size 390x844
python scripts/shoot.py --file examples/sample-store/mock-wireframe.html --out examples/sample-store/docs/mock-wireframe.png --size 1280x800
python scripts/shoot.py --file examples/sample-store/tokens-card.html --out examples/sample-store/docs/tokens-card.png --size 320x180
```

Use the Python that ships with DSH (Playwright + Chromium already installed).
The script opens the page as a `file://` URL, waits for `document.fonts.ready`
plus 200 ms, and shoots at `device_scale_factor: 2`.

## Two red flags are deliberate

This sample exists to show the failure path, not only the happy path. Exactly two
items are meant to render flagged as unconfirmed, and both say why:

1. **`render-missing-command` (evidence).** A `kind: "render"` item with a file,
   a source and a timestamp but **no `command`**. A screenshot is not
   reproducible evidence if nobody can re-run it, so the pack forces it into
   「未确认」 instead of letting it sit beside the verified renders.
2. **`产地合作社与农场收购价` (field).** `confirmed: false` with an empty `source`
   and an empty `at`. The value is unverified, and the page must say so with both
   reasons rather than presenting a guess as a fact.

Everything else in `handoff.json` is confirmed and reproducible. If these two stop
showing up as red, the pack is broken — that is the regression to check.

## The PRD redaction demo

`PRD.md` section 7 carries two credential-shaped lines on purpose:

- one database URL that the scanner must report and remove;
- one line ending with the `handoff-pack:allow` marker, whose value survives and
  whose exemption is counted and shown on the page.

The marker word also appears in the surrounding prose, and every line containing
it is counted, so the page reports two exempted lines and one removal. That count
is not a bug: the rule is per line and visible, never silent.

## Design notes

- Six colours are fixed before any component: `bg`, `surface`, `border`, `text`,
  `muted`, `accent`. Components only ever reference the variables.
- Spacing uses 4 / 8 / 12 / 16 / 24 / 32 / 48 only; no off-grid padding.
- Flat fills, no page-wide gradient; the illustration is inline SVG.
- No emoji, and no webfont download: titling is Georgia, text is Segoe UI, data
  and the roast stamp are Cascadia Mono — all named explicitly with fallbacks, so
  the page renders with the network unplugged.
- At 1280 x 800 the three cadence cards end at 742 px, inside the fold. The page
  is 813 px tall, so the last 25 px of the footer start is visible and the rest is
  a normal scroll. Nothing is cut mid-card.
