// The host half is driven through a stub cordis Context, the way the harness
// drives it: a real tool registration, a real HTTP handler, and a real project
// directory on disk.
//
// The tests that matter most here are the refusals. The route is the only part
// of this plugin another program can reach, so what it does with a body that
// carries a command, with a directory outside the whitelist, and with a request
// that arrives after the plugin was unloaded is part of the contract.
import test from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, inject, internals, name } from '../src/host.js'

function runGit(dir, args) {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

/** A PNG header is all the measurement needs, so this is a real fixture. */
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

function makeProject() {
  const dir = mkdtempSync(join(tmpdir(), 'handoff-host-'))
  runGit(dir, ['init', '-q', '-b', 'main'])
  runGit(dir, ['config', 'user.email', '[EMAIL:5KZS7V]'])
  runGit(dir, ['config', 'user.name', 'T'])
  writeFileSync(join(dir, 'shot.png'), Buffer.from(pngBytes(1200, 800)))
  writeFileSync(join(dir, 'prd.md'), '# 交付说明\n\n首页改版完成。\n')
  writeFileSync(join(dir, 'tokens.css'), ':root{--color-ink:#16161a;--space-4:16px}\n')
  writeFileSync(join(dir, 'handoff.json'), JSON.stringify({
    title: '示例交付',
    project: 'demo',
    prd: 'prd.md',
    tokens: ['tokens.css'],
    evidence: [
      { id: 'r1', kind: 'render', title: '首页', file: 'shot.png', source: 'localhost:5173', at: '2026-11-27T13:00', command: 'node shot.mjs' },
      { id: 'm1', kind: 'mock', title: '概念稿', file: 'shot.png', source: 'figma', at: '2026-11-27T13:05' },
    ],
    fields: [{ label: '价格', value: '¥99', source: 'pricing.md', at: '2026-11-27T13:00', confirmed: true }],
  }, null, 2))
  runGit(dir, ['add', '-A'])
  runGit(dir, ['commit', '-q', '-m', 'initial commit'])
  return dir
}

function fakeReq(method, url, body) {
  const handlers = {}
  const req = { method: method, url: url }
  req.on = function (event, cb) {
    handlers[event] = cb
    return req
  }
  req.destroy = function () {}
  setImmediate(function () {
    if (body !== undefined && handlers.data) handlers.data(JSON.stringify(body))
    if (handlers.end) handlers.end()
  })
  return req
}

function fakeRes() {
  let resolve
  const done = new Promise(function (r) { resolve = r })
  const res = {
    statusCode: 0,
    headers: {},
    body: undefined,
    setHeader: function (key, value) { res.headers[key] = value },
    end: function (chunk) {
      res.body = chunk
      resolve()
    },
  }
  return { res: res, done: done }
}

function setup(options) {
  const opts = options || {}
  const dataDir = opts.noDataDir === true ? undefined : mkdtempSync(join(tmpdir(), 'handoff-data-'))
  const registered = []
  const routes = []
  const effects = []
  const services = {}

  services.tools = {
    register: function (definition) {
      registered.push(definition)
      return function () {
        const at = registered.indexOf(definition)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  }

  // The plugin must not depend on the web server: a headless profile has none.
  // The stub therefore offers it only when the test asks for it, through both
  // `ctx.get('webServer')` and `ctx.webServer`, pointing at the same object.
  if (opts.noWebServer !== true) {
    services.webServer = {
      register: function (route) {
        if (opts.failWebServer === true) throw new Error('this host has no usable web server')
        routes.push(route)
        return function () {
          const at = routes.indexOf(route)
          if (at >= 0) routes.splice(at, 1)
        }
      },
    }
  }

  const ctx = {
    effect: function (fn) { effects.push(fn()) },
    get: function (serviceName) { return services[serviceName] },
    tools: services.tools,
  }
  if (services.webServer !== undefined) ctx.webServer = services.webServer

  const config = {}
  if (opts.noDataDir !== true) config.dataDir = dataDir
  if (opts.roots !== undefined) config.roots = opts.roots
  if (opts.maxFileBytes !== undefined) config.maxFileBytes = opts.maxFileBytes
  apply(ctx, config)
  return {
    dataDir: opts.noDataDir === true ? undefined : dataDir,
    tool: registered[0],
    registered: registered,
    routes: routes,
    effects: effects,
  }
}

async function send(built, method, url, body) {
  const { res, done } = fakeRes()
  await built.routes[0].handler(fakeReq(method, url, body), res)
  await done
  return { status: res.statusCode, body: res.body, headers: res.headers }
}

function get(built, url) {
  return send(built, 'GET', url)
}

function post(built, url, body) {
  return send(built, 'POST', url, body)
}

function cleanup(...dirs) {
  for (const dir of dirs) {
    if (typeof dir !== 'string' || dir.length === 0) continue
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch (error) {
      // best effort
    }
  }
}

// --- declarations -----------------------------------------------------------

test('插件向宿主声明 webServer 与 tools 两个依赖', () => {
  assert.equal(name, 'dsh-handoff-pack')
  // The loader in this host only understands the array form: the
  // `{ required, optional }` shape is read as two service names and parks the
  // plugin. So both services are declared, which is also what lets `ctx.webServer`
  // resolve — `ctx.get('webServer')` alone did not.
  assert.deepEqual(inject, ['webServer', 'tools'])
})

test('工具声明了 schema、输出渲染与只读呈现', () => {
  const built = setup()
  assert.equal(built.tool.name, 'handoff_pack')
  assert.deepEqual(built.tool.parameters.required, ['dir'])
  assert.equal(built.tool.parameters.additionalProperties, false)
  assert.equal(typeof built.tool.output.render, 'function')
  // Two runs would race on the same run-directory naming and on git state.
  assert.equal(built.tool.isConcurrencySafe({}), false)
  const presented = built.tool.presentCall({ dir: '/tmp/x' })
  assert.equal(presented.card, 'generic')
  assert.equal(presented.kind, 'read')
  assert.equal(built.effects.length, 2)
  for (const dispose of built.effects) assert.equal(typeof dispose, 'function')
  cleanup(built.dataDir)
})

// --- the tool ---------------------------------------------------------------

test('工具在真实项目上生成可离线打开的页面，并给出计数与路径', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  const out = await built.tool.execute({ dir: repo }, {})

  assert.match(out.id, /^\d{8}-\d{6}-[0-9a-z]+$/)
  assert.equal(out.page, internals.ROUTE + '/view/' + out.id)
  assert.equal(out.dir, repo, 'the panel needs the project dir back, to regenerate')
  assert.equal(out.title, '示例交付')
  assert.equal(out.counts.real, 1)
  assert.equal(out.counts.mock, 1)
  assert.equal(out.counts.unconfirmed, 0)
  assert.equal(out.counts.fieldsUnconfirmed, 0)
  assert.equal(out.html, join(built.dataDir, 'runs', out.id, 'index.html'))
  assert.equal(existsSync(out.html), true)
  assert.equal(existsSync(out.json), true)

  const html = readFileSync(out.html, 'utf8')
  assert.ok(html.includes('示例交付'))
  assert.ok(html.includes('data:image/png;base64,'), 'the screenshot is inlined')
  assert.ok(!/<script/i.test(html))

  const summary = built.tool.output.render({}, out)[0].text
  assert.ok(summary.includes('真实素材 1'))
  assert.ok(summary.includes('Mock / 原型 1'))
  assert.ok(summary.includes(out.page))
  assert.ok(summary.includes(out.html))
  cleanup(built.dataDir, repo)
})

test('工具对缺失目录与不存在的 manifest 给出可追踪的错误', async () => {
  const built = setup()
  await assert.rejects(function () { return built.tool.execute({}, {}) }, /缺少 dir|dsh-handoff-pack/)
  await assert.rejects(
    function () { return built.tool.execute({ dir: join(tmpdir(), 'handoff-not-here-xyz') }, {}) },
    /目录不存在/,
  )
  const empty = mkdtempSync(join(tmpdir(), 'handoff-empty-'))
  await assert.rejects(
    function () { return built.tool.execute({ dir: empty }, {}) },
    function (error) {
      assert.ok(error.message.startsWith('[dsh-handoff-pack] '))
      assert.match(error.message, /读不到 manifest/)
      return true
    },
  )
  cleanup(built.dataDir, empty)
})

test('manifest 参数可以指向另一个文件', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  const manifest = JSON.parse(readFileSync(join(repo, 'handoff.json'), 'utf8'))
  manifest.title = '另一份清单'
  writeFileSync(join(repo, 'alt.handoff.json'), JSON.stringify(manifest, null, 2))

  const out = await built.tool.execute({ dir: repo, manifest: 'alt.handoff.json' }, {})
  assert.equal(out.title, '另一份清单')
  assert.equal(readFileSync(out.json, 'utf8').includes('另一份清单'), true)
  cleanup(built.dataDir, repo)
})

// --- the route --------------------------------------------------------------

test('GET /state 报计数、历史与清单路径；GET /view 与 /pack 送回产物', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  const out = await built.tool.execute({ dir: repo }, {})

  const state = await get(built, internals.ROUTE + '/state')
  assert.equal(state.status, 200)
  const body = JSON.parse(state.body)
  assert.equal(body.stats.runs, 1)
  assert.equal(body.latest.id, out.id)
  assert.equal(body.latest.counts.real, 1)
  assert.equal(body.latest.counts.mock, 1)
  assert.equal(body.latest.page, out.page)
  assert.equal(body.history.length, 1)
  assert.equal(body.manifestPath, join(repo, 'handoff.json'))
  assert.equal(body.manifestDir, repo)

  const page = await get(built, out.page)
  assert.equal(page.status, 200)
  assert.match(String(page.headers['content-type']), /text\/html/)
  assert.equal(page.headers['cache-control'], 'no-store')
  assert.ok(String(page.body).includes('示例交付'))

  const json = await get(built, internals.ROUTE + '/pack/' + out.id)
  assert.equal(json.status, 200)
  assert.match(String(json.headers['content-type']), /application\/json/)
  assert.equal(JSON.parse(String(json.body)).counts.mock, 1)
  cleanup(built.dataDir, repo)
})

