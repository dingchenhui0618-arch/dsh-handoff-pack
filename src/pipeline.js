// Every filesystem and git read a handoff pack needs, and nothing else.
//
// This module does not decide where evidence belongs and does not write the
// page: it measures what is on disk and hands the facts to model.js (the rules)
// and render.js (the page). Two properties matter more than the features:
//
//   1. A path never leaves the project directory. A `..` segment or an absolute
//      path is refused *before* any read is attempted, and it is refused as a
//      fact ("exists: false, error: …") rather than by throwing, so the item
//      still shows up on the page marked 未确认 instead of vanishing.
//   2. A file too large to inline, or one the total inline budget cannot afford,
//      is reported as truncated. Never silently dropped, never silently
//      included: the page has to be able to say which it was.
//
// Zero dependencies: node: builtins plus the two sibling rule modules.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, extname, isAbsolute, join, resolve, sep } from 'node:path'
import {
  MAX_INLINE_BYTES,
  MAX_TOTAL_INLINE_BYTES,
  buildPack,
  normalizeManifest,
  redact,
  redactDocument,
} from './model.js'
import { parseTokenSources } from './tokens.js'
import { renderMarkdown, renderPack } from './render.js'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')

export const GENERATOR = Object.freeze({ name: pkg.name, version: pkg.version })

// Raster formats we are willing to inline. A browser will render all four from
// a data: URI; anything else (SVG included) stays a measured file only.
const RASTER_MIME = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
})

// Non-raster text gets a mime so pack.json records what the file was, but it is
// never inlined: the page is a picture book, not a file browser.
const TEXT_MIME = Object.freeze({
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  cjs: 'text/javascript',
  html: 'text/html',
  yml: 'text/yaml',
  yaml: 'text/yaml',
  svg: 'image/svg+xml',
})

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function codeOf(error) {
  return error && error.code ? String(error.code) : String((error && error.message) || error)
}

function isoOf(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : new Date().toISOString()
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  return new Date().toISOString()
}

function toDate(value) {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    if (Number.isFinite(parsed.getTime())) return parsed
  }
  return new Date()
}

function stamp(date) {
  const pad = (n) => String(n).padStart(2, '0')
  return String(date.getFullYear()) + pad(date.getMonth() + 1) + pad(date.getDate()) + '-' +
    pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds())
}

/**
 * Resolve a manifest-relative path, refusing anything that could leave `dir`.
 *
 * `..` is refused even when it would happen to resolve back inside the project:
 * the rule is cheap to state and cheap to audit, and a reader of the pack should
 * never have to reason about which traversal was "fine this time".
 *
 * @returns {string|undefined} absolute path, or undefined when refused
 */
function insidePath(dir, file) {
  const value = typeof file === 'string' ? file.trim() : ''
  if (value.length === 0) return undefined
  if (isAbsolute(value)) return undefined
  if (/^[A-Za-z]:/.test(value)) return undefined
  if (value.startsWith('\\\\') || value.startsWith('//')) return undefined
  if (value.split(/[\\/]+/).includes('..')) return undefined
  const base = resolve(dir)
  const target = resolve(base, value)
  const lower = target.toLowerCase()
  const baseLower = base.toLowerCase()
  if (lower !== baseLower && !lower.startsWith(baseLower + sep) && !lower.startsWith(baseLower + '/')) {
    return undefined
  }
  return target
}

/** PNG dimensions from the IHDR: the size is a measurement, not a report. */
export function pngSize(bytes) {
  if (!bytes || bytes.length < 24) return undefined
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== signature[i]) return undefined
  }
  if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') return undefined
  const u32 = (at) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
  return { width: u32(16), height: u32(20) }
}

/** JPEG dimensions: walk the marker chain until the first SOFn frame header. */
export function jpegSize(bytes) {
  if (!bytes || bytes.length < 4) return undefined
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined
  let offset = 2
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = bytes[offset + 1]
    // Standalone markers carry no length payload.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) {
      offset += marker === 0xff ? 1 : 2
      continue
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2) return undefined
    // SOF0..SOF15, minus DHT (c4), JPG (c8) and DAC (cc), which are not frames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6]
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8]
      return { width, height }
    }
    offset += 2 + length
  }
  return undefined
}

/**
 * Read the project manifest.
 *
 * @param {string} dir project root
 * @param {string} [manifestPath] absolute, or relative to `dir`; defaults to `<dir>/handoff.json`
 * @returns {{raw: object, path: string}}
 */
