// Client half of dsh-handoff-pack: the 交接页 panel.
//
// Must stay CommonJS — the build wraps this file in window.__ModuleLoader__.load()
// and React comes from the harness. The one relative require (the stylesheet) is
// inlined by scripts/build.mjs, which fails loudly if this line changes shape.
//
// This half renders and asks; it decides nothing. The four counts, the manifest
// path and the page link all come from the host, so the panel can never claim a
// delivery is cleaner than the host measured it to be.

const React = require('react')
const h = React.createElement
const CSS = require('./client-css.cjs')

const API = '/dsh-handoff-pack'
const POLL_MS = 6000

const EMPTY = [
  '还没有生成过交接页。',
  '在项目根放一份 handoff.json：title / prd / tokens / evidence / fields。每条 evidence 至少要有 kind、file、source、at，声明为 render 的还要有能重跑的 command；prd 与 tokens 写相对项目根的路径。',
  '放好后点「生成交接页」。取不到文件、来源或时间的条目会进「未确认」，不会被丢掉。',
]

let snap = { data: null, error: '', at: 0 }
const listeners = new Set()
let timer = null

function emit() {
  Array.from(listeners).forEach(function (fn) {
    try {
      fn(snap)
    } catch (error) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[dsh-handoff-pack] listener failed', error)
    }
  })
}

function load() {
  return fetch(API + '/state', { headers: { accept: 'application/json' } })
    .then(function (res) { return res.json() })
    .then(function (data) {
      snap = { data: data, error: '', at: Date.now() }
      emit()
    })
    .catch(function (error) {
      snap = { data: snap.data, error: String((error && error.message) || error), at: Date.now() }
      emit()
    })
}

function subscribe(fn) {
  listeners.add(fn)
  if (timer === null) {
    timer = setInterval(load, POLL_MS)
    load()
  }
  return function () {
    listeners.delete(fn)
    if (listeners.size === 0 && timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }
}

function useSnap() {
  const [value, setValue] = React.useState(snap)
  React.useEffect(function () { return subscribe(setValue) }, [])
  return value
}

function absolute(page) {
  if (typeof page !== 'string' || page.length === 0) return ''
  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    return window.location.origin + page
  }
  return page
}

function cell(props) {
  return h('div', {
    key: props.id,
    className: 'hp-cell' + (props.tone ? ' hp-cell--' + props.tone : ''),
  },
  h('b', null, String(props.value)),
  h('span', null, props.label))
}

