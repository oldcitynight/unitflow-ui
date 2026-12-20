// SPDX-License-Identifier: GPL-3.0-only
// Zero-Framework Unified Web UI Client for UnitFlow HTTP/HTTPS Backends.
// Shares exact display paradigm, tokens, settings schema, and SVG branch layout
// with native GUI host adapters (e.g. dsh-unitflow).

import { HOST_THEMES } from '/ui/tokens/theme.mjs'
import { UI_LOCALE, mapRawStateToSemanticTone, buildUnifiedViewModel } from '/ui/core/paradigm.mjs'
import { getSettingsSchema, validateSettingsDraft } from '/ui/core/settings-schema.mjs'
import { graphPresentation, branchLayout } from '/ui/core/view-model-browser.mjs'

const SVG_NS = 'http://www.w3.org/2000/svg'

const state = {
  locale: localStorage.getItem('uf_locale') || 'zh',
  theme: new URLSearchParams(location.search).get('theme') || localStorage.getItem('uf_theme') || 'default',
  session: null,
  capabilities: null,
  overview: { workflowCount: 0, workflows: [] },
  selectedWorkflowId: null,
  snapshot: null,
  selectedNodeId: null,
  activeTab: 'graph', // graph | roles | evidence | timeline | settings
  dockExpanded: true,
  fullscreen: false,
  zoom: 1,
  zoomMode: 'auto',
  lastLayoutWidth: 640,
  lastLayoutHeight: 320,
  liveEvents: [],
  lastEventSeq: 0,
  refreshSeq: 0,
  sseConnected: false,
  eventSource: null,
  settingsData: null,
  settingsDraft: {},
  settingsFieldErrors: {},
  settingsMessage: null,
  settingsError: null,
  loginError: null,
  loggingIn: false,
  actionFeedback: null, // { workflowId, kind: 'ok' | 'error', text }
  guidanceDrafts: Object.create(null), // keyed by workflowId (B-P1-05)
  isComposing: false,
  pendingBackgroundRender: false,
  returnFocusKey: null,
}

function applyTheme(themeId, { persist = false } = {}) {
  const valid = themeId in HOST_THEMES ? themeId : 'default'
  state.theme = valid
  document.documentElement.dataset.ufTheme = valid
  if (persist) {
    try { localStorage.setItem('uf_theme', valid) } catch {}
  }
}

function applyLocale(locale, { persist = false } = {}) {
  const valid = locale in UI_LOCALE ? locale : 'zh'
  state.locale = valid
  document.documentElement.lang = valid
  if (persist) {
    try { localStorage.setItem('uf_locale', valid) } catch {}
  }
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  let deferredValue
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'className') node.className = v
    else if (k === 'text') node.textContent = String(v)
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v)
    else if (k === 'checked') node.checked = Boolean(v)
    else if (k === 'value') deferredValue = String(v)
    else if (k === 'disabled') node.disabled = Boolean(v)
    else node.setAttribute(k, v === true ? '' : String(v))
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child)
  }
  if (deferredValue !== undefined) {
    node.value = deferredValue
  }
  return node
}

function svgEl(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null) continue
    node.setAttribute(k, String(v))
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue
    node.appendChild(typeof child === 'string' || typeof child === 'number'
      ? document.createTextNode(String(child))
      : child)
  }
  return node
}

