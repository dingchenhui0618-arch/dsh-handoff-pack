#!/usr/bin/env node
// Standalone CLI: the same pipeline the plugin tool runs, without a harness.
//
//   node scripts/handoff.mjs --dir <项目> [--manifest <path>] [--out <html>]
//
// It imports the build output (../lib/), not src/, so what a user runs from the
// command line is exactly what ships. Arguments are validated before that import
// so a usage error exits 2 with a readable message even before a build exists.
//
// Exit codes: 0 success, 2 bad arguments / unreadable or invalid manifest.

import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const USAGE = [
  '用法：node scripts/handoff.mjs --dir <项目目录> [选项]',
  '',
  '  --dir, -d <目录>       要打包的项目目录（必填）',
  '  --manifest <路径>      handoff.json 的路径；默认 <项目>/handoff.json',
  '  --out, -o <文件>       输出的 HTML；默认 <项目>/out/handoff.html',
  '  --help, -h             显示这段说明',
  '',
  '退出码：0 成功；2 参数错误或 manifest 读不到 / 不是合法 JSON。',
].join('\n')

function fail(message) {
  console.error('错误：' + message)
  console.error('')
  console.error(USAGE)
  process.exit(2)
}

const args = { dir: '', manifest: '', out: '', help: false }
const unknown = []
const argv = process.argv.slice(2)

for (let index = 0; index < argv.length; index += 1) {
  const raw = argv[index]
  let name = raw
  let inlineValue = ''
  const equals = raw.indexOf('=')
  if (raw.startsWith('--') && equals > 0) {
    name = raw.slice(0, equals)
    inlineValue = raw.slice(equals + 1)
  }
  const value = () => {
    if (inlineValue.length > 0) return inlineValue
    index += 1
    return argv[index] === undefined ? '' : argv[index]
  }
  if (name === '--help' || name === '-h') {
    args.help = true
  } else if (name === '--dir' || name === '-d') {
    args.dir = value()
  } else if (name === '--manifest') {
    args.manifest = value()
  } else if (name === '--out' || name === '-o') {
    args.out = value()
  } else {
    unknown.push(raw)
  }
}

if (args.help) {
  console.log(USAGE)
  process.exit(0)
}
if (unknown.length > 0) fail('不认识的参数：' + unknown.join(' ') + '。运行 --help 看用法。')
if (args.dir.trim().length === 0) fail('缺少 --dir：要打包哪个项目目录？')
const dir = resolve(args.dir.trim())
let info
try {
  info = statSync(dir)
} catch (error) {
  fail('目录不存在：' + dir)
}
if (!info.isDirectory()) fail('不是目录：' + dir)
const outPath = args.out.trim().length > 0 ? resolve(args.out.trim()) : join(dir, 'out', 'handoff.html')

let pipeline
let render
try {
  pipeline = await import('../lib/pipeline.js')
  render = await import('../lib/render.js')
} catch (error) {
  console.error('错误：读不到构建产物 ../lib/（' + String((error && error.message) || error) + '）。')
  console.error('先运行 node scripts/build.mjs 生成 lib/，再重试。')
  process.exit(2)
}

let collected
try {
  collected = pipeline.collectPack({
    dir: dir,
    manifestPath: args.manifest.trim().length > 0 ? args.manifest.trim() : undefined,
    now: new Date().toISOString(),
  })
} catch (error) {
  console.error('错误：' + String((error && error.message) || error))
  process.exit(2)
}

const html = render.renderPack(collected.pack)
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, html, 'utf8')

const counts = collected.pack.counts
const notes = collected.notes || []
console.log('交接页：' + collected.pack.title)
console.log('真实素材 ' + counts.real + ' · Mock / 原型 ' + counts.mock + ' · 未确认 ' + counts.unconfirmed +
  ' · 未确认字段 ' + counts.fieldsUnconfirmed + '/' + counts.fields)
for (const note of notes) console.log((note.level === 'warn' ? '注意：' : '说明：') + note.message)
if (counts.unconfirmed > 0) console.log('未确认条目已保留在页面里，各自写明了缺哪一条。')
console.log('输出：' + outPath)
process.exit(0)
