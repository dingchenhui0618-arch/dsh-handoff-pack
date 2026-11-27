# Changelog

## 0.1.0

First release.

- `handoff_pack` tool: measures a project directory from `handoff.json` and
  writes one self-contained HTML page plus `pack.json`.
- Evidence is bucketed by provable facts, not wording:
  - **真实素材** — file read, source, capture time; a `render` additionally needs
    a reproducing `command`.
  - **Mock / 原型** — same provenance, but kept in its own block with a standing
    warning that it is not the product.
  - **未确认** — anything missing a file, source, time or command. The missing
    piece is named on the page; nothing is silently dropped.
- Unconfirmed delivery fields are forced red, with the reason on the row.
- Page is zero-external-reference: no script, no stylesheet link, no network
  font, images inlined as `data:` URIs. It opens offline.
- Markdown PRD rendering (headings, lists, tables, fences, quotes) with every
  author string escaped.
- Design tokens extracted from CSS custom properties and JSON (including the
  W3C design-token shape), with colour swatches and the source file per token.
- Read-only git facts: HEAD, short hash, subject, branch, dirty worktree.
- Redaction of credential shapes and home-directory normalisation, with an
  explicit per-line exemption marker that is counted on the page.
- Panel tab (`交接页`) with counts and a regenerate button; HTTP routes for state,
  the page, the JSON and generation.
- Independent CLI: `node scripts/handoff.mjs --dir <project>`.
