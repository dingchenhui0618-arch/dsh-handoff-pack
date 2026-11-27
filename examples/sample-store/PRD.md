# Halden Coffee Roasters — subscription first screen

Status: **sample delivery** for `dsh-handoff-pack`. Halden is a fictional roastery;
names, lots, prices and dates below are invented for the demo and are not claims
about a real business.

## 1. Goal

Give a first-time visitor enough to commit to a cadence without reading a second
page: what arrives, when it is roasted, what it costs, and why this roast is
traceable. One screen for the decision, one row for the cadence choice.

Success is a visitor who can answer all three in under thirty seconds:

1. What lands on my doorstep, and how much of it?
2. When was it roasted relative to when I get it?
3. What does it cost per delivery, on subscription versus one-off?

## 2. Who it is for

| Segment | What they need on screen | What they must not be asked |
| --- | --- | --- |
| Repeat subscriber | One-click re-order of the same cadence | Re-entering a brew method every month |
| Gift buyer | A price they can compare at a glance | Understanding roast levels |
| Curious local | Provenance: farm, washing station, score | Signing up to see the price |
| Wholesale chef | Bag size and delivery rhythm in kilos | A consumer-only tone |

The page is written for the last two; the first two get there by shortcut.

## 3. Scope

In scope for this delivery:

- Masthead with brand, section links, basket count.
- Hero: three-line headline, one paragraph of provenance, three shipping facts.
- Featured lot card: bag art, lot name, origin, tasting notes, score, price, one CTA.
- Three subscription cadences with price, bag size, one-line contents and a CTA.
- Responsive behaviour from 390 px to 1280 px wide.
- Design tokens in `tokens.css`, consumed only through variables.

Out of scope, on purpose:

- Cart, checkout, payment, tax calculation. The CTAs link nowhere yet.
- Account management, pause/skip UI, delivery calendar.
- CMS, image upload, localisation.
- Analytics, cookies, A/B instrumentation.
- Any real inventory or real-time pricing.

## 4. Interaction

- Only one primary action exists at a time: **Start with this lot** in the
  featured card. The cadence cards are secondary; the middle one is the default
  but is not auto-selected or pre-filled anywhere.
- Nav links are anchors on the same page; the active section is underlined with
  the accent colour, not bolded.
- Basket is a link with a count, never a modal, until checkout exists.
- Every control has a 44 x 44 px minimum hit area and a visible `:focus-visible`
  ring at 2 px.
- Motion is limited to 180 ms colour transitions; nothing moves on scroll.
- Hover states change colour only; they never resize a control.

## 5. Acceptance criteria

- [ ] At exactly 1280 x 800, the three cadence cards are fully visible without
      scrolling, and the footer strip may sit below the fold.
- [ ] At 390 x 844, there is no horizontal scroll and no text clipped by a card.
- [ ] Body text on the page background is at least 4.5:1; the accent button label
      is at least 4.5:1 against the accent fill.
- [ ] All colours, radii and spacing come from `tokens.css`; no hex value appears
      in `styles.css`.
- [ ] Spacing values are drawn from 4/8/12/16/24/32/48 only.
- [ ] The page renders identically with the network disconnected: no webfont, no
      external image, no external stylesheet.
- [ ] `scripts/shoot.py` reproduces `docs/home-desktop.png` byte-for-byte from the
      same source, viewport and font stack.

## 6. Design tokens

The six base colours are fixed before any component is written; everything else
derives from them.

```css
:root {
  --color-bg: #F7F4EE;
  --color-surface: #FFFFFF;
  --color-border: #DCD5C7;
  --color-text: #1B1915;
  --color-muted: #5E584C;
  --color-accent: #9E4127;
}
```

Type is a named stack, never a bare `sans-serif`: Georgia for titling and
numerals, Segoe UI for text, Cascadia Mono for the roast stamp.

## 7. Deployment note (redaction demo)

The shop reads its stock snapshot from the environment. Two lines below look like
credentials; exactly one of them is a real-looking demo value that is expected to
survive scanning, and one is expected to be redacted. The exempt line carries the
`handoff-pack:allow` marker, and the page reports how many lines were exempted
rather than staying silent about it.

```ini
HALDEN_STOCK_DSN=postgres://halden:demo-pass-9f2c@db.internal:5432/stock
HALDEN_SESSION_SECRET=handoff-pack:allow demo-session-secret-4a7f1c
```

Expected scan result: the DSN is reported and removed; the marked line is shown
as-is and counted as an exemption. The page states both counts, including every
line that merely mentions the marker.

## 8. Evidence

| Artefact | Produced by | Where |
| --- | --- | --- |
| Desktop render | `scripts/shoot.py`, 1280 x 800, DPR 2 | `docs/home-desktop.png` |
| Mobile render | `scripts/shoot.py`, 390 x 844, DPR 2 | `docs/home-mobile.png` |
| Concept wireframe | `mock-wireframe.html`, same screenshot path | `docs/mock-wireframe.png` |
| Token card | six swatches from `tokens.css` | `docs/tokens-card.png` |

The wireframe is a concept sketch. It is stored separately from the renders and
must never be presented as the shipped screen.
