// The I/O half, exercised on real files in real temporary directories.
//
// Nothing here stubs the filesystem: the hashes are compared against a hash this
// test computes itself, the PNG/JPEG sizes are read from headers this test
// builds, and the git facts come from a repository this test creates and commits
// to. A pipeline that lies about what is on disk has to fail these tests.
import test from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  GENERATOR,
  collectPack,
  gitInfo,
  jpegSize,
  measureEvidence,
  pngSize,
  readManifest,
  runHandoff,
  writePack,
} from '../src/pipeline.js'
import { renderPack } from '../src/render.js'

function runGit(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'handoff-pipe-'))
  runGit(dir, ['init', '-q', '-b', 'main'])
  runGit(dir, ['config', 'user.email', 'test@example.invalid'])
  runGit(dir, ['config', 'user.name', 'T'])
  writeFileSync(join(dir, 'index.js'), 'export const x = 1\n')
  runGit(dir, ['add', '-A'])
  runGit(dir, ['commit', '-q', '-m', 'initial commit'])
  return dir
}

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix || 'handoff-tmp-'))
}

/** A PNG header is the whole measurement the pipeline reads, so 33 bytes are a
 *  genuine fixture here — not a stand-in for a real image. */
function pngBytes(width, height) {
  const bytes = new Uint8Array(33)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0, 0, 0, 13], 8)
  bytes.set([0x49, 0x48, 0x44, 0x52], 12)
  const u32 = (at, value) => {
    bytes[at] = (value >>> 24) & 0xff
    bytes[at + 1] = (value >>> 16) & 0xff
    bytes[at + 2] = (value >>> 8) & 0xff
    bytes[at + 3] = value & 0xff
  }
  u32(16, width)
  u32(20, height)
  bytes[24] = 8
  bytes[25] = 6
  return bytes
}

/** SOI + SOF0, enough for the frame-header walk. */
function jpegBytes(width, height) {
  const bytes = new Uint8Array(14)
  bytes.set([0xff, 0xd8], 0)
  bytes.set([0xff, 0xc0], 2)
  bytes[4] = 0x00
  bytes[5] = 0x11
  bytes[6] = 0x08
  bytes[7] = (height >> 8) & 0xff
  bytes[8] = height & 0xff
  bytes[9] = (width >> 8) & 0xff
  bytes[10] = width & 0xff
  return bytes
}

function cleanup(...dirs) {
  for (const dir of dirs) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch (error) {
      // best effort
    }
  }
}

function limits(overrides) {
  return Object.assign({ maxFileBytes: 1024 * 1024, maxTotalInlineBytes: 8 * 1024 * 1024, inlineBytes: 0 }, overrides || {})
}

// --- manifest ---------------------------------------------------------------

test('readManifest 读默认路径，缺文件 / 坏 JSON 给出可读错误', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'handoff.json'), JSON.stringify({ title: '示例' }))
  const found = readManifest(dir)
  assert.equal(found.raw.title, '示例')
  assert.equal(found.path, join(dir, 'handoff.json'))

  // An explicit path is honoured, relative or absolute.
  writeFileSync(join(dir, 'alt.json'), JSON.stringify({ title: '另一个' }))
  assert.equal(readManifest(dir, 'alt.json').raw.title, '另一个')
  assert.equal(readManifest(dir, join(dir, 'alt.json')).raw.title, '另一个')

  assert.throws(() => readManifest(dir, 'nope.json'), /读不到 manifest/)
  writeFileSync(join(dir, 'broken.json'), '{"title":')
  assert.throws(() => readManifest(dir, 'broken.json'), /不是合法 JSON/)
  writeFileSync(join(dir, 'array.json'), '[]')
  assert.throws(() => readManifest(dir, 'array.json'), /顶层必须是一个对象/)
  cleanup(dir)
})

// --- git --------------------------------------------------------------------

