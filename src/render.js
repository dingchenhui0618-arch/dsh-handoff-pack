// The page renderer: one HTML string, zero external references.
//
// This file is the product. Everything else measures files and hands them here.
// Two rules are enforced in code rather than left to the author:
//
//   1. Nothing external. No <script>, no <link>, no @import, no font download.
//      Images arrive as data: URIs. The page opens from a mail attachment with
//      the network unplugged, which is the whole point of a handoff.
//   2. Mock never sits next to real without a wall between them. The real and
//      mock blocks are separate sections with different chrome, and the mock
//      section carries a standing warning that it is not the product.
//
// All author-supplied text is escaped here; the model layer already redacted it.

const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function esc(value) {
  if (value === undefined || value === null) return ''
  return String(value).replace(/[&<>"']/g, (char) => ESCAPE[char])
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function inlineMarkdown(raw) {
  let text = esc(raw)
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>')
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/(^|[^\w*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 <span class="md-url">($2)</span>')
  return text
}

function isSeparator(line) {
  return line.includes('|') && line.includes('-') && /^[\s|:-]+$/.test(line)
}

function isTableStart(lines, index) {
  return index + 1 < lines.length && lines[index].includes('|') && isSeparator(lines[index + 1])
}

function splitRow(line) {
  let text = line.trim()
  if (text.startsWith('|')) text = text.slice(1)
  if (text.endsWith('|')) text = text.slice(0, -1)
  return text.split('|').map((cell) => cell.trim())
}

function isBlockStart(lines, index) {
  const line = lines[index]
  if (/^\s*```/.test(line)) return true
  if (/^\s*(#{1,6})\s+/.test(line)) return true
  if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) return true
  if (/^\s*>/.test(line)) return true
  if (/^\s*([-*+])\s+/.test(line)) return true
  if (/^\s*\d+[.)]\s+/.test(line)) return true
  return isTableStart(lines, index)
}

// A deliberately small Markdown subset: headings, paragraphs, lists, quotes,
// fences, rules, pipe tables and inline code/bold/italic. Enough for a PRD,
// small enough to stay dependency-free and fully unit-testable.
export function renderMarkdown(source) {
  if (typeof source !== 'string' || source.trim().length === 0) return ''
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (line.trim().length === 0) {
      index += 1
      continue
    }

    if (/^\s*```/.test(line)) {
      const body = []
      index += 1
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        body.push(lines[index])
        index += 1
      }
      if (index < lines.length) index += 1
      out.push('<pre class="md-code"><code>' + esc(body.join('\n')) + '</code></pre>')
      continue
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.+)$/)
    if (heading) {
      const level = heading[1].length
      out.push('<h' + level + '>' + inlineMarkdown(heading[2]) + '</h' + level + '>')
      index += 1
      continue
    }

    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push('<hr>')
      index += 1
      continue
    }

    if (/^\s*>/.test(line)) {
      const body = []
      while (index < lines.length && /^\s*>/.test(lines[index])) {
        body.push(lines[index].replace(/^\s*>\s?/, ''))
        index += 1
      }
      out.push('<blockquote>' + renderMarkdown(body.join('\n')) + '</blockquote>')
      continue
    }

    if (/^\s*([-*+])\s+/.test(line)) {
      const items = []
      while (index < lines.length && /^\s*([-*+])\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*[-*+]\s+/, ''))
        index += 1
      }
      out.push('<ul>' + items.map((item) => '<li>' + inlineMarkdown(item) + '</li>').join('') + '</ul>')
      continue
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = []
      while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
        items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''))
        index += 1
      }
      out.push('<ol>' + items.map((item) => '<li>' + inlineMarkdown(item) + '</li>').join('') + '</ol>')
      continue
    }

    if (isTableStart(lines, index)) {
      const header = splitRow(lines[index])
      index += 2
      const rows = []
      while (index < lines.length && lines[index].includes('|') && lines[index].trim().length > 0) {
        rows.push(splitRow(lines[index]))
        index += 1
      }
      const head = '<thead><tr>' + header.map((cell) => '<th>' + inlineMarkdown(cell) + '</th>').join('') + '</tr></thead>'
      const body = rows
        .map((row) => '<tr>' + header.map((_, column) => '<td>' + inlineMarkdown(row[column] === undefined ? '' : row[column]) + '</td>').join('') + '</tr>')
        .join('')
      out.push('<table class="md-table">' + head + '<tbody>' + body + '</tbody></table>')
      continue
    }

    const paragraph = []
    while (index < lines.length && lines[index].trim().length > 0 && !isBlockStart(lines, index)) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    if (paragraph.length === 0) {
      paragraph.push(lines[index].trim())
      index += 1
    }
    out.push('<p>' + inlineMarkdown(paragraph.join(' ')) + '</p>')
  }

  return out.join('\n')
}

