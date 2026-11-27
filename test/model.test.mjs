// Rules-layer tests.
//
// These pin the thing the plugin is actually for: no item reaches the "real"
// block without a file, a source, a timestamp — and for a render, a command
// that reproduces it. A missing piece must name itself, never disappear.

import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  BUCKET,
  buildPack,
  bucketEvidence,
  fieldState,
  isTimestamp,
  normalizeManifest,
  redact,
  redactDocument,
} from '../src/model.js'

function item(overrides) {
  return Object.assign({
    id: 'e1',
    kind: 'render',
    declaredKind: 'render',
    title: '首页',
    file: 'docs/home.png',
    source: 'playwright 1.59 / chromium headless',
    command: 'python scripts/shoot.py --file index.html --out docs/home.png --size 1280x800',
    at: '2026-11-27T10:03:00+08:00',
    viewport: '1280x800',
    note: '',
    alt: '',
  }, overrides)
}

const present = { exists: true, bytes: 240000, width: 2560, height: 1600, sha256: 'a'.repeat(64) }

// ---- redaction ------------------------------------------------------------

test('redaction removes token shapes and leaves no prefix behind', () => {
  const github = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'
  const openai = 'sk-' + 'x'.repeat(32)
  const aws = 'AKIA' + 'ABCDEFGHIJKLMNOP'
  const text = ['token ' + github, 'key ' + openai, 'aws ' + aws].join('\n')
  const out = redact(text)
  for (const secret of [github, openai, aws]) {
    assert.equal(out.includes(secret), false, 'the secret itself is gone')
    assert.equal(out.includes(secret.slice(0, 8)), false, 'no usable prefix remains')
  }
  assert.match(out, /已移除/)
})

test('redaction removes a private key block whole, not line by line', () => {
  const block = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\nmore\n-----END RSA PRIVATE KEY-----'
  const out = redact('在这里：\n' + block + '\n结束')
  assert.equal(out.includes('MIIEowIBAAKCAQEA'), false)
  assert.match(out, /已移除的私钥块/)
  assert.match(out, /结束/)
})

test('redaction removes inline credentials in connection strings and assignments', () => {
  const out = redact('postgres://app:hunter2hunter2@db.internal/x\nDB_PASSWORD=supersecretvalue')
  assert.equal(out.includes('hunter2hunter2'), false)
  assert.equal(out.includes('supersecretvalue'), false)
  assert.match(out, /postgres:\/\/\[已移除\]@db\.internal/)
})

test('redaction normalises the home directory out of paths', () => {
  assert.match(redact('C:\\Users\\someone\\projects\\a'), /^~\\projects\\a$/)
})

test('document redaction counts every replacement, and the allow marker is explicit and counted', () => {
  const source = [
    '普通一行',
    'key: sk-' + 'y'.repeat(32),
    '示例：API_TOKEN=demo-value-not-real handoff-pack:allow',
  ].join('\n')
  const result = redactDocument(source)
  assert.equal(result.redactions, 1)
  assert.equal(result.exempted, 1)
  assert.equal(result.text.includes('demo-value-not-real'), true, 'the marked line is kept as written')
  assert.equal(result.text.includes('handoff-pack:allow'), false, 'the marker itself is stripped from the page')
})

// ---- timestamps -----------------------------------------------------------

test('a date without a clock time is not a capture time', () => {
  assert.equal(isTimestamp('2026-11-27'), false)
  assert.equal(isTimestamp('2026-11-27T10:03'), true)
  assert.equal(isTimestamp('2026-11-27T10:03:00+08:00'), true)
  assert.equal(isTimestamp('昨天'), false)
  assert.equal(isTimestamp(''), false)
})

// ---- bucketing ------------------------------------------------------------

test('a fully-provenanced render lands in the real block', () => {
  const verdict = bucketEvidence(item(), present)
  assert.equal(verdict.bucket, BUCKET.REAL)
  assert.deepEqual(verdict.reasons, [])
})

test('a render with no reproduce command is unconfirmed, and the reason names the command', () => {
  const verdict = bucketEvidence(item({ command: '' }), present)
  assert.equal(verdict.bucket, BUCKET.UNCONFIRMED)
  assert.equal(verdict.reasons.some((r) => /command/.test(r)), true)
})

test('an asset needs no command but still needs source and time', () => {
  assert.equal(bucketEvidence(item({ kind: 'asset', declaredKind: 'asset', command: '' }), present).bucket, BUCKET.REAL)
  assert.equal(bucketEvidence(item({ kind: 'asset', declaredKind: 'asset', command: '', at: '' }), present).bucket, BUCKET.UNCONFIRMED)
})

test('a mock with provenance is mock, never real', () => {
  const verdict = bucketEvidence(item({ kind: 'mock', declaredKind: 'mock', command: '' }), present)
  assert.equal(verdict.bucket, BUCKET.MOCK)
})

test('missing file, missing source and missing time each land in unconfirmed with a named reason', () => {
  const noFile = bucketEvidence(item(), { exists: false, error: 'ENOENT' })
  assert.equal(noFile.bucket, BUCKET.UNCONFIRMED)
  assert.match(noFile.reasons.join(' '), /读不到/)

  const noSource = bucketEvidence(item({ source: '' }), present)
  assert.match(noSource.reasons.join(' '), /source/)

  const noTime = bucketEvidence(item({ at: '2026-11-27' }), present)
  assert.match(noTime.reasons.join(' '), /at/)
})

