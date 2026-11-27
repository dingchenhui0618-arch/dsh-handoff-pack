// The evidence model behind a handoff pack.
//
// One rule decides where every item lands, and it is deliberately not about how
// confident the wording sounds:
//
//   真实素材 (real)        文件确实读到了，且有来源、有采集时间；
//                          render 还必须有能重跑出这张图的命令。
//   Mock / 原型 (mock)     同样是可核对的素材，但它是模拟/概念稿，永远单独一块。
//   未确认 (unconfirmed)   上面任何一条不成立。缺哪一条就在页面上写清哪一条，
//                          条目绝不静默丢失。
//
// "kind" is a declaration the pack cannot verify from pixels. So the pack never
// claims a screenshot *is* authentic; it shows the declared producer, the
// reproducing command, the measured size and the file hash, and lets the reader
// decide. What it does refuse to do is let a mock sit in the real block.

export const BUCKET = Object.freeze({ REAL: 'real', MOCK: 'mock', UNCONFIRMED: 'unconfirmed' })
export const KINDS = Object.freeze(['render', 'mock', 'asset'])
export const KIND_LABEL = Object.freeze({
  render: '真实渲染',
  asset: '真实素材',
  mock: 'Mock / 原型',
  unknown: '未声明类型',
})

// 逐行豁免标记：文档示例、测试夹具里必然出现"像凭据的字符串"。
// 豁免的行数会写进页面，不是静默放过。
export const ALLOW_MARKER = 'handoff-pack:allow'

export const MAX_INLINE_BYTES = 6 * 1024 * 1024
export const MAX_TOTAL_INLINE_BYTES = 40 * 1024 * 1024