async function apiJson(pathname, { method = 'GET', body = undefined } = {}) {
  const headers = { Accept: 'application/json' }
  if (method !== 'GET' && method !== 'HEAD') {
    headers['Content-Type'] = 'application/json'
    headers['X-UnitFlow-UI'] = '1'
  }
  const resp = await fetch(pathname, {
    method,
    credentials: 'same-origin',
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const text = await resp.text()
  let parsed = null
  try { parsed = text ? JSON.parse(text) : null } catch { parsed = { raw: text } }
  if (!resp.ok) {
    const detail = Array.isArray(parsed?.errors) && parsed.errors.length
      ? `${parsed.errorCode || 'VALIDATION_FAILED'}: ${parsed.errors.join('; ')}`
      : (parsed?.errorCode || parsed?.error || `HTTP_${resp.status}`)
    const err = new Error(detail)
    err.status = resp.status
    err.payload = parsed
    throw err
  }
  return parsed
}

function toneBadgeClass(rawState) {
  const tone = mapRawStateToSemanticTone(rawState)
  if (tone === 'complete') return 'uf-badge uf-badge-complete'
  if (tone === 'inProgress') return 'uf-badge uf-badge-active'
  if (tone === 'failed') return 'uf-badge uf-badge-failed'
  if (tone === 'blocked') return 'uf-badge uf-badge-blocked'
  if (tone === 'review') return 'uf-badge uf-badge-review'
  return 'uf-badge'
}

function statusLabel(dict, raw) {
  const key = String(raw ?? '').toUpperCase()
  return dict.status[key] || raw || '—'
}

function stageLabel(dict, raw) {
  return dict.stages[raw] || dict.stages[String(raw ?? '').toUpperCase()] || raw || '—'
}

function disconnectSse() {
  if (state.eventSource) {
    try { state.eventSource.close() } catch {}
    state.eventSource = null
  }
  state.sseConnected = false
}

function recordLiveEvent(payload) {
  if (!payload || typeof payload !== 'object') return
  const seq = Number(payload.seq)
  if (Number.isSafeInteger(seq)) {
    state.lastEventSeq = Math.max(state.lastEventSeq, seq)
    if (state.liveEvents.some(e => e.seq === seq)) return
  }
  state.liveEvents.push(payload)
  if (state.liveEvents.length > 400) {
    state.liveEvents.splice(0, state.liveEvents.length - 400)
  }
}

function connectSse() {
  disconnectSse()
  if (!state.session?.authenticated) return
  const url = `/v1/events/stream?format=message&since=${encodeURIComponent(String(state.lastEventSeq))}`
  const es = new EventSource(url, { withCredentials: true })
  state.eventSource = es
  es.addEventListener('ready', () => {
    state.sseConnected = true
    render({ background: true })
  })
  es.onmessage = ev => {
    try {
      const payload = JSON.parse(ev.data)
      recordLiveEvent(payload)
      const isGlobalListEvent = payload.type === 'workflow.started'
        || payload.type === 'workflow.finalized'
        || payload.type === 'workflow.exported'
      if (isGlobalListEvent || !payload.workflowId || payload.workflowId === state.selectedWorkflowId || !state.selectedWorkflowId) {
        void refreshWorkflows({ silent: true, background: true })
      } else {
        render({ background: true })
      }
    } catch {}
  }
  es.onerror = () => {
    state.sseConnected = false
    render({ background: true })
  }
}

async function loadSession() {
  state.session = await apiJson('/v1/auth/session')
  if (state.session?.defaultTheme && !localStorage.getItem('uf_theme') && !new URLSearchParams(location.search).get('theme')) {
    applyTheme(state.session.defaultTheme)
  }
}

async function refreshWorkflows({ silent = false, background = false } = {}) {
  if (!state.session?.authenticated) return
  const reqSeq = ++state.refreshSeq
  const requestedWfId = state.selectedWorkflowId
  try {
    const [caps, overview] = await Promise.all([
      apiJson('/v1/capabilities'),
      apiJson('/v1/workflows'),
    ])
    if (reqSeq !== state.refreshSeq) return
    state.capabilities = caps
    state.overview = overview
    const list = Array.isArray(overview?.workflows) ? overview.workflows : []
    let targetWfId = requestedWfId
    if (!targetWfId && list.length > 0) {
      targetWfId = list[0].workflowId
      state.selectedWorkflowId = targetWfId
    } else if (targetWfId && !list.some(w => w.workflowId === targetWfId)) {
      targetWfId = list[0]?.workflowId ?? null
      state.selectedWorkflowId = targetWfId
    }
    if (targetWfId) {
      const snap = await apiJson(`/v1/workflows/${encodeURIComponent(targetWfId)}/ui`)
      if (reqSeq !== state.refreshSeq || state.selectedWorkflowId !== targetWfId) return
      state.snapshot = snap
    } else {
      state.snapshot = null
    }
  } catch (err) {
    if (reqSeq !== state.refreshSeq) return
    if (err?.status === 401) {
      disconnectSse()
      state.session = { ...(state.session || {}), authenticated: false }
    } else if (!silent) {
      state.actionFeedback = { workflowId: state.selectedWorkflowId, kind: 'error', text: err?.message || String(err) }
    }
  }
  render({ background })
}

async function loadSettings() {
  if (!state.session?.canAccessSettings) return
  try {
    state.settingsError = null
    state.settingsFieldErrors = {}
    const data = await apiJson('/v1/settings')
    state.settingsData = data
    state.settingsDraft = structuredClone(data.values || {})
  } catch (err) {
    state.settingsError = err?.message || String(err)
  }
  render()
}

async function handleLogin(secretKey) {
  state.loggingIn = true
  state.loginError = null
  render()
  try {
    await apiJson('/v1/auth/login', { method: 'POST', body: { secretKey } })
    await loadSession()
    await refreshWorkflows()
    if (state.session?.canAccessSettings) {
      await loadSettings()
    }
    connectSse()
  } catch (err) {
    state.loginError = err?.message || 'AUTH_FAILED'
  } finally {
    state.loggingIn = false
    render()
  }
}

async function handleLogout() {
  disconnectSse()
  try { await apiJson('/v1/auth/logout', { method: 'POST', body: {} }) } catch {}
  state.session = null
  state.snapshot = null
  state.selectedWorkflowId = null
  state.selectedNodeId = null
  state.settingsData = null
  state.settingsDraft = {}
  state.settingsFieldErrors = {}
  state.liveEvents = []
  state.lastEventSeq = 0
  state.activeTab = 'graph'
  await loadSession()
  render()
}

async function handleSaveSettings() {
  if (!state.session?.canEditSettings) return
  state.settingsError = null
  state.settingsMessage = null
  state.settingsFieldErrors = {}
  const base = state.settingsData?.values || {}
  const remoteStrictMode = Boolean(state.settingsData?.immutableInvariants?.remoteStrictMode)
  const activeGroups = Array.isArray(state.settingsData?.groups) ? state.settingsData.groups : undefined
  const check = validateSettingsDraft(state.settingsDraft, base, state.locale, {
    remoteStrictMode,
    ...(activeGroups ? { groups: activeGroups } : {}),
  })
  if (!check.valid) {
    state.settingsFieldErrors = check.errors
    state.settingsError = Object.values(check.errors)[0]
    const firstInvalidKey = Object.keys(check.errors)[0]
    if (firstInvalidKey) state.returnFocusKey = `setting-${firstInvalidKey}`
    render()
    return
  }
  if (Object.keys(check.patch).length === 0) {
    state.settingsMessage = UI_LOCALE[state.locale].settingsUnchanged
    render()
    return
  }
  try {
    const res = await apiJson('/v1/settings', { method: 'PATCH', body: { patch: check.patch } })
    state.settingsData = { ...(state.settingsData || {}), values: res.values || res.config || state.settingsDraft }
    state.settingsDraft = structuredClone(state.settingsData.values)
    state.settingsMessage = UI_LOCALE[state.locale].settingsSaved
  } catch (err) {
    state.settingsError = err?.message || String(err)
  }
  render()
}

async function handleControllerAction(targetWorkflowId, action, extra = {}) {
  if (!targetWorkflowId || targetWorkflowId !== state.snapshot?.workflowId || !state.session?.canRunAdminActions) return
  state.actionFeedback = null
  try {
    const res = await apiJson(`/v1/workflows/${encodeURIComponent(targetWorkflowId)}/actions`, {
      method: 'POST',
      body: { action, ...extra },
    })
    const statusText = res.status || res.committed || res.exported || (res.ok ? 'OK' : 'UNRESOLVED')
    state.actionFeedback = {
      workflowId: targetWorkflowId,
      kind: res.ok === false ? 'error' : 'ok',
      text: `[${targetWorkflowId}] ${action}: ${statusText}${res.reason ? ` (${res.reason})` : ''}`,
    }
    if (action === 'apply_guidance') delete state.guidanceDrafts[targetWorkflowId]
    await refreshWorkflows()
  } catch (err) {
    state.actionFeedback = { workflowId: targetWorkflowId, kind: 'error', text: `[${targetWorkflowId}] ${err?.message || String(err)}` }
    render()
  }
}

function renderAuthGate() {
  const dict = UI_LOCALE[state.locale]
  const isLoopback = Boolean(state.session?.isLoopback)
  const input = el('input', {
    id: 'uf-auth-secret',
    'data-uf-focus-key': 'auth-secret',
    className: 'uf-input',
    type: 'password',
    autocomplete: 'current-password',
    placeholder: dict.secretKeyPlaceholder,
  })
  const form = el('form', {
    className: 'uf-auth-form',
    onSubmit: ev => {
      ev.preventDefault()
      if (!input.value.trim()) return
      void handleLogin(input.value.trim())
    },
  },
    el('label', { className: 'uf-sr-only', for: 'uf-auth-secret', text: dict.secretKeyPlaceholder }),
    input,
    el('button', { className: 'uf-btn uf-btn-primary', type: 'submit', disabled: state.loggingIn },
      state.loggingIn ? dict.signingIn : dict.signIn),
  )

  return el('div', { className: 'uf-auth-wrap' },
    el('div', { className: 'uf-auth-card' },
      el('div', { className: 'uf-auth-head' },
        el('img', { className: 'uf-auth-logo', src: '/ui/logo.svg', alt: 'UnitFlow' }),
        el('div', {},
          el('h1', { className: 'uf-auth-title', text: dict.loginTitle }),
          el('p', { className: 'uf-auth-sub', text: dict.loginHint }),
        ),
      ),
      el('div', {},
        el('span', { className: isLoopback ? 'uf-badge uf-badge-complete' : 'uf-badge uf-badge-blocked' },
          el('span', { className: 'uf-dot' }),
          isLoopback ? dict.loopbackAdminBadge : dict.remoteViewerBadge,
        ),
      ),
      state.loginError ? el('div', { className: 'uf-banner uf-banner-error uf-m0', role: 'alert', text: state.loginError }) : null,
      form,
    ),
  )
}

function nodeToneForDisplay(node) {
  if (node.ruleState && !node.gate) {
    if (node.ruleState === 'PASS') return 'complete'
    if (node.ruleState === 'FAILED') return 'failed'
    if (node.ruleState === 'BLOCK') return 'blocked'
    if (node.ruleState === 'ACTIVE') return 'inProgress'
    return 'pendingNode'
  }
  if (node.gate) return 'review'
  return mapRawStateToSemanticTone(node.disposition || node.rawState || node.status)
}

function clipLabel(text, maxChars) {
  const s = String(text ?? '')
  return s.length > maxChars ? `${s.slice(0, Math.max(1, maxChars - 1))}…` : s
}

function formatCardMeta(card, node) {
  const ord = `#${String(card.ordinal).padStart(2, '0')}`
  if (card.group) return `${ord} · ${clipLabel(card.group, 22)}`
  const rawId = String(node.id ?? '')
  if (rawId.length > 18) return `${ord} · ${rawId.slice(0, 14)}…`
  return `${ord} · ${rawId}`
}

function computeAutoZoom(baseWidth, baseHeight) {
  const scroller = document.querySelector('.uf-canvas-scroll')
  const availW = scroller && scroller.clientWidth > 180
    ? scroller.clientWidth - 32
    : (state.fullscreen ? Math.max(360, window.innerWidth - 310) : Math.max(360, Math.min(820, window.innerWidth - 590)))
  const availH = scroller && scroller.clientHeight > 180
    ? scroller.clientHeight - 32
    : (state.fullscreen ? Math.max(280, window.innerHeight - 150) : Math.max(260, Math.min(500, Math.round(window.innerHeight * 0.54))))
  const fit = Math.min(availW / Math.max(200, baseWidth), availH / Math.max(140, baseHeight), 1)
  return Math.max(0.56, Math.min(1, +fit.toFixed(2)))
}

function renderSvgBranchCanvas(vm, pres) {
  const dict = vm.dict
  const graph = vm.unitGraph?.graph
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    return el('div', { className: 'uf-empty', text: dict.noWorkflows })
  }

  const layout = branchLayout(graph, graph.hierarchy?.focusScopeId, { expandedGroups: true })
  const baseWidth = layout.width || 400
  const baseHeight = layout.height || 220
  state.lastLayoutWidth = baseWidth
  state.lastLayoutHeight = baseHeight
  const effectiveZoom = state.zoomMode === 'auto' ? computeAutoZoom(baseWidth, baseHeight) : state.zoom
  state.zoom = effectiveZoom
  const selected = pres.selected
  const w = Math.max(160, Math.ceil(baseWidth * effectiveZoom))
  const h = Math.max(120, Math.ceil(baseHeight * effectiveZoom))

  const defs = svgEl('defs', {},
    svgEl('marker', {
      id: 'uf-arrow',
      viewBox: '0 0 10 10',
      refX: '9',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse',
    }, svgEl('path', { d: 'M 0 1.5 L 10 5 L 0 8.5 z', fill: 'context-stroke' })),
  )
  const svg = svgEl('svg', {
    class: 'uf-svg',
    width: w,
    height: h,
    viewBox: `0 0 ${baseWidth} ${baseHeight}`,
  }, defs)

  ;(layout.groups || []).forEach((grp, idx) => {
    const clipId = `uf-grp-clip-${idx}`
    defs.appendChild(svgEl('clipPath', { id: clipId },
      svgEl('rect', { x: grp.x + 10, y: grp.y + 4, width: Math.max(60, grp.width - 90), height: 32 }),
    ))
    const countText = Number.isFinite(grp.taskCount)
      ? (dict.groupUnits || '{count} units').replace('{count}', String(grp.taskCount))
      : ''
    const grpLabel = grp.node?.label || grp.node?.id || ''
    const g = svgEl('g', { class: 'uf-svg-group' },
      svgEl('title', {}, `${grpLabel}${countText ? ` (${countText})` : ''}`),
      svgEl('rect', { x: grp.x, y: grp.y, width: grp.width, height: grp.height }),
      svgEl('text', {
        x: grp.x + 14,
        y: grp.y + 24,
        fill: 'var(--uf-text)',
        'font-size': '12.5',
        'font-weight': '700',
        'clip-path': `url(#${clipId})`,
      }, grpLabel),
      countText ? svgEl('text', {
        x: grp.x + grp.width - 14,
        y: grp.y + 23,
        'text-anchor': 'end',
        fill: 'var(--uf-text-muted)',
        'font-size': '11',
      }, countText) : null,
    )
    svg.appendChild(g)
  })

  for (const wire of (layout.wires || [])) {
    const g = svgEl('g', {
      transform: wire.offsetX || wire.offsetY ? `translate(${wire.offsetX || 0},${wire.offsetY || 0})` : undefined,
    })
    g.appendChild(svgEl('path', {
      class: `uf-svg-wire state-${wire.state || 'edgeWaiting'}`,
      d: wire.path,
      'marker-end': 'url(#uf-arrow)',
    }))
    if (wire.showLabel && (wire.edge?.outcome || wire.edge?.case)) {
      g.appendChild(svgEl('text', {
        x: wire.labelX,
        y: wire.labelY,
        'text-anchor': 'middle',
        fill: 'var(--uf-text-muted)',
        'font-size': '10.5',
      }, wire.edge.outcome || wire.edge.case))
    }
    svg.appendChild(g)
  }

  ;(layout.cards || []).forEach((card, idx) => {
    const node = card.node
    const tone = nodeToneForDisplay(node)
    const isSel = selected?.id === node.id
    const cw = card.width || layout.cardWidth || 232
    const ch = card.height || layout.cardHeight || 112
    const clipId = `uf-card-clip-${idx}`
    defs.appendChild(svgEl('clipPath', { id: clipId },
      svgEl('rect', { x: 8, y: 4, width: Math.max(40, cw - 16), height: Math.max(40, ch - 8), rx: 6 }),
    ))
    const title = String(node.label || node.id)
    const clippedTitle = clipLabel(title, 26)
    const metaLine = formatCardMeta(card, node)
    const sub = `${statusLabel(dict, node.ruleState || node.rawState || node.status)}${node.role ? ` · ${stageLabel(dict, node.role)}` : ''}`

    const selectCard = () => {
      state.selectedNodeId = node.id
      render()
    }
    const contentGroup = svgEl('g', { 'clip-path': `url(#${clipId})` },
      svgEl('text', {
        x: 12,
        y: 22,
        fill: 'var(--uf-text-muted)',
        'font-size': '10.5',
        'font-family': 'var(--uf-font-mono)',
      }, metaLine),
      svgEl('text', {
        x: 12,
        y: 48,
        fill: 'var(--uf-text)',
        'font-size': '13',
        'font-weight': '700',
      }, clippedTitle),
      svgEl('text', {
        x: 12,
        y: 74,
        fill: 'var(--uf-text-muted)',
        'font-size': '11.5',
      }, sub),
      node.meta?.toolEventCount !== undefined ? svgEl('text', {
        x: 12,
        y: 96,
        fill: 'var(--uf-text-muted)',
        'font-size': '10.5',
        'font-family': 'var(--uf-font-mono)',
      }, `events: ${node.meta.toolEventCount} · rev ${node.meta.contractRev ?? 1}`) : null,
    )
    const g = svgEl('g', {
      class: `uf-svg-card tone-${tone}${isSel ? ' is-selected' : ''}`,
      'data-uf-focus-key': `card-${node.id}`,
      transform: `translate(${card.x},${card.y})`,
      tabindex: '0',
      role: 'button',
      'aria-label': `${title} — ${sub}`,
      'aria-pressed': String(isSel),
    },
      svgEl('title', {}, `${title} (${sub})`),
      svgEl('rect', { x: 0, y: 0, width: cw, height: ch }),
      contentGroup,
    )
    g.addEventListener('click', selectCard)
    g.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        selectCard()
      }
    })
    svg.appendChild(g)
  })

  const leaseSummary = selected?.meta?.activeLease
    ? `${selected.meta.activeLease.entityId} (gen #${selected.meta.generation ?? 1} · ${selected.meta.activeLease.entityTier || 'E1'})`
    : null
  const sealedSummary = selected?.meta?.sealed
    ? `${selected.meta.sealed.verdict || 'COMMITTED'} · ${String(selected.meta.sealed.candidateDigest || selected.meta.sealed.recordSha256 || '').slice(0, 14)}`
    : null

  const inspector = el('aside', { className: 'uf-node-inspector' },
    el('strong', { text: dict.details }),
    selected ? el('dl', { className: 'uf-kv' },
      el('dt', { text: 'ID' }), el('dd', { text: selected.id }),
      el('dt', { text: 'Label' }), el('dd', { text: selected.label || selected.id }),
      el('dt', { text: 'Status' }), el('dd', { text: statusLabel(dict, selected.ruleState || selected.rawState || selected.status) }),
      selected.role ? [el('dt', { text: 'Role' }), el('dd', { text: stageLabel(dict, selected.role) })] : null,
      selected.meta?.authority ? [el('dt', { text: 'Authority' }), el('dd', { text: selected.meta.authority })] : null,
      leaseSummary ? [el('dt', { text: 'Lease' }), el('dd', { text: leaseSummary })] : null,
      sealedSummary ? [el('dt', { text: 'Sealed' }), el('dd', { text: sealedSummary })] : null,
    ) : el('p', { className: 'uf-muted', text: '—' }),
    el('strong', { text: dict.incoming }),
    pres.conditions.length
      ? el('ul', { className: 'uf-cond-list' },
          pres.conditions.map(c => el('li', { text: `${c.label || c.id} (${statusLabel(dict, c.ruleState || c.rawState || c.status)})` })))
      : el('div', { className: 'uf-muted', text: dict.noEdges }),
  )

  return el('div', { className: 'uf-canvas-wrap' },
    el('div', { className: 'uf-canvas-scroll' }, svg),
    inspector,
  )
}