test('an over-budget file is unconfirmed rather than silently dropped', () => {
  const verdict = bucketEvidence(item(), { exists: true, bytes: 99 * 1024 * 1024, truncated: true })
  assert.equal(verdict.bucket, BUCKET.UNCONFIRMED)
  assert.match(verdict.reasons.join(' '), /内联上限/)
})

test('an unknown kind never reaches the real block', () => {
  const verdict = bucketEvidence(item({ kind: undefined, declaredKind: 'screenshot' }), present)
  assert.equal(verdict.bucket, BUCKET.UNCONFIRMED)
  assert.match(verdict.reasons.join(' '), /kind/)
})

// ---- fields ---------------------------------------------------------------

test('a field is confirmed only with the flag, a source and a time', () => {
  assert.equal(fieldState({ label: 'a', declared: true, source: 'tokens.css', at: '2026-11-27T10:00' }).status, 'confirmed')

  const noFlag = fieldState({ label: 'a', declared: false, source: 'tokens.css', at: '2026-11-27T10:00' })
  assert.equal(noFlag.status, 'unconfirmed')
  assert.match(noFlag.reasons.join(' '), /未标记/)

  const noSource = fieldState({ label: 'a', declared: true, at: '2026-11-27T10:00' })
  assert.match(noSource.reasons.join(' '), /source/)

  const noTime = fieldState({ label: 'a', declared: true, source: 'tokens.css' })
  assert.match(noTime.reasons.join(' '), /at/)
})

// ---- manifest -------------------------------------------------------------

test('an unknown kind and an empty evidence list are reported, not thrown', () => {
  const manifest = normalizeManifest({
    title: 'x',
    evidence: [{ kind: 'screenshot', title: '奇怪条目', file: 'a.png' }],
    fields: [{ value: '没有 label' }],
  })
  assert.equal(manifest.evidence.length, 1)
  assert.equal(manifest.evidence[0].kind, undefined)
  assert.equal(manifest.fields.length, 0)
  assert.equal(manifest.problems.some((p) => p.code === 'unknown-kind'), true)
  assert.equal(manifest.problems.some((p) => p.code === 'no-evidence'), false, 'one item is still evidence')
  assert.equal(normalizeManifest({}).problems.some((p) => p.code === 'no-evidence'), true)
})

// ---- assembly -------------------------------------------------------------

test('buildPack partitions exactly once per item and counts each block', () => {
  const manifest = normalizeManifest({
    title: '示例交付',
    evidence: [
      { id: 'r', kind: 'render', title: '桌面', file: 'a.png', source: 's', command: 'c', at: '2026-11-27T10:00' },
      { id: 'm', kind: 'mock', title: '线框', file: 'b.png', source: 's', at: '2026-11-27T10:00' },
      { id: 'u', kind: 'render', title: '缺命令', file: 'c.png', source: 's', at: '2026-11-27T10:00' },
    ],
    fields: [
      { label: '主色', value: '#1f5c4d', source: 'tokens.css', at: '2026-11-27T10:00', confirmed: true },
      { label: '字体', value: '思源黑体', confirmed: false },
    ],
  })
  const evidence = manifest.evidence.map((entry) => ({
    item: entry,
    facts: { exists: true, bytes: 1200, width: 390, height: 844, sha256: 'b'.repeat(64), dataUri: 'data:image/png;base64,AAAA' },
  }))
  const pack = buildPack({ generatedAt: '2026-11-27T13:00:00+08:00', manifest: manifest, evidence: evidence, fields: manifest.fields })

  assert.equal(pack.counts.real, 1)
  assert.equal(pack.counts.mock, 1)
  assert.equal(pack.counts.unconfirmed, 1)
  assert.equal(pack.counts.fields, 2)
  assert.equal(pack.counts.fieldsUnconfirmed, 1)
  assert.deepEqual(pack.blocks.real.map((e) => e.id), ['r'])
  assert.deepEqual(pack.blocks.mock.map((e) => e.id), ['m'])
  assert.deepEqual(pack.blocks.unconfirmed.map((e) => e.id), ['u'])
  assert.equal(pack.blocks.real[0].size, '1.2 KB')
})

test('buildPack announces mock and unconfirmed content instead of letting it pass quietly', () => {
  const manifest = normalizeManifest({
    title: 'x',
    evidence: [
      { id: 'm', kind: 'mock', title: '线框', file: 'b.png', source: 's', at: '2026-11-27T10:00' },
      { id: 'u', kind: 'render', title: '缺命令', file: 'c.png', source: 's', at: '2026-11-27T10:00' },
    ],
    fields: [{ label: '字体', value: 'x', confirmed: false }],
  })
  const pack = buildPack({
    generatedAt: '2026-11-27T13:00:00+08:00',
    manifest: manifest,
    evidence: manifest.evidence.map((entry) => ({ item: entry, facts: { exists: true } })),
    fields: manifest.fields,
  })
  const messages = pack.notices.map((notice) => notice.message).join('\n')
  assert.match(messages, /Mock \/ 原型/)
  assert.match(messages, /未确认/)
  assert.equal(pack.notices.some((notice) => notice.level === 'warn'), true)
})
