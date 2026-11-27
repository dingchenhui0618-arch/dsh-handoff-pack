// Host half of dsh-handoff-pack.
//
// Two registrations, both removable at runtime:
//
//   * a tool, `handoff_pack`, which measures a project directory and writes one
//     self-contained HTML page plus its JSON;
//   * a prefixed web route, so the panel (and a person) can regenerate the page
//     and read it back without a second copy of the logic.
//
// The route is deliberately narrower than the tool. Its POST body may contain
// exactly one field, `dir`, and that directory must sit inside the configured
// roots. There is no way to send a command, a manifest body or a shell string
// through HTTP: the route never executes anything from the request, and the
// only subprocess this plugin ever starts are the four read-only git queries in
// pipeline.js.
//
// If the web server cannot be used — an older host, a changed route contract —
// the tool still works. The panel is the disposable half.

import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { MAX_INLINE_BYTES, MAX_TOTAL_INLINE_BYTES } from './model.js'
import { runHandoff } from './pipeline.js'

export const name = 'dsh-handoff-pack'
// Both are hard dependencies, and that is a measured decision, not a guess:
//   * `{ required, optional }` is not understood by this host's loader — it reads
//     the object's keys as service names and parks the plugin on "waiting for
//     services: required, optional".
//   * reaching for the web server with `ctx.get('webServer')` alone never
//     resolved it here, so the route silently never registered and the panel
//     404'd while the tool worked.
// Consequence, stated in the README: a profile with no web runtime does not
// activate this plugin at all. The optional-service form would be nicer; it is
// not available in this host.
export const inject = ['webServer', 'tools']

export const ROUTE = '/dsh-handoff-pack'
const MAX_HISTORY = 20
// A `{dir}` body is a few hundred bytes. The cap makes "the request body can
// never carry manifest content or a command" true by construction as well.
const MAX_BODY_BYTES = 8 * 1024

function dshHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.length > 0) return fromEnv
  return join(homedir(), '.dsh')
}

function sendJson(res, status, body) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

/** @returns {Promise<object|undefined>} undefined when the body is not a JSON object */
function readBody(req) {
  return new Promise(function (resolvePromise) {
    let raw = ''
    req.on('data', function (chunk) {
      raw += chunk
      if (raw.length > MAX_BODY_BYTES) {
        req.destroy()
        // Nothing this route accepts comes near the cap, so an oversized body is
        // never read: the handler answers 400 instead of waiting for an end that
        // will not come.
        resolvePromise(undefined)
      }
    })
    req.on('end', function () {
      if (raw.length === 0) {
        resolvePromise({})
        return
      }
      try {
        const parsed = JSON.parse(raw)
        resolvePromise(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined)
      } catch (error) {
        resolvePromise(undefined)
      }
    })
    req.on('error', function () {
      resolvePromise(undefined)
    })
  })
}

/** Route segments below ROUTE; null for anything that is not this prefix. */
function segmentsOf(url) {
  const path = String(url || '').split('?')[0]
  if (path === ROUTE || path === ROUTE + '/') return []
  if (path.indexOf(ROUTE + '/') !== 0) return null
  return path.slice(ROUTE.length + 1).split('/').filter(function (part) { return part.length > 0 })
}

/** Run ids are file names; refuse anything that is not one. */
function safeName(value) {
  const text = String(value || '')
  if (text.length === 0) return undefined
  // Both separators are refused on every platform. On Linux a backslash is a
  // legal filename character, but a run id accepted here can be served on a
  // Windows host, where the same string would become a directory separator.
  if (text.indexOf('/') >= 0 || text.indexOf('\\') >= 0) return undefined
  if (text === '.' || text === '..') return undefined
  if (text.indexOf('..') >= 0) return undefined
  if (text !== basename(text)) return undefined
  return text
}

function sameOrInside(candidate, root) {
  const a = resolve(candidate).toLowerCase()
  const b = resolve(root).toLowerCase()
  if (a === b) return true
  return a.startsWith(b + sep) || a.startsWith(b + '/')
}