const SECRET_RULES = [
  {
    name: 'private-key-block',
    re: /-----BEGIN[^-]{0,40}PRIVATE KEY-----[\s\S]*?-----END[^-]{0,40}PRIVATE KEY-----/g,
    to: '[已移除的私钥块]',
  },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, to: '[已移除的 GitHub token]' },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9_-]{16,}\b/g, to: '[已移除的 API key]' },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, to: '[已移除的 Slack token]' },
  { name: 'aws-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, to: '[已移除的 AWS key]' },
  { name: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, to: 'Bearer [已移除]' },
  {
    // (?<![A-Za-z]) rather than \b: in DB_PASSWORD the underscore is a word
    // character, so \b never fires and the value would sail through.
    name: 'assignment',
    re: /(?<![A-Za-z])(password|passwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*["']?([^\s"',;]{8,})/gi,
    to: (_match, key) => String(key) + '=[已移除]',
  },
  { name: 'connection-string', re: /\b([a-z][a-z0-9+.-]*):\/\/[^\s:@/]+:[^\s@/]+@/gi, to: '$1://[已移除]@' },
]

function homePatterns() {
  return [
    { re: /[A-Za-z]:\\Users\\[^\\/\s"']+/g, to: '~' },
    { re: /[A-Za-z]:\/Users\/[^\\/\s"']+/g, to: '~' },
    { re: /\/(?:home|Users)\/[^\\/\s"']+/g, to: '~' },
  ]
}

export function redact(input) {
  if (typeof input !== 'string' || input.length === 0) return typeof input === 'string' ? input : ''
  let out = input
  for (const rule of SECRET_RULES) out = out.replace(rule.re, rule.to)
  for (const rule of homePatterns()) out = out.replace(rule.re, rule.to)
  return out
}

// Document redaction: same rules, but a line carrying the allow marker is left
// alone and counted, so the exemption is visible on the page instead of silent.
export function redactDocument(input) {
  if (typeof input !== 'string' || input.length === 0) return { text: typeof input === 'string' ? input : '', redactions: 0, exempted: 0 }
  let redactions = 0
  let exempted = 0
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const out = lines.map((line) => {
    if (line.includes(ALLOW_MARKER)) {
      exempted += 1
      return line.split(ALLOW_MARKER).join('').replace(/[ \t]+$/, '')
    }
    let next = line
    for (const rule of SECRET_RULES) {
      next = next.replace(rule.re, (...args) => {
        redactions += 1
        return typeof rule.to === 'function' ? rule.to(...args) : rule.to
      })
    }
    for (const rule of homePatterns()) {
      next = next.replace(rule.re, () => {
        redactions += 1
        return rule.to
      })
    }
    return next
  })
  return { text: out.join('\n'), redactions, exempted }
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

// A timestamp must carry at least a date and a clock time; "2026-11-27" alone
// is not evidence of *when* a screenshot was taken.
export function isTimestamp(value) {
  if (!hasText(value)) return false
  if (!/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value)) return false
  return Number.isFinite(Date.parse(value))
}

function arrayOf(value) {
  return Array.isArray(value) ? value : []
}

export function normalizeFields(raw) {
  const fields = []
  const problems = []
  arrayOf(raw).forEach((entry, index) => {
    const item = entry && typeof entry === 'object' ? entry : {}
    const label = text(item.label) || text(item.name)
    if (!hasText(label)) {
      problems.push({ code: 'field-without-label', message: '第 ' + (index + 1) + ' 个交付字段没有 label，已跳过' })
      return
    }
    fields.push({
      label: label,
      value: redact(text(item.value)),
      source: text(item.source),
      at: text(item.at),
      declared: item.confirmed === true || item.status === 'confirmed',
      note: redact(text(item.note)),
    })
  })
  return { fields: fields, problems: problems }
}

// A field is confirmed only when the author said so *and* the page can show
// where the value came from and when. Anything less renders red.
export function fieldState(field) {
  const reasons = []
  if (field.declared !== true) reasons.push('作者未标记为已确认')
  if (!hasText(field.source)) reasons.push('没有来源 source')
  if (!isTimestamp(field.at)) reasons.push('没有可解析的确认时间 at')
  return { status: reasons.length === 0 ? 'confirmed' : 'unconfirmed', reasons: reasons }
}

export function normalizeItem(raw, index) {
  const item = raw && typeof raw === 'object' ? raw : {}
  const id = text(item.id) || 'e' + String(index + 1)
  const declaredKind = text(item.kind)
  const known = KINDS.includes(declaredKind)
  return {
    id: id,
    kind: known ? declaredKind : undefined,
    declaredKind: declaredKind,
    title: redact(text(item.title)) || id,
    file: text(item.file),
    source: redact(text(item.source)),
    command: text(item.command),
    at: text(item.at),
    viewport: text(item.viewport),
    note: redact(text(item.note)),
    alt: redact(text(item.alt)),
  }
}

export function normalizeManifest(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const problems = []

  const evidenceRaw = arrayOf(input.evidence)
  const evidence = evidenceRaw.map((entry, index) => {
    const item = normalizeItem(entry, index)
    if (item.kind === undefined) {
      problems.push({
        code: 'unknown-kind',
        subject: item.id,
        message: '条目「' + item.title + '」的 kind 是 "' + item.declaredKind + '"，只认 render/mock/asset，已按未确认处理',
      })
    }
    return item
  })
  if (evidence.length === 0) {
    problems.push({ code: 'no-evidence', message: 'manifest 里没有任何 evidence 条目' })
  }

  const fieldResult = normalizeFields(input.fields)
  for (const problem of fieldResult.problems) problems.push(problem)

  const tokens = arrayOf(input.tokens).map((entry) => text(entry)).filter((entry) => entry.length > 0)

  return {
    title: redact(text(input.title)) || '未命名交付',
    subtitle: redact(text(input.subtitle)),
    project: redact(text(input.project)),
    prdPath: text(input.prd),
    commit: text(input.commit) || 'auto',
    tokenPaths: tokens,
    evidence: evidence,
    fields: fieldResult.fields,
    problems: problems,
  }
}

// Where does one evidence item belong, given what the host actually measured?
export function bucketEvidence(item, facts) {
  const proof = facts && typeof facts === 'object' ? facts : {}
  const reasons = []

  if (item.kind === undefined) {
    reasons.push('kind 未声明或无法识别（只认 render/mock/asset）')
  }
  if (!hasText(item.file)) {
    reasons.push('没有 file')
  } else if (proof.exists !== true) {
    reasons.push('文件读不到' + (hasText(proof.error) ? '：' + redact(proof.error) : ''))
  } else if (proof.truncated === true) {
    reasons.push('超过内联上限，未放进页面（文件本身存在，' + String(proof.bytes || 0) + ' 字节）')
  }
  if (!hasText(item.source)) reasons.push('没有来源 source')
  if (!isTimestamp(item.at)) reasons.push('没有可解析的采集时间 at（至少要 YYYY-MM-DDThh:mm）')
  if (item.kind === 'render' && !hasText(item.command)) {
    reasons.push('声明为真实渲染却没有可重跑的 command')
  }

  if (reasons.length > 0) return { bucket: BUCKET.UNCONFIRMED, reasons: reasons }
  if (item.kind === 'mock') return { bucket: BUCKET.MOCK, reasons: [] }
  return { bucket: BUCKET.REAL, reasons: [] }
}

export function describeEntry(entry) {
  const label = KIND_LABEL[entry.kind] || KIND_LABEL.unknown
  return entry.bucket === BUCKET.UNCONFIRMED ? '未确认（声明为 ' + (entry.declaredKind || '空') + '）' : label
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return String(bytes) + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

// Pure assembly: no filesystem, no clock beyond the timestamp it is handed.
// Everything the page shows is decided here, so the rules are unit-testable.
export function buildPack(input) {
  const options = input && typeof input === 'object' ? input : {}
  const manifest = options.manifest || normalizeManifest({})
  const counts = { real: 0, mock: 0, unconfirmed: 0, fields: 0, fieldsUnconfirmed: 0, inlineBytes: 0 }
  const blocks = { real: [], mock: [], unconfirmed: [] }

  for (const pair of arrayOf(options.evidence)) {
    const item = pair && pair.item ? pair.item : pair
    const facts = pair && pair.facts ? pair.facts : {}
    const verdict = bucketEvidence(item, facts)
    const entry = {
      id: item.id,
      kind: item.kind,
      declaredKind: item.declaredKind,
      kindLabel: KIND_LABEL[item.kind] || KIND_LABEL.unknown,
      title: item.title,
      file: item.file,
      source: item.source,
      command: item.command,
      at: item.at,
      viewport: item.viewport,
      note: item.note,
      alt: item.alt,
      bucket: verdict.bucket,
      reasons: verdict.reasons,
      facts: {
        exists: facts.exists === true,
        bytes: Number.isFinite(facts.bytes) ? facts.bytes : undefined,
        width: Number.isFinite(facts.width) ? facts.width : undefined,
        height: Number.isFinite(facts.height) ? facts.height : undefined,
        sha256: hasText(facts.sha256) ? facts.sha256 : undefined,
        dataUri: hasText(facts.dataUri) ? facts.dataUri : undefined,
        error: hasText(facts.error) ? redact(facts.error) : undefined,
        truncated: facts.truncated === true,
      },
    }
    entry.size = formatBytes(entry.facts.bytes)
    blocks[verdict.bucket].push(entry)
    counts[verdict.bucket] += 1
    if (entry.facts.dataUri) counts.inlineBytes += entry.facts.dataUri.length
  }

  const fields = arrayOf(options.fields).map((field) => {
    const state = fieldState(field)
    return Object.assign({}, field, { status: state.status, reasons: state.reasons })
  })
  counts.fields = fields.length
  counts.fieldsUnconfirmed = fields.filter((field) => field.status === 'unconfirmed').length

  const notices = arrayOf(options.notices).map((notice) => ({
    level: notice && notice.level === 'warn' ? 'warn' : 'info',
    message: redact(notice && notice.message ? notice.message : ''),
  }))

  if (counts.mock > 0) {
    notices.push({
      level: 'info',
      message: '本页有 ' + counts.mock + ' 条 Mock / 原型素材，已在独立分块中标注，不代表真实产品。',
    })
  }
  if (counts.unconfirmed > 0) {
    notices.push({
      level: 'warn',
      message: '有 ' + counts.unconfirmed + ' 条素材缺少来源、时间或可复现命令，已强制放进「未确认」并按红标显示。',
    })
  }
  if (counts.fieldsUnconfirmed > 0) {
    notices.push({
      level: 'warn',
      message: '有 ' + counts.fieldsUnconfirmed + ' 个交付字段未确认，表格中按红标显示。',
    })
  }

  return {
    title: manifest.title,
    subtitle: manifest.subtitle,
    project: options.project || { name: manifest.project, dir: '' },
    generatedAt: options.generatedAt,
    generator: options.generator,
    commit: options.commit,
    prd: options.prd,
    tokens: arrayOf(options.tokens),
    tokenSources: arrayOf(options.tokenSources),
    blocks: blocks,
    fields: fields,
    counts: counts,
    notices: notices,
    problems: arrayOf(options.problems).concat(manifest.problems),
  }
}
