// Design-token extraction.
//
// A handoff pack has to show the tokens a delivery actually shipped, not a
// screenshot of someone's token docs. This module reads the two shapes that
// cover almost everything in practice:
//
//   * CSS custom properties  (--color-ink: #16161a;)
//   * JSON, including the W3C design-token shape ({ color: { ink: { $value } } })
//
// It extracts values; it never invents one. A source that could not be read is
// reported as unreadable so the page can say so instead of showing a short list
// as if it were complete.

export const MAX_TOKENS = 240

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|lab\([^)]*\)|lch\([^)]*\)|color\([^)]*\)|transparent|currentColor)$/

const NUMBER_RE = /^-?\d*\.?\d+(px|rem|em|%|vh|vw|vmin|vmax|pt|ch|ex|s|ms|deg)?$/i

const LEAF_KEYS = new Set(['value', '$value', 'type', '$type', 'description', 'comment'])

export function classifyValue(value) {
  const text = String(value === undefined || value === null ? '' : value).trim()
  if (text.length === 0) return 'value'
  if (/^var\(/.test(text)) return 'alias'
  if (COLOR_RE.test(text)) return 'color'
  if (NUMBER_RE.test(text)) return 'number'
  return 'value'
}

export function isColorToken(token) {
  return token !== undefined && token !== null && token.kind === 'color' && COLOR_RE.test(String(token.value))
}

export function parseCssTokens(text) {
  const tokens = []
  if (typeof text !== 'string' || text.length === 0) return tokens
  const re = /(--[A-Za-z0-9_-]+)\s*:\s*([^;}]+)/g
  let match = re.exec(text)
  while (match !== null) {
    const value = match[2].trim().replace(/\s+/g, ' ')
    if (value.length > 0) tokens.push({ name: match[1], value: value, kind: classifyValue(value) })
    match = re.exec(text)
  }
  return tokens
}

function isLeaf(node) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return false
  const keys = Object.keys(node)
  if (keys.length === 0) return false
  if (!('value' in node) && !('$value' in node)) return false
  return keys.every((key) => LEAF_KEYS.has(key))
}

export function parseJsonTokens(text) {
  const tokens = []
  if (typeof text !== 'string' || text.length === 0) return tokens
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    return tokens
  }
  const walk = (node, path) => {
    if (tokens.length >= MAX_TOKENS) return
    if (node === null || node === undefined) return
    if (isLeaf(node)) {
      const raw = 'value' in node ? node.value : node.$value
      if (typeof raw === 'string' || typeof raw === 'number') {
        const value = String(raw)
        tokens.push({ name: path, value: value, kind: classifyValue(value) })
      }
      return
    }
    if (typeof node === 'string' || typeof node === 'number') {
      const value = String(node)
      tokens.push({ name: path, value: value, kind: classifyValue(value) })
      return
    }
    if (typeof node === 'object') {
      for (const key of Object.keys(node)) {
        const next = path.length === 0 ? key : path + '-' + key
        walk(node[key], next)
      }
    }
  }
  walk(data, '')
  return tokens
}

// sources: [{ path, text?, error? }] — the host reads the files, this parses.
export function parseTokenSources(sources) {
  const tokens = []
  const unreadable = []
  const seen = new Set()
  let truncated = 0
  const list = Array.isArray(sources) ? sources : []

  for (const source of list) {
    const path = source && typeof source.path === 'string' ? source.path : ''
    const text = source && typeof source.text === 'string' ? source.text : undefined
    if (text === undefined) {
      unreadable.push({ path: path, error: source && source.error ? String(source.error) : '读不到' })
      continue
    }
    const looksJson = /\.json$/i.test(path) || /^[[{]/.test(text.trim())
    const found = looksJson ? parseJsonTokens(text) : parseCssTokens(text)
    for (const token of found) {
      const key = token.name + '\u0000' + token.value
      if (seen.has(key)) continue
      seen.add(key)
      if (tokens.length >= MAX_TOKENS) {
        truncated += 1
        continue
      }
      tokens.push({ name: token.name, value: token.value, kind: token.kind, from: path })
    }
  }

  return { tokens: tokens, unreadable: unreadable, truncated: truncated }
}