function renderUnitGraphDock(vm) {
  const dict = vm.dict
  const graph = vm.unitGraph?.graph
  const pres = graph ? graphPresentation(graph, state.selectedNodeId) : null
  const done = pres ? pres.progress.complete : (vm.unitGraph?.progress?.done ?? 0)
  const total = pres ? pres.progress.total : (vm.unitGraph?.progress?.total ?? 0)
  const progText = dict.progress.replace('{done}', String(done)).replace('{total}', String(total))
  const headerPhase = vm.workflow?.header?.phase || 'ACTIVE'
  const canvasNode = state.dockExpanded ? renderSvgBranchCanvas(vm, pres) : null

  const dockSection = el('section', { className: `uf-dock${state.fullscreen ? ' is-fullscreen' : ''}`, 'aria-label': dict.unitGraph },
    el('div', { className: 'uf-dock-bar' },
      el('div', { className: 'uf-dock-summary' },
        el('span', { className: 'uf-dock-title', text: dict.unitGraph }),
        el('span', { className: toneBadgeClass(headerPhase) },
          el('span', { className: 'uf-dot' }),
          stageLabel(dict, headerPhase),
        ),
        el('span', { className: 'uf-badge', text: progText }),
        vm.unitGraph?.source ? el('span', {
          className: 'uf-badge',
          text: vm.unitGraph.source === 'core' ? dict.graphSourceCore : dict.graphSourceHandoff,
        }) : null,
      ),
      el('div', { className: 'uf-dock-actions' },
        state.dockExpanded ? [
          el('button', { className: 'uf-btn', 'data-uf-focus-key': 'dock-zoom-out', onClick: () => { state.zoomMode = 'manual'; state.zoom = Math.max(0.4, +(state.zoom - 0.15).toFixed(2)); render() } }, dict.zoomOut),
          el('span', { className: 'uf-zoom-readout', text: `${Math.round(state.zoom * 100)}%` }),
          el('button', { className: 'uf-btn', 'data-uf-focus-key': 'dock-zoom-in', onClick: () => { state.zoomMode = 'manual'; state.zoom = Math.min(2, +(state.zoom + 0.15).toFixed(2)); render() } }, dict.zoomIn),
          el('button', {
            className: 'uf-btn',
            'data-uf-focus-key': 'dock-zoom-fit',
            onClick: () => {
              state.zoomMode = 'auto'
              render()
            },
          }, dict.fitGraph),
          el('button', { className: 'uf-btn', 'data-uf-focus-key': 'dock-zoom-100', onClick: () => { state.zoomMode = 'manual'; state.zoom = 1; render() } }, dict.actualSize),
          el('button', {
            className: 'uf-btn',
            'data-uf-focus-key': 'dock-fullscreen-btn',
            'aria-haspopup': state.fullscreen ? undefined : 'dialog',
            onClick: () => {
              const entering = !state.fullscreen
              state.fullscreen = entering
              state.zoomMode = 'auto'
              state.returnFocusKey = 'dock-fullscreen-btn'
              render()
            },
          }, state.fullscreen ? dict.exitFullscreen : dict.fullscreen),
        ] : null,
        !state.fullscreen ? el('button', {
          className: 'uf-btn',
          'data-uf-focus-key': 'dock-collapse-btn',
          'aria-expanded': String(state.dockExpanded),
          onClick: () => {
            state.dockExpanded = !state.dockExpanded
            if (!state.dockExpanded) state.fullscreen = false
            render()
          },
        }, state.dockExpanded ? dict.dockCollapse : dict.dockExpand) : null,
      ),
    ),
    canvasNode,
    state.dockExpanded ? el('ul', { className: 'uf-legend' },
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-complete' }), dict.legendComplete),
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-active' }), dict.legendActive),
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-review' }), dict.legendReview),
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-blocked' }), dict.legendBlocked),
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-failed' }), dict.legendFailed),
      el('li', {}, el('span', { className: 'uf-legend-swatch tone-excluded' }), dict.legendExcluded),
    ) : null,
  )

  if (state.fullscreen) {
    // B-P1-06: True native <dialog> modal fullscreen matching DSH (native focus trap + Escape close).
    const dlg = el('dialog', {
      className: 'uf-fullscreen-dialog',
      'aria-modal': 'true',
      'aria-label': dict.unitGraph,
    }, dockSection)
    dlg.addEventListener('cancel', ev => {
      ev.preventDefault()
      state.fullscreen = false
      state.zoomMode = 'auto'
      state.returnFocusKey = 'dock-fullscreen-btn'
      render()
    })
    return dlg
  }
  return dockSection
}