const CSS = `
:root{
  --bg:#f6f6f4; --surface:#ffffff; --surface-2:#efefea; --border:#e0e0da; --border-strong:#c8c8c0;
  --text:#17171b; --muted:#66666e; --accent:#1f5c4d; --accent-soft:#e6efec;
  --danger:#b3261e; --danger-soft:#fbeeed; --danger-border:#e7b7b2;
  --mock:#6a5a2c; --mock-soft:#f6f2e5; --mock-border:#ddd3b4;
  --s1:4px; --s2:8px; --s3:12px; --s4:16px; --s5:24px; --s6:32px; --s7:48px; --s8:64px;
  --radius:10px;
  --font-ui:"Segoe UI Variable Text","Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,-apple-system,sans-serif;
  --font-display:"Segoe UI Variable Display","Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
  --font-mono:"Cascadia Mono","JetBrains Mono","SFMono-Regular",Consolas,"Liberation Mono",monospace;
}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-ui);font-size:15px;line-height:1.62;-webkit-font-smoothing:antialiased}
.sheet{max-width:1120px;margin:0 auto;padding:var(--s7) var(--s5) var(--s8)}
.mono{font-family:var(--font-mono);font-variant-ligatures:none}
.eyebrow{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
h1,h2,h3,h4{font-family:var(--font-display);font-weight:500;letter-spacing:-.01em;margin:0}
h1{font-size:34px;line-height:1.2}
h2{font-size:20px;line-height:1.3}

.mast{padding-bottom:var(--s5);border-bottom:1px solid var(--border-strong)}
.mast__sub{margin:var(--s2) 0 0;color:var(--muted);font-size:16px;max-width:70ch}
.mast__meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:var(--s4);margin:var(--s5) 0 0;padding:0}
.mast__meta div{display:flex;flex-direction:column;gap:var(--s1)}
/* The commit line is longer than one cell: "short · subject · caveat" breaks
   mid-character in a narrow column, so it gets its own full-width row. */
.mast__meta .mast__commit{grid-column:1/-1}
.mast__meta dt{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
.mast__meta dd{margin:0;font-size:14px;overflow-wrap:anywhere}

.ledger{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--s3);margin:var(--s5) 0 0}
.ledger__cell{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);padding:var(--s3) var(--s4);display:flex;align-items:baseline;gap:var(--s2)}
.ledger__cell b{font-family:var(--font-mono);font-size:24px;font-weight:500}
.ledger__cell span{color:var(--muted);font-size:13px}
.ledger__cell--real b{color:var(--accent)}
.ledger__cell--mock b{color:var(--mock)}
.ledger__cell--unconfirmed b{color:var(--danger)}

.notices{margin:var(--s4) 0 0;padding:0;list-style:none;display:grid;gap:var(--s2)}
.notice{font-size:13px;padding:var(--s2) var(--s3);border-radius:var(--s2);border:1px solid var(--border);background:var(--surface);color:var(--muted)}
.notice--warn{border-color:var(--danger-border);background:var(--danger-soft);color:var(--danger)}
.unverified{color:var(--danger);font-size:12px}

.panel{margin:var(--s7) 0 0}
.panel__head{display:flex;align-items:baseline;justify-content:space-between;gap:var(--s4);padding-bottom:var(--s2);border-bottom:1px solid var(--border-strong)}
.panel__count{font-family:var(--font-mono);font-size:13px;color:var(--muted)}
.src{margin:var(--s2) 0 0;font-size:12px;color:var(--muted);overflow-wrap:anywhere}
.src code{font-family:var(--font-mono)}

.md{margin:var(--s4) 0 0;max-width:78ch;font-size:15px}
.md h1,.md h2,.md h3,.md h4{margin:var(--s5) 0 var(--s2);font-size:18px}
.md h1{font-size:22px}
.md h3,.md h4{font-size:15px}
.md p{margin:0 0 var(--s3)}
.md ul,.md ol{margin:0 0 var(--s3);padding-left:var(--s5)}
.md li{margin:var(--s1) 0}
.md blockquote{margin:0 0 var(--s3);padding:var(--s2) var(--s3);border-left:3px solid var(--border-strong);color:var(--muted)}
.md hr{border:0;border-top:1px solid var(--border);margin:var(--s4) 0}
.md code{font-family:var(--font-mono);font-size:.9em;background:var(--surface-2);padding:1px 4px;border-radius:4px}
.md .md-code{margin:0 0 var(--s3);padding:var(--s3);background:#1b1c1a;color:#e8e8e2;border-radius:var(--s2);overflow-x:auto}
.md .md-code code{background:none;padding:0;color:inherit}
.md .md-url{color:var(--muted);font-size:.9em;overflow-wrap:anywhere}
.md-table{width:100%;border-collapse:collapse;margin:0 0 var(--s3);font-size:13px}
.md-table th,.md-table td{border:1px solid var(--border);padding:var(--s2);text-align:left;vertical-align:top}
.md-table th{background:var(--surface-2);font-weight:500}

.tok{width:100%;border-collapse:collapse;margin:var(--s4) 0 0;font-size:13px}
.tok th,.tok td{border-bottom:1px solid var(--border);padding:var(--s2);text-align:left;vertical-align:middle}
.tok th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);border-bottom-color:var(--border-strong)}
.tok td.mono{font-size:12px;overflow-wrap:anywhere}
.sw{display:inline-block;width:14px;height:14px;border-radius:3px;border:1px solid rgba(0,0,0,.18);vertical-align:-2px;margin-left:var(--s2)}

.block{margin:var(--s6) 0 0;border-radius:var(--radius);padding:var(--s4);border:1px solid var(--border);background:var(--surface)}
.block--mock{border-color:var(--mock-border);background:var(--mock-soft)}
.block--unconfirmed{border-color:var(--danger-border);border-left:3px solid var(--danger);background:var(--surface)}
.block__warning{margin:var(--s2) 0 0;font-size:13px;color:var(--mock);max-width:80ch}
.block__warning--danger{color:var(--danger)}
.cards{display:grid;gap:var(--s4);margin:var(--s4) 0 0;align-items:start}
@media (min-width:900px){.cards{grid-template-columns:repeat(2,minmax(0,1fr))}}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius);overflow:hidden;display:flex;flex-direction:column}
.block--mock .card{border-style:dashed;border-color:var(--mock-border)}
.block--unconfirmed .card{border-color:var(--danger-border);border-style:solid}
.card__media{background:var(--surface-2);border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:center;padding:var(--s3)}
.block--mock .card__media{background:rgba(0,0,0,.03)}
/* A portrait phone shot is ~2.2x taller than it is wide. Without a cap it
   stretches the whole grid row and turns the unconfirmed block into a pink
   wall, so media is contained inside a fixed box and scales to fit. */
.shot{display:block;max-width:100%;max-height:420px;width:auto;height:auto;border-radius:6px;border:1px solid var(--border)}
.shot--missing{width:100%;min-height:120px;border:1px dashed var(--border-strong);border-radius:6px;display:flex;align-items:center;justify-content:center;padding:var(--s4);color:var(--muted);font-size:13px;text-align:center}
.card__body{padding:var(--s3) var(--s4) var(--s4);display:flex;flex-direction:column;gap:var(--s2)}
.card__title{display:flex;align-items:center;gap:var(--s2);margin:0;font-size:16px;font-weight:500}
.badge{font-size:11px;letter-spacing:.06em;text-transform:uppercase;padding:2px 6px;border-radius:999px;border:1px solid var(--border-strong);color:var(--muted);white-space:nowrap}
.badge--real{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}
.badge--mock{border-color:var(--mock-border);color:var(--mock);background:#efe8d2}
.badge--unconfirmed{border-color:var(--danger-border);color:var(--danger);background:#f7dedb}
.meta{display:grid;grid-template-columns:auto 1fr;gap:var(--s1) var(--s3);margin:0;font-size:12px}
.meta dt{color:var(--muted);white-space:nowrap}
.meta dd{margin:0;overflow-wrap:anywhere}
.meta dd.mono{font-size:11.5px}
.cmd{margin:var(--s1) 0 0;padding:var(--s2);background:var(--surface-2);border-radius:6px;font-family:var(--font-mono);font-size:11.5px;overflow-x:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.reasons{margin:0;padding-left:var(--s4);color:var(--danger);font-size:12.5px}
.reasons li{margin:var(--s1) 0}

.fields{width:100%;border-collapse:collapse;margin:var(--s4) 0 0;font-size:13.5px}
.fields th,.fields td{border-bottom:1px solid var(--border);padding:var(--s2) var(--s3);text-align:left;vertical-align:top}
.fields th{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);border-bottom-color:var(--border-strong)}
.fields tr.field--unconfirmed td{background:var(--danger-soft)}
.fields tr.field--unconfirmed td:first-child{box-shadow:inset 3px 0 0 var(--danger)}
.fields tr.field--unconfirmed .value{color:var(--danger)}
.pill{display:inline-block;font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--border-strong);color:var(--muted);white-space:nowrap}
.pill--ok{border-color:var(--accent);color:var(--accent)}
.pill--bad{border-color:var(--danger-border);color:var(--danger);background:#f7dedb}
.cell-note{display:block;margin-top:var(--s1);font-size:11.5px;color:var(--danger)}

.rules{margin:var(--s7) 0 0;padding:var(--s4);border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);font-size:13px;color:var(--muted)}
.rules h2{font-size:14px;color:var(--text);margin-bottom:var(--s2)}
.rules ol{margin:0;padding-left:var(--s5)}
.rules li{margin:var(--s1) 0}

.foot{margin:var(--s6) 0 0;padding-top:var(--s4);border-top:1px solid var(--border);font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:var(--s2) var(--s4)}
.empty{font-size:13px;color:var(--muted);margin:var(--s3) 0 0}

@media (max-width:720px){
  .sheet{padding:var(--s5) var(--s4) var(--s6)}
  h1{font-size:26px}
  .ledger{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media print{
  body{background:#fff}
  .block,.card,.ledger__cell{break-inside:avoid}
  .panel{break-inside:auto}
}
`