export function readManifest(dir, manifestPath) {
  const base = resolve(String(dir || '.'))
  const requested = typeof manifestPath === 'string' && manifestPath.trim().length > 0
    ? manifestPath.trim()
    : join(base, 'handoff.json')
  const target = isAbsolute(requested) ? requested : resolve(base, requested)

  let text
  try {
    text = readFileSync(target, 'utf8')
  } catch (error) {
    const code = codeOf(error)
    if (code === 'ENOENT') {
      throw new Error('读不到 manifest：' + target + '（文件不存在）。在项目根放一份 handoff.json，或把 manifest 参数指向实际文件。')
    }
    if (code === 'EISDIR') throw new Error('manifest 指向的是目录：' + target)
    throw new Error('读不到 manifest：' + target + '（' + code + '）')
  }

  let raw
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw new Error('manifest 不是合法 JSON：' + target + '（' + String((error && error.message) || error) + '）')
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('manifest 顶层必须是一个对象：' + target)
  }
  return { raw, path: target }
}

/**
 * Read-only git facts. Never throws: a missing repo, a repo with no commit, or a
 * missing git binary all mean "no commit to cite", which is itself a fact the
 * page renders in red.
 *
 * @returns {{hash: string, short: string, subject: string, branch: string, dirty: boolean, at: string}|undefined}
 */
export function gitInfo(dir) {
  const cwd = resolve(String(dir || '.'))
  const run = (args) => execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  })
  try {
    const hash = run(['rev-parse', 'HEAD']).trim()
    if (hash.length === 0) return undefined
    const subject = run(['log', '-1', '--format=%s']).trim()
    const branch = run(['rev-parse', '--abbrev-ref', 'HEAD']).trim()
    const dirty = run(['status', '--porcelain']).trim().length > 0
    return { hash, short: hash.slice(0, 7), subject, branch, dirty, at: new Date().toISOString() }
  } catch (error) {
    return undefined
  }
}

/**
 * Measure one evidence item.
 *
 * `limits` is shared across the items of one pack and is mutated: `inlineBytes`
 * accumulates the data-URI characters already committed, so the total budget is
 * enforced across the whole page rather than per file.
 *
 * @param {string} dir project root
 * @param {{file?: string}} item evidence item as normalised by model.js
 * @param {{maxFileBytes?: number, maxTotalInlineBytes?: number, inlineBytes?: number}} [limits]
 */
export function measureEvidence(dir, item, limits) {
  const options = limits && typeof limits === 'object' ? limits : {}
  const maxFileBytes = Number.isFinite(options.maxFileBytes) && options.maxFileBytes > 0
    ? options.maxFileBytes
    : MAX_INLINE_BYTES
  const maxTotal = Number.isFinite(options.maxTotalInlineBytes) && options.maxTotalInlineBytes > 0
    ? options.maxTotalInlineBytes
    : MAX_TOTAL_INLINE_BYTES
  const used = Number.isFinite(options.inlineBytes) && options.inlineBytes > 0 ? options.inlineBytes : 0

  const facts = {
    exists: false,
    bytes: undefined,
    width: undefined,
    height: undefined,
    sha256: undefined,
    mime: undefined,
    dataUri: undefined,
    error: undefined,
    truncated: false,
  }

  const file = typeof (item && item.file) === 'string' ? item.file.trim() : ''
  if (file.length === 0) {
    facts.error = '条目没有声明 file'
    return facts
  }

  const target = insidePath(dir, file)
  if (target === undefined) {
    facts.error = file + '：路径不允许逃出项目目录'
    return facts
  }

  let info
  try {
    info = statSync(target)
  } catch (error) {
    facts.error = file + '：读取失败（' + codeOf(error) + '）'
    return facts
  }
  if (!info.isFile()) {
    facts.error = file + '：不是一个文件'
    return facts
  }

  facts.exists = true
  facts.bytes = info.size
  const ext = extname(target).slice(1).toLowerCase()
  const raster = RASTER_MIME[ext]
  facts.mime = raster || TEXT_MIME[ext] || 'application/octet-stream'

  if (raster === undefined) {
    // Nothing to inline, but the hash is still a measurement worth recording.
    if (info.size <= maxFileBytes) {
      try {
        facts.sha256 = sha256(readFileSync(target))
      } catch (error) {
        facts.error = file + '：读取失败（' + codeOf(error) + '）'
      }
    }
    return facts
  }

  if (info.size > maxFileBytes) {
    facts.truncated = true
    facts.error = file + '：' + String(info.size) + ' 字节，超过单文件内联上限 ' + String(maxFileBytes) + ' 字节，未内联'
    return facts
  }

  let bytes
  try {
    bytes = readFileSync(target)
  } catch (error) {
    facts.error = file + '：读取失败（' + codeOf(error) + '）'
    return facts
  }
  facts.bytes = bytes.length
  facts.sha256 = sha256(bytes)
  const size = ext === 'png' ? pngSize(bytes) : (ext === 'jpg' || ext === 'jpeg') ? jpegSize(bytes) : undefined
  if (size !== undefined) {
    facts.width = size.width
    facts.height = size.height
  }

  const dataUri = 'data:' + raster + ';base64,' + bytes.toString('base64')
  if (used + dataUri.length > maxTotal) {
    facts.truncated = true
    facts.error = file + '：总内联预算已用尽（已用 ' + String(used) + ' / ' + String(maxTotal) + ' 字符），未内联'
    return facts
  }

  facts.dataUri = dataUri
  options.inlineBytes = used + dataUri.length
  return facts
}