test('gitInfo 从真实仓库量出 HEAD、subject、分支、脏状态', () => {
  const repo = makeRepo()
  const before = gitInfo(repo)
  assert.ok(before !== undefined, 'a real repo must produce git facts')
  assert.equal(before.hash, runGit(repo, ['rev-parse', 'HEAD']).trim())
  assert.equal(before.short, before.hash.slice(0, 7))
  assert.equal(before.subject, 'initial commit')
  assert.equal(before.branch, 'main')
  assert.equal(before.dirty, false)
  assert.ok(Number.isFinite(Date.parse(before.at)), 'at is a real timestamp')

  writeFileSync(join(repo, 'index.js'), 'export const x = 2\n')
  assert.equal(gitInfo(repo).dirty, true, 'an uncommitted edit shows up as dirty')
  cleanup(repo)
})

test('gitInfo 对非仓库 / 不存在的目录返回 undefined，绝不抛', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'a.txt'), 'hello')
  assert.equal(gitInfo(dir), undefined)
  assert.equal(gitInfo(join(tmpdir(), 'handoff-not-here-xyz')), undefined)
  cleanup(dir)
})

// --- evidence measurement ---------------------------------------------------

test('measureEvidence 真算 sha256 / 字节数，从文件头读宽高，并内联 data URI', () => {
  const dir = tempDir()
  const png = Buffer.from(pngBytes(1440, 900))
  writeFileSync(join(dir, 'shot.png'), png)
  writeFileSync(join(dir, 'shot.jpg'), Buffer.from(jpegBytes(800, 600)))
  writeFileSync(join(dir, 'notes.md'), '# 说明\n')

  const ledger = limits()
  const shot = measureEvidence(dir, { file: 'shot.png' }, ledger)
  assert.equal(shot.exists, true)
  assert.equal(shot.bytes, png.length)
  assert.equal(shot.mime, 'image/png')
  assert.equal(shot.width, 1440)
  assert.equal(shot.height, 900)
  assert.equal(shot.truncated, false)
  assert.equal(shot.sha256, createHash('sha256').update(png).digest('hex'))
  assert.ok(shot.dataUri.startsWith('data:image/png;base64,'))
  // The page really carries the image: decoding the data URI gives back the file.
  const encoded = shot.dataUri.slice('data:image/png;base64,'.length)
  assert.deepEqual(Buffer.from(encoded, 'base64'), png)
  assert.equal(ledger.inlineBytes, shot.dataUri.length, 'the shared budget is charged')

  const jpg = measureEvidence(dir, { file: 'shot.jpg' }, ledger)
  assert.equal(jpg.mime, 'image/jpeg')
  assert.equal(jpg.width, 800)
  assert.equal(jpg.height, 600)

  const md = measureEvidence(dir, { file: 'notes.md' }, ledger)
  assert.equal(md.exists, true)
  assert.equal(md.dataUri, undefined, 'only raster images are inlined')
  assert.equal(md.truncated, false, 'a non-image is not "truncated"')
  assert.ok(md.sha256, 'its hash is still measured')
  cleanup(dir)
})

test('measureEvidence 拒绝路径穿越与绝对路径，并把它记成事实', () => {
  const base = tempDir()
  const dir = join(base, 'project')
  mkdirSync(dir)
  writeFileSync(join(base, 'outside.png'), Buffer.from(pngBytes(10, 10)))

  const traversal = measureEvidence(dir, { file: '../outside.png' }, limits())
  assert.equal(traversal.exists, false)
  assert.match(traversal.error, /逃出项目目录/)

  const absolute = measureEvidence(dir, { file: join(base, 'outside.png') }, limits())
  assert.equal(absolute.exists, false)
  assert.match(absolute.error, /逃出项目目录/)

  // `..` is refused even when it would resolve back inside the project.
  const sneaky = measureEvidence(dir, { file: 'docs/../outside.png' }, limits())
  assert.equal(sneaky.exists, false)
  assert.match(sneaky.error, /逃出项目目录/)

  const missing = measureEvidence(dir, { file: 'nope.png' }, limits())
  assert.equal(missing.exists, false)
  assert.match(missing.error, /读取失败/)

  const undelcared = measureEvidence(dir, {}, limits())
  assert.equal(undelcared.exists, false)
  assert.match(undelcared.error, /没有声明 file/)
  cleanup(base)
})