function renderRolesTab(vm) {
  const dict = vm.dict
  const roles = vm.workflow?.roles || []
  if (!roles.length) return el('div', { className: 'uf-card uf-empty', text: dict.noWorkflows })
  return el('div', { className: 'uf-card' },
    el('h2', { className: 'uf-card-title', text: dict.rolesLeases }),
    el('div', { className: 'uf-grid-2' },
      roles.map(card => el('div', { className: 'uf-role-card' },
        el('div', { className: 'uf-role-head' },
          el('strong', { text: `${stageLabel(dict, card.role)} · gen #${card.generation ?? 1}` }),
          el('span', { className: toneBadgeClass(card.state) },
            el('span', { className: 'uf-dot' }),
            statusLabel(dict, card.state),
          ),
        ),
        el('div', { className: 'uf-mono uf-muted', text: `${card.handoffId} · ${card.authority}` }),
        card.activeLease ? el('div', { className: 'uf-mono', text: `Lease: ${card.activeLease.entityId} (${card.activeLease.entityTier || 'E1'} · ${card.activeLease.leaseId})` }) : null,
        card.sealed ? el('div', { className: 'uf-mono', text: `Sealed: ${card.sealed.verdict || 'COMMITTED'} · ${String(card.sealed.candidateDigest || card.sealed.recordSha256 || '').slice(0, 16)}` }) : null,
      )),
    ),
  )
}