/**
 * @param {object} ctx cordis context
 * @param {{dataDir?: string, maxFileBytes?: number, roots?: string[]}} [config]
 */
export function apply(ctx, config) {
  const settings = config && typeof config === 'object' ? config : {}
  const dataDir = typeof settings.dataDir === 'string' && settings.dataDir.length > 0
    ? settings.dataDir
    : join(dshHome(), 'handoff-pack')
  const runsDir = join(dataDir, 'runs')
  const maxFileBytes = Number.isFinite(settings.maxFileBytes) && settings.maxFileBytes > 0
    ? settings.maxFileBytes
    : MAX_INLINE_BYTES
  // The HTTP route only ever collects from these. A string list is accepted as a
  // one-element list because a single-root install is the common case.
  const declaredRoots = Array.isArray(settings.roots)
    ? settings.roots
    : typeof settings.roots === 'string' ? [settings.roots] : []
  const roots = declaredRoots
    .filter(function (entry) { return typeof entry === 'string' && entry.trim().length > 0 })
    .map(function (entry) { return resolve(entry.trim()) })
  // With no configured roots, the harness' own working directory is the only
  // project the panel may generate from. An empty whitelist would make the
  // panel's one button permanently dead, which is not a safer default.
  if (roots.length === 0) roots.push(resolve(process.cwd()))

  const stats = { runs: 0, failed: 0 }
  const history = []
  let latest

  function newLimits() {
    return { maxFileBytes: maxFileBytes, maxTotalInlineBytes: MAX_TOTAL_INLINE_BYTES, inlineBytes: 0 }
  }

  function record(run) {
    const entry = {
      id: run.id,
      at: run.at,
      dir: run.dir,
      manifestPath: run.manifestPath,
      counts: run.pack.counts,
      page: ROUTE + '/view/' + run.id,
      json: ROUTE + '/pack/' + run.id,
    }
    history.push(entry)
    while (history.length > MAX_HISTORY) history.shift()
    latest = entry
    stats.runs += 1
    return entry
  }

  function currentManifestPath() {
    if (latest !== undefined) return latest.manifestPath
    return join(roots[0], 'handoff.json')
  }

  function currentManifestDir() {
    if (latest !== undefined) return latest.dir
    return roots[0]
  }

  function summarise(result) {
    const counts = result.counts || {}
    const lines = [
      '交接页已生成：' + (result.title || '未命名交付'),
      '真实素材 ' + String(counts.real || 0) +
        ' · Mock / 原型 ' + String(counts.mock || 0) +
        ' · 未确认 ' + String(counts.unconfirmed || 0) +
        ' · 未确认字段 ' + String(counts.fieldsUnconfirmed || 0) + '/' + String(counts.fields || 0),
    ]
    const problems = Array.isArray(result.problems) ? result.problems : []
    if (problems.length > 0) lines.push('记录了 ' + String(problems.length) + ' 条问题，逐条写在 pack.json')
    lines.push('页面：' + String(result.page))
    lines.push('本地文件：' + String(result.html))
    return lines.join('\n')
  }

  // --- tool ----------------------------------------------------------------
  ctx.effect(function () {
    return ctx.tools.register({
      name: 'handoff_pack',
      description: [
        '把一个项目目录打成交付交接页：读项目根目录的 handoff.json（或用 manifest 指定另一个路径），',
        '测量每条证据文件是否存在、字节数、像素尺寸与 sha256，把截图内联成 data: URI，读取 PRD 与设计 token 文件，',
        '并取只读 git 信息（当前 HEAD、subject、分支、是否脏）。输出一个可离线打开的单文件 HTML 与一份 pack.json。',
        '证据按规则自动分块：有文件 + 有来源 + 有可解析采集时间的进「真实素材」（声明为 render 的还必须有能重跑的命令）；',
        'kind 为 mock 的单独进「Mock / 原型」；缺任何一条的都进「未确认」，并在页面上写清缺哪一条，绝不静默丢弃。',
        'PRD 与 token 文件里疑似凭据的字符串会被移除，行尾标 handoff-pack:allow 的行按豁免处理并计数。',
        '只读：不写项目目录、不联网、不执行 handoff.json 里的任何字段（git 只跑 rev-parse / log / status）。',
      ].join(''),
      parameters: {
        type: 'object',
        properties: {
          dir: { type: 'string', description: '要打包的项目目录（绝对路径，或相对当前工作目录）。' },
          manifest: { type: 'string', description: 'manifest 路径，默认 <dir>/handoff.json。相对路径按 dir 解析。' },
        },
        required: ['dir'],
        additionalProperties: false,
      },
      output: {
        schema: { type: 'object', description: '这次生成的结果：id、页面路由、本地文件路径与各项计数。' },
        render: function (args, value) {
          if (value === undefined || value === null) return [{ type: 'text', text: '交接页没有生成。' }]
          return [{ type: 'text', text: summarise(value) }]
        },
      },
      // Two runs would race on the same run directory naming and on git state.
      isConcurrencySafe: function () { return false },
      presentCall: function (args) {
        const dir = args !== undefined && args !== null ? args.dir : undefined
        return {
          card: 'generic',
          title: 'handoff_pack',
          kind: 'read',
          rawInput: args,
          locations: typeof dir === 'string' ? [{ path: dir }] : undefined,
        }
      },
      execute: async function (args) {
        const input = args !== undefined && args !== null && typeof args === 'object' ? args : {}
        try {
          const dir = typeof input.dir === 'string' ? input.dir.trim() : ''
          if (dir.length === 0) throw new Error('缺少 dir：请给要打包的项目目录')
          const root = resolve(dir)
          let info
          try {
            info = statSync(root)
          } catch (error) {
            throw new Error('目录不存在：' + dir)
          }
          if (!info.isDirectory()) throw new Error('不是目录：' + dir)
          const manifestPath = typeof input.manifest === 'string' && input.manifest.trim().length > 0
            ? input.manifest.trim()
            : undefined

          const run = runHandoff({
            dir: root,
            manifestPath: manifestPath,
            limits: newLimits(),
            outRoot: runsDir,
            now: new Date().toISOString(),
          })
          const entry = record(run)
          // Deliberately not the pack: it carries the base64 images, and a tool
          // result full of megabytes of data: URIs is useless in a transcript.
          return {
            id: entry.id,
            page: entry.page,
            dir: entry.dir,
            html: run.htmlPath,
            json: run.jsonPath,
            title: run.pack.title,
            generatedAt: run.pack.generatedAt,
            counts: run.pack.counts,
            problems: run.pack.problems,
          }
        } catch (error) {
          stats.failed += 1
          throw new Error('[dsh-handoff-pack] ' + String((error && error.message) || error))
        }
      },
    })
  })

  // --- route ---------------------------------------------------------------
  //
  // Contained on purpose. The web server is read here rather than injected, so a
  // host without one (a headless profile, an older harness) still gets the tool.
  // A missing service, a changed route contract, and a register() that throws all
  // end the same way: no panel, working tool.
  ctx.effect(function () {
    let disposeRoute
    try {
      // Read, never inject: a headless profile has no web server, and waiting for
      // one would keep the tool from mounting at all. No service means no panel,
      // which is a complete plugin rather than a broken one.
      const webServer = ctx.webServer !== undefined && ctx.webServer !== null
        ? ctx.webServer
        : typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
      if (webServer === undefined || webServer === null || typeof webServer.register !== 'function') {
        return function () {}
      }
      disposeRoute = webServer.register({
        kind: 'prefix',
        path: ROUTE,
        handler: async function (req, res) {
          try {
            const parts = segmentsOf(req.url)
            if (parts === null) {
              sendJson(res, 404, { error: 'not found' })
              return
            }

            if (req.method === 'GET' && (parts.length === 0 || (parts.length === 1 && parts[0] === 'state'))) {
              sendJson(res, 200, {
                stats: stats,
                latest: latest,
                history: history.slice().reverse(),
                manifestPath: currentManifestPath(),
                manifestDir: currentManifestDir(),
                roots: roots,
                dataDir: dataDir,
              })
              return
            }

            if (req.method === 'GET' && parts[0] === 'view' && parts.length === 2) {
              const id = safeName(parts[1])
              const file = id === undefined ? undefined : join(runsDir, id, 'index.html')
              if (file === undefined || !existsSync(file)) {
                sendJson(res, 404, { error: '没有这次生成' })
                return
              }
              res.statusCode = 200
              res.setHeader('content-type', 'text/html; charset=utf-8')
              res.setHeader('cache-control', 'no-store')
              res.end(readFileSync(file))
              return
            }

            if (req.method === 'GET' && parts[0] === 'pack' && parts.length === 2) {
              const id = safeName(parts[1])
              const file = id === undefined ? undefined : join(runsDir, id, 'pack.json')
              if (file === undefined || !existsSync(file)) {
                sendJson(res, 404, { error: '没有这次生成' })
                return
              }
              res.statusCode = 200
              res.setHeader('content-type', 'application/json; charset=utf-8')
              res.setHeader('cache-control', 'no-store')
              res.end(readFileSync(file))
              return
            }

            if (req.method === 'POST' && parts.length === 1 && parts[0] === 'generate') {
              const body = await readBody(req)
              if (body === undefined) {
                sendJson(res, 400, { error: '请求体不是合法的 JSON 对象' })
                return
              }
              const extra = Object.keys(body).filter(function (key) { return key !== 'dir' })
              if (extra.length > 0) {
                // This is the rule, not a convenience: a request may name a
                // directory and nothing else. No command, no manifest content.
                sendJson(res, 400, { error: '请求体只接受 dir 一个字段，收到：' + extra.join('、') })
                return
              }
              if (typeof body.dir !== 'string' || body.dir.trim().length === 0) {
                sendJson(res, 400, { error: 'dir 必须是非空字符串' })
                return
              }
              const dir = resolve(body.dir.trim())
              if (!roots.some(function (root) { return sameOrInside(dir, root) })) {
                // Refused before anything is read: the 403 body says nothing
                // about what is in that directory.
                sendJson(res, 403, { error: '目录不在允许的项目根白名单内' })
                return
              }
              let info
              try {
                info = statSync(dir)
              } catch (error) {
                sendJson(res, 400, { error: '目录不存在：' + body.dir })
                return
              }
              if (!info.isDirectory()) {
                sendJson(res, 400, { error: '不是目录：' + body.dir })
                return
              }
              try {
                const run = runHandoff({
                  dir: dir,
                  limits: newLimits(),
                  outRoot: runsDir,
                  now: new Date().toISOString(),
                })
                const entry = record(run)
                sendJson(res, 200, {
                  ok: true,
                  id: entry.id,
                  page: entry.page,
                  json: entry.json,
                  counts: entry.counts,
                })
              } catch (error) {
                stats.failed += 1
                sendJson(res, 400, { error: String((error && error.message) || error) })
              }
              return
            }

            sendJson(res, 404, { error: 'not found' })
          } catch (error) {
            sendJson(res, 500, { error: String((error && error.message) || error) })
          }
        },
      })
    } catch (error) {
      disposeRoute = undefined
    }
    return function () {
      if (typeof disposeRoute === 'function') disposeRoute()
    }
  })
}

/** Exposed for the test suite: the route shape and the path guard are contract. */
export const internals = {
  ROUTE: ROUTE,
  MAX_BODY_BYTES: MAX_BODY_BYTES,
  segmentsOf: segmentsOf,
  safeName: safeName,
  sameOrInside: sameOrInside,
}