function Panel() {
  const state = useSnap()
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState(null)

  const data = state.data || null
  const latest = data && data.latest ? data.latest : null
  const counts = (latest && latest.counts) || { real: 0, mock: 0, unconfirmed: 0, fields: 0, fieldsUnconfirmed: 0 }
  const manifestDir = data && typeof data.manifestDir === 'string' ? data.manifestDir : ''
  const manifestPath = data && typeof data.manifestPath === 'string' ? data.manifestPath : ''
  const history = (data && data.history) || []
  const canGenerate = manifestDir.length > 0 && busy !== true

  function generate() {
    if (!canGenerate) return
    setBusy(true)
    setMessage(null)
    fetch(API + '/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ dir: manifestDir }),
    })
      .then(function (res) {
        return res.json().then(function (body) { return { status: res.status, body: body } })
      })
      .then(function (result) {
        if (result.status !== 200) {
          const detail = result.body && result.body.error ? result.body.error : 'HTTP ' + String(result.status)
          throw new Error(detail)
        }
        setMessage({ text: '已生成 ' + String(result.body.id), bad: false })
        return load()
      })
      .catch(function (error) {
        setMessage({ text: '生成失败：' + String((error && error.message) || error), bad: true })
      })
      .then(function () { setBusy(false) })
  }

  const metaRows = [
    ['最近生成', latest ? String(latest.at) : '—'],
    ['清单路径', manifestPath.length > 0 ? manifestPath : '—'],
    ['项目目录', manifestDir.length > 0 ? manifestDir : '未配置（config.roots）'],
  ]

  const unconfirmedFields = String(counts.fieldsUnconfirmed || 0) + '/' + String(counts.fields || 0)

  return h('div', { className: 'hp-root' },
    h('div', { className: 'hp-head' },
      h('span', { className: 'hp-title' }, '交接页'),
      h('span', { className: 'hp-sub' }, 'PRD · 截图 · 设计 token · commit，单文件可离线打开'),
      h('div', { className: 'hp-spacer' }),
      latest ? h('a', {
        className: 'hp-link',
        href: absolute(latest.page),
        target: '_blank',
        rel: 'noreferrer',
      }, '打开交接页') : null,
    ),

    state.error ? h('div', { className: 'hp-err' }, '与 host 通信失败：' + state.error) : null,

    h('div', { className: 'hp-bar' },
      cell({ id: 'real', label: '真实素材', value: counts.real || 0, tone: 'real' }),
      cell({ id: 'mock', label: 'Mock / 原型', value: counts.mock || 0, tone: 'mock' }),
      cell({ id: 'unconfirmed', label: '未确认', value: counts.unconfirmed || 0, tone: 'bad' }),
      cell({ id: 'fields', label: '未确认字段', value: unconfirmedFields, tone: (counts.fieldsUnconfirmed || 0) > 0 ? 'bad' : '' }),
    ),

    h('div', { className: 'hp-actions' },
      h('button', {
        type: 'button',
        className: 'hp-btn',
        onClick: generate,
        disabled: !canGenerate,
        title: manifestDir.length > 0
          ? '在 ' + manifestDir + ' 重新生成'
          : '没有可生成的项目目录：在插件 config.roots 里配置项目根',
      }, busy ? '生成中…' : '生成交接页'),
      message ? h('span', { className: 'hp-msg' + (message.bad ? ' hp-msg--bad' : '') }, message.text) : null,
    ),

    h('dl', { className: 'hp-meta' }, metaRows.map(function (row) {
      return [
        h('dt', { key: row[0] + '-t' }, row[0]),
        h('dd', { key: row[0] + '-d', className: 'hp-mono' }, row[1]),
      ]
    })),

    latest === null
      ? h('div', { className: 'hp-empty' }, EMPTY.map(function (line, index) {
        return h('p', { key: 'l' + index }, index === 0 ? h('b', null, line) : line)
      }))
      : h('div', { className: 'hp-summary' },
        h('strong', null, String(latest.id)),
        h('span', { className: 'hp-sub' }, '真实 ' + String(counts.real || 0) +
          ' · Mock ' + String(counts.mock || 0) +
          ' · 未确认 ' + String(counts.unconfirmed || 0) +
          ' · 未确认字段 ' + unconfirmedFields),
        (counts.unconfirmed || 0) > 0
          ? h('span', { className: 'hp-tag hp-tag--bad' }, '有未确认条目')
          : null,
      ),

    history.length > 1
      ? h('div', null,
        h('div', { className: 'hp-sub' }, '历史'),
        h('div', { className: 'hp-hist' }, history.map(function (item) {
          return h('a', {
            key: item.id,
            href: absolute(item.page),
            target: '_blank',
            rel: 'noreferrer',
            title: String(item.at),
          }, String(item.id))
        })),
      )
      : null,
  )
}

function apply(ctx) {
  // dsh can unload a plugin at runtime, so every registration has a teardown.
  // The shared poll outlives one apply(), so it gets its own disposer.
  ctx.effect(function () {
    return function () {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
      listeners.clear()
      snap = { data: null, error: '', at: 0 }
    }
  })

  ctx.effect(function () {
    const style = document.createElement('style')
    style.dataset.plugin = 'dsh-handoff-pack'
    style.textContent = CSS
    document.head.appendChild(style)
    return function () { style.remove() }
  })

  // Guarded: a changed slot contract must degrade this one panel, not abort the
  // client boot for every other plugin.
  ctx.slots.inject('conversation.view', function () {
    let dispose
    try {
      dispose = ctx.slots.register(
        { name: 'conversation.view', id: 'handoff-pack', order: 40, label: '交接页' },
        Panel,
      )
    } catch (error) {
      dispose = undefined
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[dsh-handoff-pack] could not register the 交接页 view', error)
      }
    }
    return typeof dispose === 'function' ? dispose : function () {}
  })
}

module.exports = {
  name: 'dsh-handoff-pack',
  inject: ['slots'],
  apply: apply,
  // Test seam: the empty state has to name the actual file it waits for.
  __test: { EMPTY: EMPTY, API: API },
}