function badge(entry) {
  if (entry.bucket === 'real') {
    const label = entry.kind === 'render' ? '真实渲染' : '真实素材'
    return '<span class="badge badge--real">' + esc(label) + '</span>'
  }
  if (entry.bucket === 'mock') return '<span class="badge badge--mock">Mock / 原型</span>'
  return '<span class="badge badge--unconfirmed">未确认</span>'
}

// ISO instants carry milliseconds on generatedAt; on the page they are noise.
// Evidence timestamps keep their own declared offset untouched.
function shortInstant(value) {
  if (!hasText(value)) return '—'
  return value.replace(/\.\d+(?=Z$|[+-]\d{2}:?\d{2}$)/, '')
}

function altText(entry) {
  if (hasText(entry.alt)) return entry.alt
  const suffix = entry.bucket === 'mock' ? '（模拟素材，不代表真实产品）' : '（交接素材）'
  return entry.title + suffix
}

function metaRows(entry) {
  const rows = []
  if (hasText(entry.source)) rows.push(['来源', '<span>' + esc(entry.source) + '</span>'])
  if (hasText(entry.at)) rows.push(['采集时间', '<span class="mono">' + esc(entry.at) + '</span>'])
  if (hasText(entry.file)) rows.push(['文件', '<span class="mono">' + esc(entry.file) + '</span>'])
  const measured = []
  if (entry.facts.width && entry.facts.height) measured.push(entry.facts.width + '×' + entry.facts.height + ' px')
  if (entry.size) measured.push(entry.size)
  if (measured.length > 0) rows.push(['实测', '<span class="mono">' + esc(measured.join(' · ')) + '</span>'])
  if (entry.facts.sha256) {
    const digest = entry.facts.sha256
    rows.push(['sha256', '<span class="mono" title="' + esc(digest) + '">' + esc(digest.slice(0, 16)) + '…</span>'])
  }
  if (hasText(entry.viewport)) rows.push(['视口', '<span class="mono">' + esc(entry.viewport) + '</span>'])
  if (rows.length === 0) return ''
  return '<dl class="meta">' + rows.map((row) => '<dt>' + esc(row[0]) + '</dt><dd>' + row[1] + '</dd>').join('') + '</dl>'
}