function renderEvidenceTab(vm) {
  const dict = vm.dict
  const ev = vm.workflow?.evidenceMatrix
  if (!ev) return el('div', { className: 'uf-card uf-empty', text: dict.noWorkflows })
  const wfId = vm.workflow.workflowId
  const snapshotAligned = Boolean(wfId && wfId === state.selectedWorkflowId)
  const reqs = ev.requirements || ev.immutableRequirements || []
  const gate = ev.terminalGate || {}
  const actions = (vm.workflow?.availableActions || []).map(a => (typeof a === 'string' ? a : a?.id))
  const bestDigest = ev.bestCandidate?.integrityDigest || ev.bestCandidate?.candidateDigest || '—'

  return el('div', { className: 'uf-grid-2' },
    el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: dict.requirements }),
      reqs.length
        ? el('div', { className: 'uf-stack-sm' },
            reqs.map(r => el('div', { className: 'uf-role-card' },
              el('div', { className: 'uf-role-head' },
                el('span', { className: 'uf-mono', text: r.reqId }),
                el('span', { className: toneBadgeClass(r.verificationStatus || r.latestStatus) }, statusLabel(dict, r.verificationStatus || r.latestStatus)),
              ),
              el('div', { text: r.text || r.summary || '' }),
              r.verificationMethod && r.verificationMethod !== 'NONE'
                ? el('div', { className: 'uf-muted uf-mono', text: `${r.verificationMethod}${(r.boundTestIds || []).length ? ` · ${r.boundTestIds.join(', ')}` : ''}` })
                : null,
            )))
        : el('div', { className: 'uf-muted', text: '—' }),
    ),
    el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: dict.terminalGate }),
      el('dl', { className: 'uf-kv' },
        el('dt', { text: 'Terminal State' }), el('dd', { text: gate.terminalState || '—' }),
        el('dt', { text: 'Can Deliver' }), el('dd', { text: String(Boolean(gate.canDeliver ?? gate.exportable)) }),
        el('dt', { text: 'Reason' }), el('dd', { text: gate.reason || '—' }),
        el('dt', { text: 'Best Candidate' }), el('dd', { text: bestDigest }),
      ),
      vm.access.canRunAdminActions && actions.length ? el('div', { className: 'uf-action-row' },
        actions.includes('export')
          ? el('button', {
              className: 'uf-btn uf-btn-primary',
              disabled: !snapshotAligned,
              onClick: () => void handleControllerAction(wfId, 'export'),
            }, dict.exportDeliverable)
          : null,
        actions.includes('revoke_active')
          ? el('button', {
              className: 'uf-btn uf-btn-danger',
              disabled: !snapshotAligned,
              onClick: () => void handleControllerAction(wfId, 'revoke_active'),
            }, dict.revokeActive)
          : null,
        actions.includes('pause')
          ? el('button', {
              className: 'uf-btn',
              disabled: !snapshotAligned,
              onClick: () => void handleControllerAction(wfId, 'pause'),
            }, dict.pauseWorkflow)
          : null,
        actions.includes('resume')
          ? el('button', {
              className: 'uf-btn uf-btn-primary',
              disabled: !snapshotAligned,
              onClick: () => void handleControllerAction(wfId, 'resume'),
            }, dict.resumeWorkflow)
          : null,
      ) : null,
      vm.access.canRunAdminActions && actions.includes('apply_guidance') ? el('form', {
        className: 'uf-guidance-form',
        onSubmit: evSubmit => {
          evSubmit.preventDefault()
          const note = String(state.guidanceDrafts[wfId] || '').trim()
          if (!note || !snapshotAligned) return
          void handleControllerAction(wfId, 'apply_guidance', { note })
        },
      },
        el('label', { className: 'uf-guidance-target', for: `uf-guidance-${wfId}`, text: `${dict.targetWorkflow}: ${wfId}` }),
        el('input', {
          id: `uf-guidance-${wfId}`,
          'data-uf-focus-key': `guidance-${wfId}`,
          className: 'uf-input',
          type: 'text',
          placeholder: dict.guidancePlaceholder,
          value: state.guidanceDrafts[wfId] || '',
          onInput: e => { state.guidanceDrafts[wfId] = e.target.value },
        }),
        el('button', {
          className: 'uf-btn',
          type: 'submit',
          disabled: !snapshotAligned,
        }, dict.applyGuidance),
      ) : null,
    ),
  )
}

