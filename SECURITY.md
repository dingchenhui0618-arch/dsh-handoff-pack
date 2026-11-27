# Security model — dsh-handoff-pack

A handoff page is made to leave your machine. This file states exactly what the
plugin reads, writes, executes, and what it cannot protect you from.

## Reads

| What | Where | Notes |
|---|---|---|
| `handoff.json` | project root, or the `manifest` path the agent passes | must be a JSON object |
| evidence files | relative to the project root | absolute paths, drive letters, UNC paths and any `..` segment are refused |
| PRD | relative to the project root | text, capped, redacted before rendering |
| token files | relative to the project root | `.css` parsed for custom properties, `.json` flattened |
| git facts | the project root | four read-only queries only |

Nothing outside the project root is read. There is no directory walk: every file
that appears in the page was named in the manifest.

## Writes

Only under `$DSH_HOME/handoff-pack/runs/<id>/`:

- `index.html` — the pack
- `pack.json` — the same content as data

**The project directory is never written to.** The plugin has no reason to and
does not.

## Executes

`execFileSync('git', [...])` — never a shell, never a string command, with
`stdio: ['ignore','pipe','pipe']`. The four queries are:

```
git rev-parse HEAD
git log -1 --format=%s
git rev-parse --abbrev-ref HEAD
git status --porcelain
```

**No field of `handoff.json` is ever executed.** A `command` in the manifest is
text that the page prints; it is not run, not even to verify it works.

## HTTP surface

| Method | Path | Accepts |
|---|---|---|
| GET | `/dsh-handoff-pack/state` | nothing |
| GET | `/dsh-handoff-pack/view/<id>` | nothing; `<id>` must be a bare file name |
| GET | `/dsh-handoff-pack/pack/<id>` | nothing |
| POST | `/dsh-handoff-pack/generate` | exactly one field: `{ "dir": "..." }` |

- The `POST` body is capped at 8 KB and any key other than `dir` is a `400`.
  There is no path by which a request can supply a command, a manifest body, or
  a shell string.
- `dir` must resolve inside the configured `roots` whitelist, otherwise `403`
  before anything is read. With no `roots` configured, the harness' working
  directory is the only root.
- `<id>` values are checked to be a bare file name (no separators, no `..`).

If the web server is unavailable the route is simply not registered; the tool
keeps working.

## Redaction

Every string that reaches the page passes through redaction first: titles,
sources, notes, field values, PRD text and token values.

Covered shapes: GitHub tokens, OpenAI-style `sk-` keys, Slack tokens, AWS access
keys, whole PEM private-key blocks, inline `Bearer` credentials, credentials
embedded in connection strings, assignment-style secrets (`DB_PASSWORD=…`,
`api_key: …`), and home-directory paths (`C:\Users\<name>` → `~`).

A line that ends with `handoff-pack:allow` is exempted and **counted** — the page
says how many lines were exempted, so an exemption is visible rather than silent.

**This is regex matching, not a secret scanner.** It lowers the chance of mailing
a credential; it does not make that chance zero. If your delivery contains
client assets or credentials, review the page before sending it.

## What this plugin cannot do

- **It cannot tell whether a screenshot is authentic.** `kind` is a declaration.
  A manifest that labels a mock as `render` will be rendered in the real block.
  What the page *can* verify is that the file exists, its byte size, its pixel
  dimensions, its sha256, and — for a render — that a reproducing command was
  declared. It does not inspect pixels for authenticity and says so on the page.
- **It cannot verify that a declared command reproduces the image.** It only
  requires the command to exist.
- **It cannot verify a field value.** "Confirmed" means the author marked it and
  gave a source and a time; the page cannot check the source says that.
- **It is not an access control.** Anyone who can read `$DSH_HOME` can read the
  generated pages, which contain whatever you handed it.

## Resource limits

| Limit | Value | Behaviour past it |
|---|---|---|
| per-file inline | 6 MB | `truncated` → the item falls to 未确认 with the size stated |
| total inline | 40 MB | later items fall to 未确认 |
| tokens | 240 | extra tokens counted and the count stated on the page |
| HTTP body | 8 KB | `400`, body not read |
| token source file | 512 KB | source reported unreadable |