test('超过 maxFileBytes 的图片截断：不内联、标 truncated、并写明原因', () => {
  const dir = tempDir()
  const bytes = Buffer.from(pngBytes(2000, 2000))
  writeFileSync(join(dir, 'big.png'), bytes)
  const facts = measureEvidence(dir, { file: 'big.png' }, limits({ maxFileBytes: 16 }))
  assert.equal(facts.exists, true)
  assert.equal(facts.bytes, bytes.length)
  assert.equal(facts.truncated, true)
  assert.equal(facts.dataUri, undefined)
  assert.match(facts.error, /超过单文件内联上限/)
  cleanup(dir)
})

test('总内联预算用尽后，后续图片标 truncated 而不是静默塞进去', () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'a.png'), Buffer.from(pngBytes(20, 20)))
  writeFileSync(join(dir, 'b.png'), Buffer.from(pngBytes(20, 20)))
  const ledger = limits({ maxTotalInlineBytes: 70 })
  const first = measureEvidence(dir, { file: 'a.png' }, ledger)
  assert.ok(first.dataUri, 'the first image fits')
  const second = measureEvidence(dir, { file: 'b.png' }, ledger)
  assert.equal(second.truncated, true)
  assert.equal(second.dataUri, undefined)
  assert.match(second.error, /总内联预算已用尽/)
  cleanup(dir)
})

test('pngSize / jpegSize 只对真的文件头给出尺寸', () => {
  assert.deepEqual(pngSize(Buffer.from(pngBytes(10, 20))), { width: 10, height: 20 })
  assert.equal(pngSize(Buffer.alloc(40, 7)), undefined)
  assert.deepEqual(jpegSize(Buffer.from(jpegBytes(30, 40))), { width: 30, height: 40 })
  assert.equal(jpegSize(Buffer.from([0xff, 0xd8, 0x00])), undefined)
})

// --- collection -------------------------------------------------------------

function makeProject() {
  const dir = makeRepo()
  mkdirSync(join(dir, 'docs'))
  writeFileSync(join(dir, 'docs', 'shot.png'), Buffer.from(pngBytes(1200, 800)))
  writeFileSync(join(dir, 'docs', 'mock.png'), Buffer.from(pngBytes(600, 400)))
  writeFileSync(join(dir, 'prd.md'), [
    '# 交付说明',
    '',
    '首页改版完成，下面是真实渲染。',
    '',
    '- 首屏：`hero` 区',
    '',
    '顺手测试一下脱敏：key = sk-' + 'abcdefghijklmnopqrstuvwxyz012345',
    '',
  ].join('\n'))
  writeFileSync(join(dir, 'tokens.css'), ':root{--color-ink:#16161a;--space-4:16px;--font-ui:"Inter",sans-serif}\n')
  writeFileSync(join(dir, 'handoff.json'), JSON.stringify({
    title: '示例交付',
    subtitle: '一次可核对的交付',
    project: 'demo',
    prd: 'prd.md',
    tokens: ['tokens.css', 'css/missing-tokens.json'],
    evidence: [
      { id: 'r1', kind: 'render', title: '首页', file: 'docs/shot.png', source: 'localhost:5173', at: '2026-11-27T13:00', command: 'node scripts/shot.mjs' },
      { id: 'm1', kind: 'mock', title: '概念稿', file: 'docs/mock.png', source: 'figma', at: '2026-11-27T13:05' },
      { id: 'x1', kind: 'render', title: '缺文件', file: 'docs/missing.png', source: 'localhost', at: '2026-11-27T13:10', command: 'node x.mjs' },
      { id: 'x2', kind: 'render', title: '穿越', file: '../outside.png', source: 'x', at: '2026-11-27T13:11', command: 'node y.mjs' },
    ],
    fields: [
      { label: '价格', value: '¥99', source: 'pricing.md', at: '2026-11-27T13:00', confirmed: true },
      { label: 'SLA', value: '99.9%' },
    ],
  }, null, 2))
  runGit(dir, ['add', '-A'])
  runGit(dir, ['commit', '-q', '-m', 'handoff fixture'])
  return dir
}