/**
 * Read one text source (PRD, token file) that lives inside the project.
 *
 * These are prose and token files, not assets: 512 KB of CSS or Markdown is
 * already an unusual handoff, and a larger one is more likely a mistake or a
 * minified bundle than a document. The cap is enforced before the read, so an
 * oversized file is never pulled into memory — it is reported, and the existing
 * unreadable -> notes -> problems path makes the gap visible on the page.
 */
const MAX_TEXT_SOURCE_BYTES = 512 * 1024

function readSource(dir, relativePath) {
  const target = insidePath(dir, relativePath)
  if (target === undefined) return { error: '路径不允许逃出项目目录' }
  let info
  try {
    info = statSync(target)
  } catch (error) {
    return { error: codeOf(error) }
  }
  if (!info.isFile()) return { error: '不是一个文件' }
  if (info.size > MAX_TEXT_SOURCE_BYTES) {
    return { error: '文件 ' + String(info.size) + ' 字节，超过文本源上限 512 KB' }
  }
  try {
    return { text: readFileSync(target, 'utf8'), path: target }
  } catch (error) {
    return { error: codeOf(error) }
  }
}

/**
 * Collect one pack: manifest -> measurements -> PRD -> tokens -> git -> rules.
 *
 * A source that could not be read is never dropped. It lands in `notes` (which
 * the page renders as a notice), in `problems` (which pack.json keeps) and, for
 * tokens, in `tokenSources` as an explicitly unreadable entry — so a short token
 * list can never be mistaken for a complete one.
 *
 * @returns {{pack: object, manifest: object, notes: object[], manifestPath: string, dir: string}}
 */