function evidenceCard(entry) {
  const media = entry.facts.dataUri
    ? '<img class="shot" src="' + entry.facts.dataUri + '" alt="' + esc(altText(entry)) + '">'
    : '<div class="shot shot--missing"><span>' +
      esc(entry.facts.error || (entry.facts.exists ? '文件存在，但没有内联进页面' : '没有可展示的图片')) +
      '</span></div>'

  const parts = [
    '<article class="card" id="ev-' + esc(entry.id) + '">',
    '<div class="card__media">' + media + '</div>',
    '<div class="card__body">',
    '<h3 class="card__title">' + badge(entry) + '<span>' + esc(entry.title) + '</span></h3>',
    metaRows(entry),
  ]

  if (hasText(entry.command)) {
    parts.push('<div><dt class="eyebrow" style="font-size:10px">复现命令</dt><pre class="cmd">' + esc(entry.command) + '</pre></div>')
  }
  if (hasText(entry.note)) {
    parts.push('<p class="src" style="margin:0">' + esc(entry.note) + '</p>')
  }
  if (entry.reasons && entry.reasons.length > 0) {
    parts.push('<ul class="reasons">' + entry.reasons.map((reason) => '<li>' + esc(reason) + '</li>').join('') + '</ul>')
  }
  parts.push('</div></article>')
  return parts.join('')
}