function renderTimelineTab(vm) {
  const dict = vm.dict
  const wfId = vm.workflow?.workflowId ?? null
  const bySeq = new Map()
  for (const e of (vm.workflow?.recentEvents || [])) {
    if (e?.seq !== undefined) bySeq.set(e.seq, e)
  }
  for (const e of state.liveEvents) {
    if (wfId && e.workflowId && e.workflowId !== wfId) continue
    if (e?.seq !== undefined) bySeq.set(e.seq, e)
  }
  const merged = [...bySeq.values()].sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0)).slice(0, 120)
  return el('div', { className: 'uf-card' },
    el('h2', { className: 'uf-card-title', text: dict.timeline }),
    merged.length
      ? el('div', { className: 'uf-timeline' },
          merged.map(e => el('div', { className: 'uf-event-row' },
            el('span', { className: 'uf-mono uf-muted', text: `#${e.seq ?? 'live'}` }),
            el('strong', { className: 'uf-mono', text: e.type || 'EVENT' }),
            el('span', { className: 'uf-mono uf-muted', text: JSON.stringify(e.payload || e).slice(0, 180) }),
          )))
      : el('div', { className: 'uf-empty', text: '—' }),
  )
}

function renderSettingsTab(vm) {
  const dict = vm.dict
  if (!vm.access.canAccessSettings) {
    return el('div', { className: 'uf-banner uf-banner-error uf-m0', text: dict.viewerOnlyNotice })
  }
  const activeGroups = Array.isArray(state.settingsData?.groups) ? state.settingsData.groups : undefined
  const schema = getSettingsSchema(state.locale, activeGroups)
  const invariants = state.settingsData?.immutableInvariants || {}
  const remoteStrictMode = Boolean(invariants.remoteStrictMode)
  return el('div', { className: 'uf-settings-group' },
    el('div', { className: 'uf-banner uf-banner-ok uf-m0', text: dict.settingsLoopbackHint }),
    state.settingsError ? el('div', { className: 'uf-banner uf-banner-error uf-m0', role: 'alert', text: state.settingsError }) : null,
    state.settingsMessage ? el('div', { className: 'uf-banner uf-banner-ok uf-m0', role: 'status', text: state.settingsMessage }) : null,
    ...schema.map(group => el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: group.title }),
      ...group.fields.map(field => {
        const current = state.settingsDraft[field.key]
        const fieldLocked = Boolean(field.localOnly && remoteStrictMode)
        const fieldErr = state.settingsFieldErrors[field.key]
        const safeId = `uf-setting-${String(field.key).replace(/[^a-zA-Z0-9_-]/g, '_')}`
        const hintId = `${safeId}-hint`
        const errId = `${safeId}-err`
        const describedBy = fieldErr ? `${hintId} ${errId}` : hintId
        const commonA11y = {
          id: safeId,
          'data-uf-focus-key': `setting-${field.key}`,
          'aria-describedby': describedBy,
          'aria-invalid': fieldErr ? 'true' : undefined,
        }
        let control
        if (field.type === 'boolean') {
          control = el('input', {
            ...commonA11y,
            type: 'checkbox',
            checked: Boolean(current),
            disabled: fieldLocked,
            onChange: ev => { state.settingsDraft[field.key] = ev.target.checked },
          })
        } else if (field.type === 'choice') {
          control = el('select', {
            ...commonA11y,
            className: 'uf-select',
            value: current ?? field.choices[0],
            disabled: fieldLocked,
            onChange: ev => { state.settingsDraft[field.key] = ev.target.value },
          }, field.choices.map(ch => el('option', { value: ch, text: ch })))
        } else if (field.type === 'string-array') {
          control = el('input', {
            ...commonA11y,
            className: 'uf-input',
            type: 'text',
            disabled: fieldLocked,
            value: Array.isArray(current) ? current.join(', ') : String(current ?? ''),
            onInput: ev => { state.settingsDraft[field.key] = ev.target.value },
          })
        } else {
          control = el('input', {
            ...commonA11y,
            className: 'uf-input',
            type: 'number',
            min: field.min,
            max: field.max,
            step: field.type === 'number' ? 'any' : '1',
            disabled: fieldLocked,
            value: current ?? '',
            onInput: ev => { state.settingsDraft[field.key] = ev.target.value },
          })
        }
        return el('div', { className: 'uf-field-row' },
          el('div', {},
            el('label', { className: 'uf-field-label', for: safeId, text: field.label }),
            el('div', { id: hintId, className: 'uf-field-hint', text: field.hint }),
          ),
          el('div', {},
            control,
            fieldErr ? el('div', { id: errId, className: 'uf-field-error', role: 'alert', text: fieldErr }) : null,
          ),
        )
      }),
    )),
    el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: dict.invariantsTitle }),
      el('dl', { className: 'uf-kv' },
        Object.entries(invariants).map(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })]),
      ),
      el('div', { className: 'uf-settings-footer' },
        el('button', {
          className: 'uf-btn',
          onClick: () => {
            state.settingsDraft = structuredClone(state.settingsData?.values || {})
            state.settingsFieldErrors = {}
            state.settingsMessage = null
            state.settingsError = null
            render()
          },
        }, dict.resetDraft),
        el('button', {
          className: 'uf-btn uf-btn-primary',
          disabled: !vm.access.canEditSettings,
          onClick: () => void handleSaveSettings(),
        }, dict.saveSettings),
      ),
    ),
  )
}