export function collectPack(input) {
  const options = input && typeof input === 'object' ? input : {}
  const dir = resolve(String(options.dir || '.'))
  const at = isoOf(options.now)
  const limits = Object.assign({
    maxFileBytes: MAX_INLINE_BYTES,
    maxTotalInlineBytes: MAX_TOTAL_INLINE_BYTES,
    inlineBytes: 0,
  }, options.limits && typeof options.limits === 'object' ? options.limits : {})

  const read = readManifest(dir, options.manifestPath)
  const manifest = normalizeManifest(read.raw)
  const notes = []
  const problems = []

  // --- evidence ------------------------------------------------------------
  const evidence = manifest.evidence.map((item) => {
    let facts
    try {
      facts = measureEvidence(dir, item, limits)
    } catch (error) {
      facts = { exists: false, error: '测量失败：' + codeOf(error), truncated: false }
    }
    return { item: item, facts: facts }
  })

  // --- PRD -----------------------------------------------------------------
  let prd
  if (manifest.prdPath.length > 0) {
    const source = readSource(dir, manifest.prdPath)
    if (source.error !== undefined) {
      const message = 'PRD 读不到：' + manifest.prdPath + '（' + source.error + '）'
      notes.push({ level: 'warn', message: message })
      problems.push({ code: 'prd-unreadable', subject: manifest.prdPath, message: message })
    } else {
      const document = redactDocument(source.text)
      prd = {
        path: redact(manifest.prdPath),
        html: renderMarkdown(document.text),
        redactions: document.redactions,
        exempted: document.exempted,
      }
    }
  }

  // --- design tokens -------------------------------------------------------
  const tokenInputs = manifest.tokenPaths.map((path) => {
    const source = readSource(dir, path)
    if (source.error !== undefined) {
      const message = '设计 token 源读不到：' + path + '（' + source.error + '）'
      notes.push({ level: 'warn', message: message })
      problems.push({ code: 'token-source-unreadable', subject: path, message: message })
      return { path: path, error: source.error }
    }
    return { path: path, text: source.text }
  })
  const parsedTokens = parseTokenSources(tokenInputs)
  const tokenSources = tokenInputs.map((source) => (
    source.error === undefined ? source.path : source.path + '（读不到：' + source.error + '）'
  ))

  // --- commit --------------------------------------------------------------
  let commit
  if (manifest.commit !== 'auto' && manifest.commit.length > 0) {
    // A pinned commit is the author's assertion, not something this run measured.
    // `pinned` is what tells the page to say so; without it the masthead would
    // present a string nobody verified as though it had been read out of git.
    commit = {
      hash: manifest.commit,
      short: manifest.commit.slice(0, 7),
      subject: '',
      branch: '',
      dirty: false,
      at: at,
      pinned: true,
    }
  } else {
    commit = gitInfo(dir)
    if (commit === undefined) {
      problems.push({ code: 'no-git-info', message: '这个目录里没有取到 git 提交（不是仓库、没有提交，或者没有 git 可执行文件）' })
    }
  }

  const pack = buildPack({
    manifest: manifest,
    evidence: evidence,
    fields: manifest.fields,
    prd: prd,
    tokens: parsedTokens.tokens,
    tokenSources: tokenSources,
    commit: commit,
    project: { name: manifest.project || basename(dir), dir: redact(dir) },
    generatedAt: at,
    generator: GENERATOR,
    notices: notes,
    problems: problems,
  })

  // buildPack is the rule layer and does not know about token bookkeeping;
  // render.js still has to be able to say "the list was cut off".
  if (parsedTokens.truncated > 0) pack.tokensTruncated = parsedTokens.truncated
  if (parsedTokens.unreadable.length > 0) pack.tokenUnreadable = parsedTokens.unreadable

  return { pack: pack, manifest: manifest, notes: notes, manifestPath: read.path, dir: dir }
}

/**
 * Write the two artifacts of one run: the single-file page and its JSON.
 *
 * @returns {{htmlPath: string, jsonPath: string}}
 */
export function writePack(outDir, pack) {
  const target = resolve(String(outDir || '.'))
  mkdirSync(target, { recursive: true })
  const htmlPath = join(target, 'index.html')
  const jsonPath = join(target, 'pack.json')
  writeFileSync(htmlPath, renderPack(pack), 'utf8')
  writeFileSync(jsonPath, JSON.stringify(pack, null, 2), 'utf8')
  return { htmlPath: htmlPath, jsonPath: jsonPath }
}

let runSequence = 0

/** A run id that sorts by time and cannot collide inside one process. */
function makeId(now) {
  runSequence += 1
  const suffix = Math.random().toString(36).slice(2, 6)
  return stamp(toDate(now)) + '-' + runSequence.toString(36) + suffix
}

/**
 * Collect and write one handoff pack.
 *
 * @param {{dir: string, manifestPath?: string, limits?: object, outRoot?: string, now?: string|Date}} input
 * @returns {{id: string, at: string, dir: string, manifestPath: string, pack: object, html: string, htmlPath: string, jsonPath: string, notes: object[]}}
 */
export function runHandoff(input) {
  const options = input && typeof input === 'object' ? input : {}
  const dir = resolve(String(options.dir || '.'))
  const at = isoOf(options.now)
  const collected = collectPack({
    dir: dir,
    manifestPath: options.manifestPath,
    limits: options.limits,
    now: at,
  })
  const html = renderPack(collected.pack)
  const outRoot = options.outRoot ? resolve(String(options.outRoot)) : join(dir, 'out')
  const id = makeId(at)
  const written = writePack(join(outRoot, id), collected.pack)
  return {
    id: id,
    at: at,
    dir: dir,
    manifestPath: collected.manifestPath,
    pack: collected.pack,
    html: html,
    htmlPath: written.htmlPath,
    jsonPath: written.jsonPath,
    notes: collected.notes,
  }
}