test('POST /generate 白名单外的目录一律 403，且什么都不采集', async () => {
  const repo = makeProject()
  const outside = mkdtempSync(join(tmpdir(), 'handoff-outside-'))
  writeFileSync(join(outside, 'handoff.json'), '{"title":"不该被采集"}')
  const built = setup({ roots: [repo] })

  const refused = await post(built, internals.ROUTE + '/generate', { dir: outside })
  assert.equal(refused.status, 403)
  assert.match(JSON.parse(refused.body).error, /白名单/)

  const state = JSON.parse((await get(built, internals.ROUTE + '/state')).body)
  assert.equal(state.stats.runs, 0, 'a refused request collects nothing')
  assert.equal(state.latest, undefined)
  cleanup(built.dataDir, repo, outside)
})

test('POST /generate 的 body 只能有 dir：夹带命令或 manifest 一律 400 且不采集', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })

  const withCommand = await post(built, internals.ROUTE + '/generate', { dir: repo, command: 'node --version' })
  assert.equal(withCommand.status, 400)
  assert.match(JSON.parse(withCommand.body).error, /只接受 dir/)

  const withManifest = await post(built, internals.ROUTE + '/generate', { dir: repo, manifest: 'evil.json' })
  assert.equal(withManifest.status, 400)

  const empty = await post(built, internals.ROUTE + '/generate', {})
  assert.equal(empty.status, 400)

  const state = JSON.parse((await get(built, internals.ROUTE + '/state')).body)
  assert.equal(state.stats.runs, 0, 'a rejected body collects nothing')
  cleanup(built.dataDir, repo)
})