function blockSection(entry) {
  const block = entry.block
  const list = entry.entries
  const isMock = block === 'mock'
  const isUnconfirmed = block === 'unconfirmed'
  const className = 'block' + (isMock ? ' block--mock' : '') + (isUnconfirmed ? ' block--unconfirmed' : '')
  const title = block === 'real' ? '真实素材' : block === 'mock' ? 'Mock / 原型' : '未确认'
  const warning = isMock
    ? '以下素材是模拟稿或原型，不对应真实产品、真实数据或真实渲染。它们与本页的「真实素材」分块呈现，不要混读。'
    : isUnconfirmed
      ? '以下条目缺少可核对的东西（文件、来源、时间或复现命令）。保留它们是为了让缺失可见，而不是把它们当成结论。'
      : ''

  const body = list.length === 0
    ? '<p class="empty">此区无条目。</p>'
    : '<div class="cards">' + list.map(evidenceCard).join('') + '</div>'

  return [
    '<section class="' + className + '">',
    '<div class="panel__head" style="border-bottom:0;padding-bottom:0">',
    '<h2>' + esc(title) + '</h2>',
    '<span class="panel__count">' + list.length + ' 条 · 每条标注来源与时间</span>',
    '</div>',
    warning.length > 0
      ? '<p class="block__warning' + (isUnconfirmed ? ' block__warning--danger' : '') + '">' + esc(warning) + '</p>'
      : '',
    body,
    '</section>',
  ].join('')
}

function tokenTable(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) {
    return '<p class="empty">这次交付没有提供设计 token 源文件。</p>'
  }
  const rows = tokens.map((token) => {
    const swatch = token.kind === 'color'
      ? '<i class="sw" style="background:' + esc(token.value) + '" aria-hidden="true"></i>'
      : ''
    return '<tr><td class="mono">' + esc(token.name) + '</td><td class="mono">' + esc(token.value) + swatch + '</td>' +
      '<td>' + esc(token.kind) + '</td><td class="mono">' + esc(token.from || '—') + '</td></tr>'
  }).join('')
  return '<table class="tok"><thead><tr><th>变量</th><th>值</th><th>类型</th><th>来源文件</th></tr></thead><tbody>' + rows + '</tbody></table>'
}

