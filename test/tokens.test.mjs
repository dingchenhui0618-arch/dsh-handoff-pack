// Token extraction tests.
import { strict as assert } from 'node:assert'
import test from 'node:test'
import { classifyValue, isColorToken, MAX_TOKENS, parseTokenSources } from '../src/tokens.js'

test('CSS custom properties are extracted with a kind', () => {
  const { tokens } = parseTokenSources([{
    path: 'tokens.css',
    text: ':root{--color-ink:#16161a; --space-1:4px; --radius:10px; --shadow:0 1px 2px rgba(0,0,0,.1)}',
  }])
  const byName = new Map(tokens.map((token) => [token.name, token]))
  assert.equal(byName.get('--color-ink').kind, 'color')
  assert.equal(byName.get('--space-1').kind, 'number')
  assert.equal(byName.get('--shadow').kind, 'value')
  assert.equal(byName.get('--color-ink').from, 'tokens.css')
})

test('var() references are aliases, not colours', () => {
  assert.equal(classifyValue('var(--color-ink)'), 'alias')
  assert.equal(classifyValue('#fff'), 'color')
  assert.equal(classifyValue('oklch(0.6 0.1 150)'), 'color')
  assert.equal(isColorToken({ kind: 'color', value: '#fff' }), true)
  assert.equal(isColorToken({ kind: 'color', value: 'not-a-colour' }), false, 'never emit a swatch for an unparseable value')
})

test('the W3C design-token JSON shape is flattened to leaf values', () => {
  const text = JSON.stringify({
    color: { ink: { $value: '#16161a', $type: 'color' }, paper: { $value: '#f7f7f5', $type: 'color' } },
    space: { one: { value: '4px' } },
    plain: '#ff0000',
  })
  const { tokens } = parseTokenSources([{ path: 'tokens.json', text: text }])
  const byName = new Map(tokens.map((token) => [token.name, token.value]))
  assert.equal(byName.get('color-ink'), '#16161a')
  assert.equal(byName.get('space-one'), '4px')
  assert.equal(byName.get('plain'), '#ff0000')
})

test('a JSON document that is not JSON is reported unreadable rather than guessed', () => {
  const result = parseTokenSources([
    { path: 'broken.json', text: '{ not json' },
    { path: 'missing.css', error: 'ENOENT' },
  ])
  assert.equal(result.tokens.length, 0)
  assert.equal(result.unreadable.length, 1, 'the unread one is reported')
  assert.equal(result.unreadable[0].path, 'missing.css')
})

test('duplicates across sources collapse, and the source is recorded', () => {
  const result = parseTokenSources([
    { path: 'a.css', text: '--color-ink:#111111;' },
    { path: 'b.css', text: '--color-ink:#111111;' },
  ])
  assert.equal(result.tokens.length, 1)
  assert.equal(result.tokens[0].from, 'a.css')
})

test('token count is capped instead of producing an unbounded page', () => {
  const lines = []
  for (let index = 0; index < MAX_TOKENS + 20; index += 1) lines.push('--t' + index + ':#000000;')
  const result = parseTokenSources([{ path: 'many.css', text: ':root{' + lines.join('') + '}' }])
  assert.equal(result.tokens.length, MAX_TOKENS)
  assert.equal(result.truncated, 20)
})