test('POST /generate 在允许的目录里生成，随后 /view 能打开页面', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  const created = await post(built, internals.ROUTE + '/generate', { dir: repo })

  assert.equal(created.status, 200)
  const body = JSON.parse(created.body)
  assert.equal(body.ok, true)
  assert.equal(body.page, internals.ROUTE + '/view/' + body.id)
  assert.equal(body.counts.real, 1)

  const page = await get(built, body.page)
  assert.equal(page.status, 200)
  assert.ok(String(page.body).includes('示例交付'))

  const pack = await get(built, body.json)
  assert.equal(pack.status, 200)
  assert.equal(JSON.parse(String(pack.body)).counts.real, 1)

  const state = JSON.parse((await get(built, internals.ROUTE + '/state')).body)
  assert.equal(state.stats.runs, 1)
  assert.equal(state.history.length, 1)
  cleanup(built.dataDir, repo)
})

test('未知 id、路径穿越与相近前缀都拿不到东西', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  await built.tool.execute({ dir: repo }, {})

  assert.equal((await get(built, internals.ROUTE + '/view/nope')).status, 404)
  assert.equal((await get(built, internals.ROUTE + '/view/..%2F..%2Fhandoff.json')).status, 404)
  assert.equal((await get(built, internals.ROUTE + '/pack/nope')).status, 404)
  assert.equal((await get(built, internals.ROUTE + '/pack/..%2F..%2Fhandoff.json')).status, 404)
  assert.equal((await get(built, internals.ROUTE + '/other')).status, 404)
  assert.equal((await post(built, internals.ROUTE + '/other', {})).status, 404)
  cleanup(built.dataDir, repo)
})