function fieldsTable(fields) {
  if (!Array.isArray(fields) || fields.length === 0) {
    return '<p class="empty">这次交付没有登记交付字段。</p>'
  }
  const rows = fields.map((field) => {
    const confirmed = field.status === 'confirmed'
    const pill = confirmed
      ? '<span class="pill pill--ok">已确认</span>'
      : '<span class="pill pill--bad">未确认</span>'
    const notes = confirmed ? '' : '<span class="cell-note">' + esc(field.reasons.join('；')) + '</span>'
    return '<tr class="' + (confirmed ? 'field--confirmed' : 'field--unconfirmed') + '">' +
      '<td>' + esc(field.label) + notes + '</td>' +
      '<td class="value">' + esc(hasText(field.value) ? field.value : '—') + '</td>' +
      '<td class="mono" style="font-size:11.5px">' + esc(field.source || '—') + '</td>' +
      '<td class="mono" style="font-size:11.5px">' + esc(field.at || '—') + '</td>' +
      '<td>' + pill + '</td></tr>'
  }).join('')
  return '<table class="fields"><thead><tr><th>字段</th><th>值</th><th>来源</th><th>确认时间</th><th>状态</th></tr></thead><tbody>' + rows + '</tbody></table>'
}

function masthead(pack) {
  const commit = pack.commit
  const commitCell = commit && hasText(commit.short)
    ? '<span class="mono" title="' + esc(commit.hash || '') + '">' + esc(commit.short) + '</span>' +
      (hasText(commit.subject) ? ' · ' + esc(commit.subject) : '') +
      (commit.pinned === true ? ' · <span class="unverified">manifest 指定，未核验</span>' : '') +
      (commit.dirty === true ? ' · <span class="unverified">工作区有未提交改动</span>' : '')
    : '<span class="unverified">未取到（无提交 hash）</span>'

  const cells = [
    { label: '项目', value: esc(pack.project && pack.project.name ? pack.project.name : '—') },
    { label: '生成时间', value: '<span class="mono">' + esc(shortInstant(pack.generatedAt)) + '</span>' },
    { label: '生成器', value: '<span class="mono">' + esc(pack.generator ? pack.generator.name + ' ' + pack.generator.version : '—') + '</span>' },
    { label: '提交', value: commitCell, className: 'mast__commit' },
  ]

  return [
    '<header class="mast">',
    '<div class="eyebrow">交接页 · HANDOFF PACK</div>',
    '<h1>' + esc(pack.title || '未命名交付') + '</h1>',
    hasText(pack.subtitle) ? '<p class="mast__sub">' + esc(pack.subtitle) + '</p>' : '',
    '<dl class="mast__meta">' + cells.map((cell) =>
      '<div' + (cell.className ? ' class="' + cell.className + '"' : '') + '><dt>' + cell.label + '</dt><dd>' + cell.value + '</dd></div>').join('') + '</dl>',
    '</header>',
  ].join('')
}

function ledger(counts) {
  return [
    '<section class="ledger" aria-label="证据统计">',
    '<div class="ledger__cell ledger__cell--real"><b>' + counts.real + '</b><span>真实素材</span></div>',
    '<div class="ledger__cell ledger__cell--mock"><b>' + counts.mock + '</b><span>Mock / 原型</span></div>',
    '<div class="ledger__cell ledger__cell--unconfirmed"><b>' + counts.unconfirmed + '</b><span>未确认</span></div>',
    '<div class="ledger__cell"><b>' + counts.fieldsUnconfirmed + '/' + counts.fields + '</b><span>未确认字段</span></div>',
    '</section>',
  ].join('')
}