function renderDashboard() {
  const vm = buildUnifiedViewModel({
    snapshot: state.snapshot,
    overview: state.overview,
    capabilities: state.capabilities,
    session: state.session,
    locale: state.locale,
  })
  const dict = vm.dict
  if (state.activeTab === 'settings' && !vm.access.canAccessSettings) {
    state.activeTab = 'graph'
  }

  const isLoopback = Boolean(vm.access.isLoopback)
  const accessBadgeText = vm.access.canAccessSettings
    ? dict.loopbackAdminBadge
    : (isLoopback ? dict.loopbackReadOnlyBadge : dict.remoteViewerBadge)
  const accessBannerText = vm.access.canAccessSettings
    ? null
    : (isLoopback ? dict.loopbackReadOnlyNotice : dict.viewerOnlyNotice)

  const topbar = el('header', { className: 'uf-topbar' },
    el('div', { className: 'uf-brand' },
      el('img', { src: '/ui/logo.svg', alt: 'UnitFlow' }),
      el('span', { className: 'uf-brand-title', text: dict.brand }),
      el('span', { className: vm.access.canAccessSettings ? 'uf-badge uf-badge-complete' : 'uf-badge uf-badge-blocked' },
        el('span', { className: 'uf-dot' }),
        accessBadgeText,
      ),
      el('span', { className: state.sseConnected ? 'uf-badge uf-badge-complete' : 'uf-badge' },
        el('span', { className: 'uf-dot' }),
        state.sseConnected ? dict.liveConnected : dict.liveDisconnected,
      ),
    ),
    el('div', { className: 'uf-topbar-controls' },
      el('select', {
        className: 'uf-select',
        'aria-label': dict.theme,
        value: state.theme,
        onChange: ev => { applyTheme(ev.target.value, { persist: true }); render() },
      }, Object.values(HOST_THEMES).map(t => el('option', {
        value: t.id,
        text: state.locale === 'zh' ? t.labelZh : t.label,
      }))),
      el('select', {
        className: 'uf-select',
        'aria-label': dict.language,
        value: state.locale,
        onChange: ev => { applyLocale(ev.target.value, { persist: true }); render() },
      }, [
        el('option', { value: 'zh', text: '中文' }),
        el('option', { value: 'en', text: 'English' }),
      ]),
      el('button', { className: 'uf-btn', onClick: () => void refreshWorkflows() }, dict.refresh),
      el('button', { className: 'uf-btn', onClick: () => void handleLogout() }, dict.signOut),
    ),
  )

  const workflows = vm.overview?.workflows || []
  const sidebar = el('aside', { className: 'uf-sidebar' },
    el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title' },
        dict.workflows,
        el('span', { className: 'uf-badge', text: String(workflows.length) }),
      ),
      workflows.length
        ? el('div', { className: 'uf-wf-list' },
            workflows.map(wf => el('button', {
              className: `uf-wf-item${wf.workflowId === state.selectedWorkflowId ? ' is-selected' : ''}`,
              'data-uf-focus-key': `wf-${wf.workflowId}`,
              'aria-current': wf.workflowId === state.selectedWorkflowId ? 'true' : undefined,
              onClick: () => {
                if (wf.workflowId === state.selectedWorkflowId) return
                state.selectedWorkflowId = wf.workflowId
                state.snapshot = null
                state.selectedNodeId = null
                state.zoomMode = 'auto'
                render()
                void refreshWorkflows()
              },
            },
              el('div', { className: 'uf-wf-obj', text: wf.objective || wf.workflowId }),
              el('div', { className: 'uf-wf-meta' },
                el('span', { text: wf.workflowId }),
                el('span', { text: stageLabel(dict, wf.phase || 'ACTIVE') }),
              ),
            )))
        : el('div', { className: 'uf-muted', text: dict.noWorkflows }),
    ),
    vm.workflow?.isolationBadge ? el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: dict.isolation }),
      el('dl', { className: 'uf-kv' },
        el('dt', { text: 'Mode' }), el('dd', { text: vm.workflow.isolationBadge.isolationMode || vm.workflow.isolationBadge.mode || '—' }),
        el('dt', { text: 'OS Sandbox' }), el('dd', { text: vm.workflow.isolationBadge.osConfinementTier || vm.workflow.isolationBadge.osSandbox || '—' }),
        el('dt', { text: 'Materialize' }), el('dd', { text: vm.workflow.isolationBadge.materializationTier || '—' }),
        el('dt', { text: 'Changed Files' }), el('dd', { text: String(vm.workflow.isolationBadge.changedFileCount ?? 0) }),
      ),
    ) : null,
    vm.workflow?.budgetPanel ? el('div', { className: 'uf-card' },
      el('h2', { className: 'uf-card-title', text: dict.budget }),
      el('dl', { className: 'uf-kv' },
        el('dt', { text: 'Budget USD' }), el('dd', { text: `$${vm.workflow.budgetPanel.taskBudgetUsd ?? '—'}` }),
        el('dt', { text: 'Spent USD' }), el('dd', { text: `$${vm.workflow.budgetPanel.spentUsd ?? 0}` }),
        el('dt', { text: 'Reserve' }), el('dd', { text: `$${vm.workflow.budgetPanel.finalRevalidationReserveUsd ?? 0}` }),
      ),
    ) : null,
  )

  const tabItems = [
    { id: 'graph', label: dict.unitGraph },
    { id: 'roles', label: dict.rolesLeases },
    { id: 'evidence', label: dict.evidence },
    { id: 'timeline', label: dict.timeline },
  ]
  if (vm.access.canAccessSettings) {
    tabItems.push({ id: 'settings', label: dict.settings })
  }

  const tabs = el('nav', { className: 'uf-tabs', role: 'tablist', 'aria-label': dict.brand },
    tabItems.map(t => el('button', {
      className: `uf-tab${state.activeTab === t.id ? ' is-active' : ''}`,
      role: 'tab',
      'aria-selected': String(state.activeTab === t.id),
      'data-uf-focus-key': `tab-${t.id}`,
      onClick: () => {
        state.activeTab = t.id
        if (t.id === 'settings' && !state.settingsData) void loadSettings()
        render()
      },
    }, t.label)),
  )

  let tabBody = null
  if (state.activeTab === 'roles') tabBody = renderRolesTab(vm)
  else if (state.activeTab === 'evidence') tabBody = renderEvidenceTab(vm)
  else if (state.activeTab === 'timeline') tabBody = renderTimelineTab(vm)
  else if (state.activeTab === 'settings') tabBody = renderSettingsTab(vm)

  const currentFeedback = state.actionFeedback
    && (!state.actionFeedback.workflowId || state.actionFeedback.workflowId === state.selectedWorkflowId)
    ? state.actionFeedback
    : null

  return el('div', { className: 'uf-shell' },
    topbar,
    accessBannerText ? el('div', { className: 'uf-banner', role: 'status', text: accessBannerText }) : null,
    currentFeedback ? el('div', {
      className: `uf-banner ${currentFeedback.kind === 'error' ? 'uf-banner-error' : 'uf-banner-ok'}`,
      role: currentFeedback.kind === 'error' ? 'alert' : 'status',
      text: currentFeedback.text,
    }) : null,
    el('main', { className: 'uf-main' },
      sidebar,
      el('div', { className: 'uf-content', role: 'tabpanel' },
        tabs,
        state.activeTab !== 'settings' ? renderUnitGraphDock(vm) : null,
        tabBody,
      ),
    ),
  )
}

