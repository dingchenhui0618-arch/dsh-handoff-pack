#!/usr/bin/env node
// Dependency-free build.
//
// The host half is plain ESM whose only imports are node: builtins and its own
// sibling modules, so copying the sources into lib/ is a complete build — no
// bundler is required, and therefore no devDependency that can fail to install.
//
// The client half is CommonJS loaded through window.__ModuleLoader__ with a
// harness-provided require(), so it must carry no relative require of its own.
// The one relative require (the stylesheet) is inlined below, and the build
// fails loudly if that require ever disappears or changes shape.

import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { wrapClient } from './wrap-client.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'lib')
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })

// host.js becomes index.js; its sibling imports keep their names.
await copyFile(join(root, 'src', 'host.js'), join(out, 'index.js'))
for (const file of ['model.js', 'tokens.js', 'render.js', 'pipeline.js']) {
  await copyFile(join(root, 'src', file), join(out, file))
}

const cssModule = await import(pathToFileURL(join(root, 'src', 'client-css.cjs')).href)
const css = cssModule.default
if (typeof css !== 'string' || css.length === 0) {
  throw new Error('src/client-css.cjs did not export a non-empty CSS string')
}

const clientSource = await readFile(join(root, 'src', 'client.cjs'), 'utf8')
const CSS_REQUIRE = /require\((['"])\.\/client-css\.cjs\1\)/
if (!CSS_REQUIRE.test(clientSource)) {
  throw new Error('src/client.cjs no longer requires ./client-css.cjs — update scripts/build.mjs')
}

const bundle = wrapClient(clientSource.replace(CSS_REQUIRE, JSON.stringify(css)), pkg.name)
await writeFile(join(out, 'client.js'), bundle)

// Compile the client bundle and import the host module: a broken build fails
// here rather than in the browser, where the error is much harder to read.
new Function(bundle)
const host = await import(pathToFileURL(join(out, 'index.js')).href)
if (host.name !== pkg.name || typeof host.apply !== 'function') {
  throw new Error('invalid host plugin export: expected name "' + pkg.name + '" and an apply() function')
}

// The page renderer is the product's core, so a build that produces HTML with
// an external reference must not leave the repo.
const { renderPack } = await import(pathToFileURL(join(out, 'render.js')).href)
const probe = renderPack({
  title: 'build probe',
  generatedAt: '2026-01-01T00:00:00.000Z',
  generator: { name: pkg.name, version: pkg.version },
  project: { name: 'probe', dir: '' },
  tokens: [],
  blocks: { real: [], mock: [], unconfirmed: [] },
  fields: [],
  counts: { real: 0, mock: 0, unconfirmed: 0, fields: 0, fieldsUnconfirmed: 0 },
  notices: [],
})
for (const pattern of [/<script/i, /<link/i, /@import/i]) {
  if (pattern.test(probe)) throw new Error('rendered page contains ' + pattern + ' — the page must stay self-contained')
}

console.log('Built ' + pkg.name + ' ' + pkg.version + ': lib/index.js, lib/model.js, lib/tokens.js, lib/render.js and lib/client.js')