test('collectPack 串联 manifest / 证据 / PRD / token / git，并按规则分块', () => {
  const repo = makeProject()
  const collected = collectPack({ dir: repo, now: '2026-11-27T13:20:00.000Z' })
  const pack = collected.pack

  assert.equal(pack.title, '示例交付')
  assert.equal(pack.generatedAt, '2026-11-27T13:20:00.000Z')
  assert.equal(pack.generator.name, GENERATOR.name)

  // One real render, one mock, and the two broken items — none dropped.
  assert.equal(pack.counts.real, 1)
  assert.equal(pack.counts.mock, 1)
  assert.equal(pack.counts.unconfirmed, 2)
  assert.equal(pack.blocks.unconfirmed.length, 2)
  const traversal = pack.blocks.unconfirmed.find((entry) => entry.id === 'x2')
  assert.ok(traversal !== undefined)
  assert.ok(traversal.reasons.some((reason) => reason.includes('逃出项目目录')), JSON.stringify(traversal.reasons))
  const missing = pack.blocks.unconfirmed.find((entry) => entry.id === 'x1')
  assert.ok(missing.reasons.some((reason) => reason.includes('读取失败')))

  // The real card carries the measured facts.
  const real = pack.blocks.real[0]
  assert.equal(real.facts.width, 1200)
  assert.equal(real.facts.height, 800)
  assert.match(real.facts.sha256, /^[0-9a-f]{64}$/)
  assert.ok(real.facts.dataUri.startsWith('data:image/png;base64,'))
  assert.ok(real.facts.dataUri.length > 40)

  // Fields: one confirmed, one not.
  assert.equal(pack.counts.fields, 2)
  assert.equal(pack.counts.fieldsUnconfirmed, 1)

  // PRD: rendered, and the plantable secret is gone.
  assert.ok(pack.prd.html.includes('<h1>交付说明</h1>'))
  assert.ok(pack.prd.redactions >= 1)
  assert.ok(!pack.prd.html.includes('sk-abcdefghijklmnopqrstuvwxyz012345'))

  // Tokens: parsed from CSS, unreadable source visible and recorded.
  assert.ok(pack.tokens.some((token) => token.name === '--color-ink' && token.value === '#16161a'))
  assert.ok(pack.tokenSources.some((source) => source.includes('tokens.css')))
  assert.ok(pack.tokenSources.some((source) => source.includes('missing-tokens.json') && source.includes('读不到')))
  assert.ok(pack.problems.some((problem) => problem.code === 'token-source-unreadable'))
  assert.ok(collected.notes.some((note) => note.level === 'warn' && note.message.includes('missing-tokens.json')))

  // Git facts come from the repo itself.
  assert.equal(pack.commit.hash, runGit(repo, ['rev-parse', 'HEAD']).trim())
  assert.equal(pack.commit.dirty, false)
  cleanup(repo)
})

test('PRD 读不到时在页面记一条，而不是当作没有 PRD', () => {
  const repo = makeProject()
  const manifest = JSON.parse(readFileSync(join(repo, 'handoff.json'), 'utf8'))
  manifest.prd = 'docs/gone.md'
  writeFileSync(join(repo, 'handoff.json'), JSON.stringify(manifest, null, 2))

  const collected = collectPack({ dir: repo })
  assert.equal(collected.pack.prd, undefined)
  assert.ok(collected.pack.problems.some((problem) => problem.code === 'prd-unreadable'))
  assert.ok(collected.notes.some((note) => note.level === 'warn' && note.message.includes('PRD 读不到')))
  cleanup(repo)
})

test('PRD / token 源超过 512 KB 就不读进内存，而是走「读不到」链路', () => {
  const repo = makeProject()
  const oversized = Buffer.alloc(512 * 1024 + 1, 0x61)
  writeFileSync(join(repo, 'huge-prd.md'), oversized)
  writeFileSync(join(repo, 'huge-tokens.css'), oversized)
  const manifest = JSON.parse(readFileSync(join(repo, 'handoff.json'), 'utf8'))
  manifest.prd = 'huge-prd.md'
  manifest.tokens = ['huge-tokens.css', 'tokens.css']
  writeFileSync(join(repo, 'handoff.json'), JSON.stringify(manifest, null, 2))

  const collected = collectPack({ dir: repo })
  assert.equal(collected.pack.prd, undefined, 'an oversized PRD is not read at all')
  assert.ok(collected.pack.tokenSources.some((source) => source.includes('huge-tokens.css') && source.includes('超过文本源上限')))
  assert.ok(collected.pack.tokens.some((token) => token.name === '--color-ink'), 'the readable source is still parsed')
  assert.ok(collected.pack.problems.some((problem) => problem.code === 'prd-unreadable'))
  assert.ok(collected.pack.problems.some((problem) => problem.code === 'token-source-unreadable'))
  assert.ok(collected.notes.some((note) => note.level === 'warn' && note.message.includes('超过文本源上限')))

  // Exactly 512 KB is still a document, not a bundle: it is read.
  writeFileSync(join(repo, 'limit.md'), Buffer.alloc(512 * 1024, 0x61))
  manifest.prd = 'limit.md'
  writeFileSync(join(repo, 'handoff.json'), JSON.stringify(manifest, null, 2))
  assert.ok(collectPack({ dir: repo }).pack.prd.html.length > 0, 'the cap is "over 512 KB", not "512 KB"')
  cleanup(repo)
})