function isEditableElement(node) {
  if (!node || typeof node.tagName !== 'string') return false
  const tag = node.tagName.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(node.isContentEditable)
}

function render({ background = false } = {}) {
  const root = document.getElementById('app')
  if (!root) return

  // B-P1-04: Never interrupt active text editing or IME composition during background SSE refreshes.
  const activeEl = document.activeElement
  if (background && (state.isComposing || (activeEl && root.contains(activeEl) && isEditableElement(activeEl)))) {
    state.pendingBackgroundRender = true
    return
  }
  state.pendingBackgroundRender = false

  // Snapshot focus key, caret selection, and scroll positions before DOM update
  const prevFocusKey = state.returnFocusKey || activeEl?.getAttribute?.('data-uf-focus-key') || null
  const prevSelStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null
  const prevSelEnd = activeEl && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null
  const scrollSelectors = ['.uf-canvas-scroll', '.uf-node-inspector', '.uf-timeline']
  const savedScrolls = scrollSelectors.map(sel => {
    const node = root.querySelector(sel)
    return node ? [sel, node.scrollLeft, node.scrollTop] : null
  }).filter(Boolean)
  state.returnFocusKey = null

  root.replaceChildren(state.session?.authenticated ? renderDashboard() : renderAuthGate())

  // Open native modal <dialog> when fullscreen is active (B-P1-06)
  const fsDialog = root.querySelector('dialog.uf-fullscreen-dialog')
  if (fsDialog && !fsDialog.open) {
    try { fsDialog.showModal() } catch { fsDialog.setAttribute('open', '') }
  }

  for (const [sel, sl, st] of savedScrolls) {
    const node = root.querySelector(sel)
    if (node) {
      node.scrollLeft = sl
      node.scrollTop = st
    }
  }

  if (prevFocusKey) {
    const target = root.querySelector(`[data-uf-focus-key="${CSS.escape(prevFocusKey)}"]`)
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }) } catch { target.focus() }
      if (prevSelStart !== null && typeof target.setSelectionRange === 'function') {
        try { target.setSelectionRange(prevSelStart, prevSelEnd ?? prevSelStart) } catch {}
      }
    }
  }
}

document.addEventListener('compositionstart', () => { state.isComposing = true })
document.addEventListener('compositionend', () => {
  state.isComposing = false
  if (state.pendingBackgroundRender) render()
})
document.addEventListener('focusout', () => {
  if (!state.pendingBackgroundRender || state.isComposing) return
  setTimeout(() => {
    if (state.pendingBackgroundRender && !state.isComposing && !isEditableElement(document.activeElement)) {
      render()
    }
  }, 0)
})

async function boot() {
  applyTheme(state.theme)
  applyLocale(state.locale)
  try {
    await loadSession()
    if (state.session?.authenticated) {
      await refreshWorkflows()
      if (state.session?.canAccessSettings) {
        await loadSettings()
      }
      connectSse()
    }
  } catch (err) {
    state.loginError = err?.message || String(err)
  }
  render()
}

void boot()
