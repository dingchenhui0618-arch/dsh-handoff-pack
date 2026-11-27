// Renderer tests. The page is the product, so these assert the two properties
// that make a handoff page worth sending: it opens offline, and mock never
// shares a block with real.

import { strict as assert } from 'node:assert'
import test from 'node:test'
import { buildPack, normalizeManifest } from '../src/model.js'
import { renderMarkdown, renderPack } from '../src/render.js'

const DATA_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function makePack(overrides) {
  const manifest = normalizeManifest({
    title: '咖啡订阅 · 交接',
    subtitle: '首屏 + 订阅流程',
    project: 'sample-store',
    evidence: [
      { id: 'real-desktop', kind: 'render', title: '首屏（桌面）', file: 'docs/home-desktop.png', source: 'playwright 1.59 / chromium headless', command: 'python scripts/shoot.py --size 1280x800', at: '2026-11-27T10:03:00+08:00' },
      { id: 'mock-wire', kind: 'mock', title: '首屏概念稿', file: 'docs/wire.png', source: '手绘线框 HTML，经同一 playwright 截图', at: '2026-11-25T20:11:00+08:00' },
      { id: 'unproven', kind: 'render', title: '缺命令的截图', file: 'docs/x.png', source: 'someone', at: '2026-11-26T09:00:00+08:00' },
    ],
    fields: [
      { label: '主色', value: '#1f5c4d', source: 'tokens.css', at: '2026-11-27T10:00:00+08:00', confirmed: true },
      { label: '品牌字体', value: '思源黑体', confirmed: false },
    ],
  })
  const evidence = manifest.evidence.map((item) => ({
    item: item,
    facts: { exists: true, bytes: 240000, width: 2560, height: 1600, sha256: 'c'.repeat(64), dataUri: DATA_URI },
  }))
  const pack = buildPack({
    generatedAt: '2026-11-27T13:00:00+08:00',
    generator: { name: 'dsh-handoff-pack', version: '0.1.0' },
    manifest: manifest,
    evidence: evidence,
    fields: manifest.fields,
    commit: { hash: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', short: 'deadbee', subject: 'feat: sample', branch: 'main', dirty: false },
    prd: { path: 'PRD.md', html: renderMarkdown('# 目标\n\n把首屏讲清楚。'), redactions: 0, exempted: 0 },
    tokens: [{ name: '--color-ink', value: '#16161a', kind: 'color', from: 'tokens.css' }],
    tokenSources: ['tokens.css'],
  })
  return Object.assign(pack, overrides || {})
}

test('the page carries no external reference of any kind', () => {
  const html = renderPack(makePack())
  assert.equal(/<script/i.test(html), false, 'no script tag')
  assert.equal(/<link/i.test(html), false, 'no link tag')
  assert.equal(/@import/i.test(html), false, 'no css import')
  assert.equal(/<iframe|<object|<embed/i.test(html), false, 'no embedded documents')
  assert.equal(/url\(\s*['"]?(?!data:)/i.test(html), false, 'no css url() that is not a data URI')
  const sources = html.match(/\ssrc="([^"]*)"/g) || []
  assert.ok(sources.length > 0, 'images are present')
  for (const source of sources) {
    assert.match(source, /^ src="data:image\//, 'every src is an inlined image: ' + source.slice(0, 40))
  }
  assert.equal(/href="https?:/i.test(html), false, 'no external link target')
})

test('real and mock are separate blocks, and the mock block says what it is', () => {
  const html = renderPack(makePack())
  const mockSection = html.indexOf('block block--mock')
  assert.ok(mockSection > 0, 'a mock block exists')

  const realEntry = html.indexOf('id="ev-real-desktop"')
  const mockEntry = html.indexOf('id="ev-mock-wire"')
  assert.ok(realEntry > 0 && mockEntry > 0)
  assert.ok(realEntry < mockSection, 'the real entry sits before the mock block')
  assert.ok(mockEntry > mockSection, 'the mock entry sits inside the mock block')

  assert.match(html, /Mock \/ 原型/)
  assert.match(html, /不代表真实产品/)
  assert.match(html, /badge badge--mock/)
})

test('an unconfirmed item is rendered with its reasons instead of vanishing', () => {
  const html = renderPack(makePack())
  assert.match(html, /block block--unconfirmed/)
  assert.match(html, /id="ev-unproven"/)
  assert.match(html, /class="reasons"/)
  assert.match(html, /没有可重跑的 command/)
})

test('an unconfirmed field is flagged red with the reason', () => {
  const html = renderPack(makePack())
  assert.match(html, /field--unconfirmed/)
  assert.match(html, /pill--bad">未确认/)
  assert.match(html, /作者未标记为已确认/)
  assert.match(html, /field--confirmed/)
  assert.match(html, /pill--ok">已确认/)
})

test('author text is escaped, so a hostile title cannot become markup', () => {
  const pack = makePack({ title: '<script>alert(1)</script>' })
  const html = renderPack(pack)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.equal(/<script>alert/.test(html), false)
})

test('a missing commit, PRD and token source are stated, not left blank', () => {
  const pack = makePack({ commit: undefined, prd: undefined, tokens: [], tokenSources: [] })
  const html = renderPack(pack)
  assert.match(html, /未取到（无提交 hash）/)
  assert.match(html, /这次交付没有提供 PRD/)
  assert.match(html, /没有提供设计 token 源文件/)
})

test('the page states its own evidence rules, including that it does not judge pixels', () => {
  const html = renderPack(makePack())
  assert.match(html, /本页的证据规则/)
  assert.match(html, /不鉴定像素真伪/)
  assert.match(html, /没有命令就不算真实渲染/)
})

test('markdown: headings, lists, tables and fences render; raw HTML stays text', () => {
  const html = renderMarkdown([
    '# 标题',
    '',
    '- 一',
    '- 二',
    '',
    '| 列 A | 列 B |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '```sh',
    'node --test',
    '```',
    '',
    '<img src=x onerror=alert(1)>',
  ].join('\n'))
  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /<ul><li>一<\/li><li>二<\/li><\/ul>/)
  assert.match(html, /<table class="md-table">/)
  assert.match(html, /<th>列 A<\/th>/)
  assert.match(html, /<pre class="md-code"><code>node --test<\/code><\/pre>/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
})

test('an empty markdown source renders nothing rather than an empty paragraph', () => {
  assert.equal(renderMarkdown(''), '')
  assert.equal(renderMarkdown(undefined), '')
})

test('a commit taken from the manifest is marked as unverified, not shown as measured', () => {
  const pinned = makePack({ commit: { hash: 'abc123def456abc123def456abc123def456abcd', short: 'abc123d', subject: '', branch: '', dirty: false, pinned: true } })
  const html = renderPack(pinned)
  assert.match(html, /未核验/)
  assert.match(html, /manifest 指定/)

  const measured = renderPack(makePack())
  assert.equal(/未核验/.test(measured), false, 'a measured commit carries no such suffix')
})

test('manifest-level problems reach the page, without repeating a notice already shown', () => {
  const pack = makePack()
  const notice = pack.notices[0].message
  pack.problems = [
    { code: 'dup', message: notice },
    { code: 'unknown-kind', message: '条目「x」的 kind 无法识别' },
  ]
  const html = renderPack(pack)
  assert.match(html, /清单问题：条目「x」的 kind 无法识别/)
  const repeats = html.split(notice).length - 1
  assert.equal(repeats, 1, 'the duplicate is not printed twice')
})

test('the document is a complete standalone page', () => {
  const html = renderPack(makePack())
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /<html lang="zh-CN">/)
  assert.match(html, /<meta charset="utf-8">/)
  assert.match(html, /<\/html>\s*$/)
})