// --- lifecycle --------------------------------------------------------------

test('卸载后工具与路由都消失', async () => {
  const repo = makeProject()
  const built = setup({ roots: [repo] })
  assert.equal(built.registered.length, 1)
  assert.equal(built.routes.length, 1)

  for (const dispose of built.effects) dispose()
  assert.equal(built.registered.length, 0)
  assert.equal(built.routes.length, 0)
  cleanup(built.dataDir, repo)
})

test('webServer 注册失败时工具照常可用', async () => {
  const repo = makeProject()
  // apply() must not throw here: if the panel cannot be mounted, the tool is
  // still the whole product.
  const built = setup({ roots: [repo], failWebServer: true })
  assert.equal(built.routes.length, 0)
  assert.equal(built.registered.length, 1)
  assert.equal(built.effects.length, 2)
  for (const dispose of built.effects) assert.equal(typeof dispose, 'function')

  const out = await built.tool.execute({ dir: repo }, {})
  assert.equal(out.counts.real, 1)
  assert.equal(existsSync(out.html), true)
  cleanup(built.dataDir, repo)
})

test('宿主没有 web server 时工具照常生成，且一条路由都不注册', async () => {
  const repo = makeProject()
  // A headless profile: ctx.get('webServer') is undefined and ctx.webServer does
  // not exist. The tool is the engine and must not be gated on the panel.
  const built = setup({ roots: [repo], noWebServer: true })
  assert.equal(built.routes.length, 0)
  assert.equal(built.registered.length, 1)
  assert.equal(built.effects.length, 2)
  for (const dispose of built.effects) assert.equal(typeof dispose, 'function')
  assert.equal(built.tool.name, 'handoff_pack')

  const out = await built.tool.execute({ dir: repo }, {})
  assert.equal(out.counts.real, 1)
  assert.equal(out.counts.mock, 1)
  assert.equal(existsSync(out.html), true)
  assert.ok(built.tool.output.render({}, out)[0].text.includes('真实素材 1'))
  cleanup(built.dataDir, repo)
})

// --- route helpers ----------------------------------------------------------

test('segmentsOf 只认这个前缀，safeName 只认文件名', () => {
  assert.deepEqual(internals.segmentsOf(internals.ROUTE), [])
  assert.deepEqual(internals.segmentsOf(internals.ROUTE + '?x=1'), [])
  assert.deepEqual(internals.segmentsOf(internals.ROUTE + '/view/abc'), ['view', 'abc'])
  assert.equal(internals.segmentsOf('/other'), null)
  assert.equal(internals.segmentsOf(internals.ROUTE + 'XYZ'), null, '一个相近前缀不能当成 state')
  assert.equal(internals.safeName('../x'), undefined)
  assert.equal(internals.safeName('a/b'), undefined)
  assert.equal(internals.safeName('a\\b'), undefined)
  assert.equal(internals.safeName('ok'), 'ok')
})

test('sameOrInside 只接受白名单目录本身与它的子目录', () => {
  const root = join(tmpdir(), 'handoff-root')
  assert.equal(internals.sameOrInside(root, root), true)
  assert.equal(internals.sameOrInside(join(root, 'sub', 'deep'), root), true)
  assert.equal(internals.sameOrInside(join(tmpdir(), 'handoff-root-evil'), root), false)
  assert.equal(internals.sameOrInside(join(tmpdir(), 'elsewhere'), root), false)
})

test('默认 dataDir 跟着 DSH_HOME 走', async () => {
  const home = mkdtempSync(join(tmpdir(), 'handoff-home-'))
  const repo = makeProject()
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const built = setup({ roots: [repo], noDataDir: true })
    const out = await built.tool.execute({ dir: repo }, {})
    assert.ok(
      out.html.startsWith(join(home, 'handoff-pack', 'runs')),
      'the run lands under $DSH_HOME/handoff-pack/runs: ' + out.html,
    )
    assert.equal(existsSync(out.html), true)
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    cleanup(repo, home)
  }
})