test('manifest 指定的 commit 标成 pinned，实测 commit 不带这个标记', () => {
  const repo = makeProject()
  const auto = collectPack({ dir: repo })
  assert.equal(auto.pack.commit.hash, runGit(repo, ['rev-parse', 'HEAD']).trim())
  assert.equal(auto.pack.commit.pinned, undefined, 'a commit this run measured is not marked as unverified')

  const manifest = JSON.parse(readFileSync(join(repo, 'handoff.json'), 'utf8'))
  const pinnedHash = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'
  manifest.commit = pinnedHash
  writeFileSync(join(repo, 'handoff.json'), JSON.stringify(manifest, null, 2))

  const pinned = collectPack({ dir: repo })
  assert.equal(pinned.pack.commit.hash, pinnedHash)
  assert.equal(pinned.pack.commit.short, pinnedHash.slice(0, 7))
  assert.equal(pinned.pack.commit.pinned, true)
  // And the page says out loud that it was not verified here.
  assert.ok(renderPack(pinned.pack).includes('未核验'), 'a pinned commit is shown as unverified')
  cleanup(repo)
})

test('writePack 落 index.html 与 pack.json，HTML 是自包含页面', () => {
  const repo = makeProject()
  const out = tempDir('handoff-out-')
  const collected = collectPack({ dir: repo })
  const written = writePack(out, collected.pack)

  const html = readFileSync(written.htmlPath, 'utf8')
  const json = JSON.parse(readFileSync(written.jsonPath, 'utf8'))
  assert.equal(written.htmlPath, join(out, 'index.html'))
  assert.equal(written.jsonPath, join(out, 'pack.json'))
  assert.ok(html.includes('示例交付'))
  assert.ok(!/<script/i.test(html), 'the page stays self-contained')
  assert.equal(json.counts.real, collected.pack.counts.real)
  cleanup(repo, out)
})

test('runHandoff 写进 outRoot/<id>/ 并返回 id、html 与两条路径', () => {
  const repo = makeProject()
  const outRoot = tempDir('handoff-runs-')
  const run = runHandoff({ dir: repo, outRoot: outRoot, now: '2026-11-27T13:20:00.000Z' })

  assert.match(run.id, /^\d{8}-\d{6}-[0-9a-z]+$/)
  assert.equal(run.dir, repo)
  assert.equal(run.manifestPath, join(repo, 'handoff.json'))
  assert.equal(run.htmlPath, join(outRoot, run.id, 'index.html'))
  assert.equal(run.jsonPath, join(outRoot, run.id, 'pack.json'))
  assert.ok(run.html.includes('示例交付'))
  assert.equal(readFileSync(run.htmlPath, 'utf8'), run.html)
  assert.equal(JSON.parse(readFileSync(run.jsonPath, 'utf8')).counts.mock, 1)
  cleanup(repo, outRoot)
})

test('两个连续 runHandoff 的 id 不冲突', () => {
  const repo = makeProject()
  const outRoot = tempDir('handoff-runs2-')
  const first = runHandoff({ dir: repo, outRoot: outRoot })
  const second = runHandoff({ dir: repo, outRoot: outRoot })
  assert.notEqual(first.id, second.id)
  assert.ok(readFileSync(second.htmlPath, 'utf8').length > 0)
  cleanup(repo, outRoot)
})