export function renderPack(pack) {
  const value = pack && typeof pack === 'object' ? pack : {}
  const counts = value.counts || { real: 0, mock: 0, unconfirmed: 0, fields: 0, fieldsUnconfirmed: 0 }
  const blocks = value.blocks || { real: [], mock: [], unconfirmed: [] }
  const notices = Array.isArray(value.notices) ? value.notices : []
  const tokens = Array.isArray(value.tokens) ? value.tokens : []
  const tokenSources = Array.isArray(value.tokenSources) ? value.tokenSources : []
  const fields = Array.isArray(value.fields) ? value.fields : []
  const prd = value.prd

  const parts = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>交接页 · ' + esc(value.title || '未命名交付') + '</title>',
    '<meta name="generator" content="' + esc((value.generator && value.generator.name ? value.generator.name : 'dsh-handoff-pack') + ' ' + (value.generator && value.generator.version ? value.generator.version : '')) + '">',
    '<meta name="robots" content="noindex">',
    '<style>' + CSS + '</style>',
    '</head>',
    '<body>',
    '<div class="sheet">',
    masthead(value),
    ledger(counts),
  ]

  // Manifest-level problems (an unknown kind, a token source that could not be
  // read, no git commit) belong on the page too — pack.json alone is not where a
  // recipient looks. Anything already stated as a notice is not repeated.
  const problems = Array.isArray(value.problems) ? value.problems : []
  const stated = new Set(notices.map((notice) => notice.message))
  const unstated = problems.filter((problem) => {
    const message = hasText(problem && problem.message) ? problem.message : String((problem && problem.code) || '')
    if (message.length === 0 || stated.has(message)) return false
    stated.add(message)
    return true
  })
  const noticeItems = notices.concat(unstated.map((problem) => ({
    level: 'info',
    message: '清单问题：' + problem.message,
  })))
  if (noticeItems.length > 0) {
    parts.push('<ul class="notices">' + noticeItems.map((notice) =>
      '<li class="notice' + (notice.level === 'warn' ? ' notice--warn' : '') + '">' + esc(notice.message) + '</li>').join('') + '</ul>')
  }

  parts.push('<section class="panel" id="prd">')
  parts.push('<div class="panel__head"><h2>交付说明（PRD）</h2><span class="panel__count">来源文件原样渲染</span></div>')
  parts.push(prd && hasText(prd.html)
    ? '<p class="src">来源：<code>' + esc(prd.path || '—') + '</code>' + (prd.redactions ? ' · 已移除 ' + prd.redactions + ' 处疑似凭据' : '') + (prd.exempted ? ' · ' + prd.exempted + ' 行按标记豁免' : '') + '</p><div class="md">' + prd.html + '</div>'
    : '<p class="empty">这次交付没有提供 PRD。</p>')
  parts.push('</section>')

  parts.push('<section class="panel" id="tokens">')
  parts.push('<div class="panel__head"><h2>设计 token</h2><span class="panel__count">' + tokens.length + ' 个变量' + (value.tokensTruncated ? '（已截断 ' + value.tokensTruncated + ' 个）' : '') + '</span></div>')
  parts.push(tokenSources.length > 0
    ? '<p class="src">来源：' + tokenSources.map((source) => '<code>' + esc(source) + '</code>').join('、') + '</p>'
    : '')
  parts.push(tokenTable(tokens))
  parts.push('</section>')

  parts.push(blockSection({ block: 'real', entries: blocks.real || [] }))
  parts.push(blockSection({ block: 'mock', entries: blocks.mock || [] }))
  parts.push(blockSection({ block: 'unconfirmed', entries: blocks.unconfirmed || [] }))

  parts.push('<section class="panel" id="fields">')
  parts.push('<div class="panel__head"><h2>交付字段</h2><span class="panel__count">' + counts.fieldsUnconfirmed + ' / ' + counts.fields + ' 未确认</span></div>')
  parts.push(fieldsTable(fields))
  parts.push('</section>')

  parts.push([
    '<section class="rules">',
    '<h2>本页的证据规则</h2>',
    '<ol>',
    '<li><b>真实素材</b>：文件确实读到，且标了来源与采集时间。<b>真实渲染</b>还要有一行能重跑出这张图的命令；没有命令就不算真实渲染。</li>',
    '<li><b>Mock / 原型</b>：同样是可核对的素材，但它是模拟或概念稿。它永远单独一块，页面上带 MOCK 标记，不与真实素材并列。</li>',
    '<li><b>未确认</b>：缺文件、缺来源、缺时间或缺复现命令。缺哪一条就写哪一条，条目不会被静默丢掉。</li>',
    '<li><b>本页不鉴定像素真伪</b>：kind 是作者的声明。本页能核对的是文件是否存在、字节数、像素尺寸、sha256、以及渲染是否附带可重跑命令。</li>',
    '</ol>',
    '</section>',
  ].join(''))

  parts.push([
    '<footer class="foot">',
    '<span>零外链：无脚本、无外链样式、无网络字体；图片以 data: URI 内联，可离线打开。</span>',
    '<span>生成于 ' + esc(shortInstant(value.generatedAt)) + '</span>',
    '</footer>',
  ].join(''))

  parts.push('</div>', '</body>', '</html>', '')
  return parts.join('\n')
}
