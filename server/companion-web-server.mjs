// SPDX-License-Identifier: GPL-3.0-only
// Reusable Zero-Dependency Optional HTTP/HTTPS Companion Web UI Server for CLI UnitFlow Harnesses
// (OpenCode CLI, Pi CLI, and custom UnitFlowCore hosts).
//
// Enforces the exact unified security and display contract across all frontends:
//   - Mandatory secret-key authentication (`POST /v1/auth/login`) -> opaque `uf_ck` HttpOnly; SameSite=Strict (+ Secure on HTTPS) cookie session cache
//   - Strict direct-loopback (`127.0.0.1` / `::1`) Settings & mutation boundary (`403 SETTINGS_LOOPBACK_ONLY` for remote IPs, reverse proxies, and forwarded headers)
//   - Pre-auth per-IP rate limiting + `X-UnitFlow-UI: 1` CSRF guard + anti-DNS-rebinding Host & Origin checks
//   - Live SSE streaming (`?format=message` and named-event modes) + bounded backlog pagination
//   - Direct `UnitFlowCore` `formatGraphView(display, plan)` projection for full hierarchical group graphs

import http from 'node:http'
import https from 'node:https'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { URL } from 'node:url'
import { createWebUiAssetLoader } from '../web/assets.mjs'
import { CORE_CLI_SETTINGS_GROUPS, validateSettingsDraft } from '../core/settings-schema.mjs'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost'])
const LOOPBACK_REMOTE_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const PROXY_FORWARD_HEADERS = Object.freeze([
  'x-forwarded-for',
  'forwarded',
  'x-real-ip',
  'cf-connecting-ip',
  'true-client-ip',
])

const WEB_UI_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ')

function isLoopbackBindHost(host) {
  const h = String(host ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  return LOOPBACK_HOSTS.has(h)
}

function normalizeHostHeader(rawHost) {
  return String(rawHost ?? '').trim().toLowerCase()
}

function extractHostname(hostHeader) {
  const h = normalizeHostHeader(hostHeader)
  if (!h) return ''
  if (h.startsWith('[')) {
    const end = h.indexOf(']')
    return end > 0 ? h.slice(1, end) : h
  }
  const idx = h.lastIndexOf(':')
  return idx > 0 ? h.slice(0, idx) : h
}

function isLoopbackOrigin(origin) {
  try {
    const u = new URL(origin)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const hn = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return LOOPBACK_HOSTS.has(hn)
  } catch {
    return false
  }
}

function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function constantTimeEqualsSecret(a, b) {
  const ha = createHash('sha256').update(String(a)).digest()
  const hb = createHash('sha256').update(String(b)).digest()
  return timingSafeEqual(ha, hb)
}

function parseCookies(cookieHeader) {
  const out = Object.create(null)
  const raw = String(cookieHeader ?? '')
  if (!raw) return out
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) out[k] = v
  }
  return out
}

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > maxBytes) {
        reject(Object.assign(new Error('BODY_TOO_LARGE'), { statusCode: 413, code: 'BODY_TOO_LARGE' }))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      try { resolve(JSON.parse(raw)) } catch {
        reject(Object.assign(new Error('INVALID_JSON'), { statusCode: 400, code: 'INVALID_JSON' }))
      }
    })
    req.on('error', reject)
  })
}

const IDLE_PHASES = new Set(['IDLE', 'NOT_STARTED', 'NOT_ADOPTED', 'PREPLANNING'])

/**
 * Derive authoritative workflow phase & rootOutcome by reconciling orchestrator
 * lifecycle state with the committed UnitFlowCore TransactionGraph status.
 * Prevents completed or active direct-engine graphs from displaying as IDLE/待启动.
 */
export function resolveCompanionWorkflowPhase(engine, orchestrator = null, sessionId = null, precomputedDisplay = null) {
  let phase = 'PREPLANNING'
  let rootOutcome = null
  let suspendedReason = null

  if (orchestrator && sessionId) {
    try {
      const st = orchestrator.status(sessionId)
      if (st?.phase) phase = st.phase
      if (st?.rootOutcome !== undefined) rootOutcome = st.rootOutcome
      suspendedReason = st?.reason ?? null
    } catch {}
  }

  let display = precomputedDisplay
  if (!display && engine?.graph?.read && engine?.graph?.status) {
    try {
      const state = engine.graph.read()
      if (state?.graph?.state?.plan) display = engine.graph.status(state)
    } catch {}
  }

  if (display && IDLE_PHASES.has(phase)) {
    if (display.rootOutcome === 'PASS' || display.goalReached === true) {
      phase = 'COMPLETE'
      rootOutcome = display.rootOutcome ?? 'PASS'
    } else if (display.rootOutcome === 'FAILED' || display.rootOutcome === 'BLOCK') {
      phase = 'FAILED'
      rootOutcome = display.rootOutcome
    } else if (display.suspended) {
      phase = 'PAUSED'
      suspendedReason = suspendedReason ?? display.suspended?.reason ?? null
    } else if (display.active) {
      phase = 'EXECUTING'
    } else if (Array.isArray(display.legalNext) && display.legalNext.length > 0) {
      phase = 'ACTIVE'
    }
  } else if (display && rootOutcome == null && display.rootOutcome) {
    rootOutcome = display.rootOutcome
  }

  return { phase, rootOutcome, suspendedReason }
}

/**
 * Project a live `UnitFlowCore` engine + orchestrator session into the unified
 * `unitflow.mproto.ui-snapshot.v1` view-model shape consumed by `unitflow-ui`.
 */
export function projectUnitFlowCoreSnapshot({
  workflowId,
  objective = '',
  engine,
  orchestrator = null,
  sessionId = null,
  formatGraphView,
  hostName = 'unitflow-cli',
  isolationMode = 'host-native',
  osConfinementTier = process.platform === 'linux' ? 'host-confined' : 'host-native',
  recentEvents = [],
} = {}) {
  const now = Date.now()
  let coreGraph = null
  let coreGraphStatus = 'empty'
  let revision = 0
  let activeRole = null
  let display = null

  if (engine?.graph?.read) {
    try {
      const state = engine.graph.read()
      if (state?.graph?.state?.plan) {
        revision = state.revision ?? state.graph.state.revision ?? 1
        display = engine.graph.status(state)
        coreGraph = formatGraphView({ ...display, skipChoices: [] }, state.graph.state.plan)
        coreGraphStatus = 'ready'
        activeRole = display.active?.role ?? null
      }
    } catch {
      coreGraphStatus = 'unavailable'
    }
  }

  const { phase, rootOutcome, suspendedReason } = resolveCompanionWorkflowPhase(engine, orchestrator, sessionId, display)

  const cards = (coreGraph?.nodes ?? [])
    .filter(n => n.kind === 'leaf' || (n.kind === 'unit' && n.mode === 'direct'))
    .map((n, idx) => ({
      handoffId: n.id,
      stepId: n.id,
      role: n.gate ? String(n.gate).toLowerCase() : (n.mode === 'direct' ? 'executor' : 'unit'),
      runId: `${workflowId}:${n.id}`,
      state: n.ruleState === 'PASS' || n.status === 'COMPLETE'
        ? 'COMMITTED'
        : n.status === 'ACTIVE' || n.ruleState === 'ACTIVE'
          ? 'CLAIMED'
          : n.ruleState === 'FAILED' || n.disposition === 'FAILED'
            ? 'REVOKED'
            : 'OFFERED',
      authority: hostName,
      generation: idx + 1,
      contractRev: revision || 1,
      toolEventCount: 0,
      activeLease: (n.status === 'ACTIVE' || n.ruleState === 'ACTIVE')
        ? { leaseId: `core-${n.id}`, entityId: hostName, entityTier: 'HOST' }
        : null,
      sealed: (n.ruleState === 'PASS' || n.status === 'COMPLETE')
        ? { verdict: n.ruleState || 'PASS', recordSha256: null, candidateDigest: null }
        : null,
    }))

  // P1-01 / B-P1-08: NEVER manufacture per-requirement verification or delivery claims from overall phase!
  // Individual requirement verification stays UNAVAILABLE unless explicit per-requirement evidence is supplied.
  const reqList = (engine?.config?.revision?.policy?.requirements ?? []).map(r => ({
    reqId: r.id ?? r.reqId ?? 'req',
    text: r.text ?? r.statement ?? '',
    mandatory: r.mandatory !== false,
    verificationStatus: r.verificationStatus || 'UNAVAILABLE',
    verificationMethod: r.verificationMethod || 'NONE',
    boundTestIds: Array.isArray(r.boundTestIds) ? r.boundTestIds : [],
  }))
  const authoritativeRootPass = phase === 'COMPLETE' && rootOutcome === 'PASS'

  const availableActions = []
  if (orchestrator && sessionId && !['COMPLETE'].includes(phase)) {
    if (phase === 'PAUSED' || phase === 'NEEDS_ATTENTION') {
      availableActions.push({ id: 'resume', label: 'Resume Workflow', authority: 'controller' })
    } else {
      availableActions.push({ id: 'pause', label: 'Pause Workflow', authority: 'controller' })
    }
  }

  return {
    schema: 'unitflow.mproto.ui-snapshot.v1',
    generatedAt: now,
    workflowId,
    objective: objective || coreGraph?.title || engine?.config?.revision?.policy?.objective || workflowId,
    header: {
      phase,
      checkpoint: activeRole || phase,
      suspendedReason,
      workflowLockHeld: Boolean(engine?.busy),
      activationMode: 'core-unified',
      contractRev: revision || 1,
      accRev: revision || 1,
      snapshotGeneration: revision || 1,
    },
    isolationBadge: {
      isolationMode,
      osConfinementTier,
      materializationTier: `${String(hostName || 'host').replace(/-unitflow$/, '')}-workspace`,
      changedFileCount: 0,
    },
    rolesGraph: {
      preplanningState: coreGraph ? 'COMMITTED' : 'PENDING',
      cards,
      fissionSubgraphs: [],
    },
    coreGraph,
    coreGraphStatus,
    evidenceMatrix: {
      requirements: reqList,
      bestCandidate: null,
      terminalGate: {
        terminalState: authoritativeRootPass ? 'ROOT_PASS_UNPROJECTED_RECEIPTS' : phase,
        canDeliver: authoritativeRootPass,
        reason: suspendedReason || (authoritativeRootPass
          ? 'Host workflow completed with rootOutcome=PASS (per-requirement receipts not projected by CLI companion)'
          : phase === 'COMPLETE'
            ? `Host workflow ended with rootOutcome=${rootOutcome ?? 'UNAVAILABLE'}`
            : null),
      },
    },
    budgetPanel: null,
    recentEvents: recentEvents.slice(-30),
    availableActions,
  }
}

export class CompanionEventRing {
  constructor(maxSize = 1000) {
    this.maxSize = Math.max(50, Number(maxSize) || 1000)
    this.seq = 0
    this.events = []
    this.listeners = new Set()
  }

  emit(type, { workflowId = null, payload = {} } = {}) {
    const ev = { seq: ++this.seq, ts: Date.now(), type, workflowId, payload }
    this.events.push(ev)
    if (this.events.length > this.maxSize) {
      this.events.splice(0, this.events.length - this.maxSize)
    }
    for (const fn of [...this.listeners]) {
      try { fn(ev) } catch {}
    }
    return ev
  }

  subscribe(fn) {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  listSince(sinceSeq = 0, { workflowId = null, limit = 200 } = {}) {
    const matching = this.events.filter(e => e.seq > sinceSeq && (!workflowId || e.workflowId === workflowId))
    const slice = matching.slice(0, limit)
    return {
      events: slice,
      hasMore: matching.length > slice.length,
      latestSeq: this.seq,
    }
  }

  listRecent(limit = 30, { workflowId = null } = {}) {
    const matching = workflowId ? this.events.filter(e => e.workflowId === workflowId) : this.events
    const n = Math.max(1, Number(limit) || 30)
    return {
      events: matching.slice(-n),
      hasMore: matching.length > n,
      latestSeq: this.seq,
    }
  }
}

export class UnitFlowCompanionWebServer {
  constructor({
    hostName = 'unitflow-cli',
    provider,
    eventRing = null,
    uiSecretKey = null,
    host = '127.0.0.1',
    port = 0,
    tlsOptions = null,
    trustedReverseProxy = false,
    allowedHosts = null,
    allowedOrigins = null,
    defaultTheme = 'default',
    cookieName = 'uf_ck',
    cookieTtlSeconds = 43200,
    maxCookieSessions = 256,
    maxLoginAttemptsPerMinute = 20,
    maxSseClients = 64,
    enforceLoopbackSettings = true,
    remoteAddressResolver = null,
    uiAssets = null,
  }) {
    this.hostName = String(hostName || 'unitflow-cli')
    this.provider = provider
    this.eventRing = eventRing ?? new CompanionEventRing()
    this.uiSecretKey = uiSecretKey
    this.host = host
    this.port = port
    this.tlsOptions = tlsOptions
    this.trustedReverseProxy = Boolean(trustedReverseProxy)
    this.allowedHosts = Array.isArray(allowedHosts) ? new Set(allowedHosts.map(normalizeHostHeader)) : null
    this.allowedOrigins = Array.isArray(allowedOrigins) ? new Set(allowedOrigins) : null
    this.defaultTheme = String(defaultTheme || 'default')
    this.cookieName = String(cookieName || 'uf_ck')
    this.cookieTtlSeconds = Math.max(60, Math.min(604800, Number(cookieTtlSeconds) || 43200))
    this.maxCookieSessions = Math.max(8, Number(maxCookieSessions) || 256)
    this.maxLoginAttemptsPerMinute = Math.max(3, Number(maxLoginAttemptsPerMinute) || 20)
    this.maxSseClients = Math.max(1, Number(maxSseClients) || 64)
    this.enforceLoopbackSettings = enforceLoopbackSettings !== false
    this.remoteAddressResolver = typeof remoteAddressResolver === 'function' ? remoteAddressResolver : null
    this.uiAssets = uiAssets ?? createWebUiAssetLoader()
    this.server = null
    this.boundPort = null
    this.sseClients = new Set()
    this.cookieSessions = new Map()
    this.loginRateWindows = new Map()
    this.unsubscribeBus = null
    this.sseSweepTimer = null
  }

  #clientRemoteAddress(req) {
    if (this.remoteAddressResolver) return String(this.remoteAddressResolver(req) ?? '').trim()
    return String(req.socket?.remoteAddress ?? '').trim()
  }

  #isDirectLoopbackRequest(req) {
    if (this.trustedReverseProxy) return false
    for (const h of PROXY_FORWARD_HEADERS) {
      if (req.headers[h] !== undefined && String(req.headers[h]).trim() !== '') return false
    }
    return LOOPBACK_REMOTE_ADDRS.has(this.#clientRemoteAddress(req).toLowerCase())
  }

  #checkHostAndOrigin(req) {
    const rawHost = normalizeHostHeader(req.headers.host)
    if (!rawHost) return { ok: false, status: 403, errorCode: 'HOST_NOT_ALLOWED' }
    const hostname = extractHostname(rawHost)
    if (this.allowedHosts) {
      if (!this.allowedHosts.has(rawHost) && !this.allowedHosts.has(hostname)) {
        return { ok: false, status: 403, errorCode: 'HOST_NOT_ALLOWED' }
      }
    } else if (isLoopbackBindHost(this.host)) {
      if (!LOOPBACK_HOSTS.has(hostname)) return { ok: false, status: 403, errorCode: 'HOST_NOT_ALLOWED' }
    } else {
      const bindHost = String(this.host).trim().toLowerCase().replace(/^\[|\]$/g, '')
      if (hostname !== bindHost) return { ok: false, status: 403, errorCode: 'HOST_NOT_ALLOWED' }
    }

    const origin = req.headers.origin ? String(req.headers.origin).trim() : null
    if (origin) {
      if (this.allowedOrigins) {
        if (!this.allowedOrigins.has(origin)) return { ok: false, status: 403, errorCode: 'ORIGIN_NOT_ALLOWED' }
      } else if (!isLoopbackOrigin(origin)) {
        const scheme = this.tlsOptions ? 'https' : 'http'
        if (origin.toLowerCase() !== `${scheme}://${rawHost}`) {
          return { ok: false, status: 403, errorCode: 'ORIGIN_NOT_ALLOWED' }
        }
      }
    }
    return { ok: true }
  }

  #checkLoginRateLimit(clientKey) {
    const now = Date.now()
    const windowMs = 60000
    const list = (this.loginRateWindows.get(clientKey) ?? []).filter(ts => now - ts < windowMs)
    if (list.length >= this.maxLoginAttemptsPerMinute) {
      this.loginRateWindows.set(clientKey, list)
      return { allowed: false, status: 429, errorCode: 'RATE_LIMIT_EXCEEDED' }
    }
    if (!this.loginRateWindows.has(clientKey) && this.loginRateWindows.size >= 2048) {
      for (const [k, tsList] of [...this.loginRateWindows.entries()]) {
        if (!tsList.some(ts => now - ts < windowMs)) this.loginRateWindows.delete(k)
      }
      if (this.loginRateWindows.size >= 2048) {
        const oldestKey = this.loginRateWindows.keys().next().value
        if (oldestKey) this.loginRateWindows.delete(oldestKey)
      }
    }
    list.push(now)
    this.loginRateWindows.set(clientKey, list)
    return { allowed: true }
  }

  #buildSetCookieHeader(rawToken, maxAgeSeconds) {
    const parts = [
      `${this.cookieName}=${rawToken}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Strict',
      `Max-Age=${maxAgeSeconds}`,
    ]
    if (this.tlsOptions) parts.push('Secure')
    return parts.join('; ')
  }

  #disposeCookieSession(digest) {
    if (!digest) return
    this.cookieSessions.delete(digest)
    for (const client of [...this.sseClients]) {
      if (client.sessionHash === digest) {
        this.sseClients.delete(client)
        try { client.res.end() } catch {}
      }
    }
  }

  #readCookieSession(req) {
    const cookies = parseCookies(req.headers.cookie)
    const raw = cookies[this.cookieName]
    if (!raw) return null
    const digest = sha256Hex(raw)
    const entry = this.cookieSessions.get(digest)
    if (!entry) return null
    if (Date.now() >= entry.expiresAt) {
      this.#disposeCookieSession(digest)
      return null
    }
    return { ...entry, sessionHash: digest }
  }

  #createCookieSession() {
    const raw = randomBytes(32).toString('base64url')
    const digest = sha256Hex(raw)
    const now = Date.now()
    const expiresAt = now + this.cookieTtlSeconds * 1000
    if (this.cookieSessions.size >= this.maxCookieSessions) {
      const oldest = this.cookieSessions.keys().next().value
      if (oldest) this.#disposeCookieSession(oldest)
    }
    this.cookieSessions.set(digest, { role: 'admin', createdAt: now, expiresAt })
    return { raw, digest, maxAge: this.cookieTtlSeconds, expiresAt }
  }

  #authenticate(req, { isMutation = false } = {}) {
    const authHdr = String(req.headers.authorization ?? '').trim()
    if (authHdr.startsWith('Bearer ')) {
      const raw = authHdr.slice('Bearer '.length).trim()
      if (raw && this.uiSecretKey && constantTimeEqualsSecret(raw, this.uiSecretKey)) {
        return { ok: true, authenticated: true, authMethod: 'bearer', role: 'admin' }
      }
      return { ok: false, status: 401, errorCode: 'UNAUTHORIZED_SECRET' }
    }
    const cookieSess = this.#readCookieSession(req)
    if (cookieSess) {
      if (isMutation && String(req.headers['x-unitflow-ui'] ?? '').trim() !== '1') {
        return { ok: false, status: 403, errorCode: 'CSRF_HEADER_REQUIRED' }
      }
      return {
        ok: true,
        authenticated: true,
        authMethod: 'cookie',
        role: cookieSess.role,
        sessionHash: cookieSess.sessionHash,
        expiresAt: cookieSess.expiresAt,
      }
    }
    return { ok: false, status: 401, errorCode: 'AUTH_REQUIRED' }
  }

  #buildClientAccess(req, authenticated) {
    const isLoopback = this.#isDirectLoopbackRequest(req)
    const canAdmin = Boolean(authenticated && isLoopback)
    return {
      authenticated: Boolean(authenticated),
      authRequired: true,
      role: authenticated ? (canAdmin ? 'admin' : 'viewer') : null,
      scope: authenticated ? (canAdmin ? 'admin' : 'ui_readonly') : null,
      isLoopback,
      canAccessSettings: canAdmin,
      canEditSettings: canAdmin,
      canRunAdminActions: canAdmin,
      viewerMode: canAdmin ? 'loopback-admin' : 'read-only-viewer',
      defaultTheme: this.defaultTheme,
    }
  }

  #sendJson(req, res, status, data, extraHeaders = {}) {
    const origin = req.headers.origin ? String(req.headers.origin) : null
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'access-control-allow-headers': 'content-type, authorization, x-unitflow-ui',
      'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      ...(origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' } : {}),
      ...extraHeaders,
    }
    res.writeHead(status, headers)
    res.end(JSON.stringify(data))
  }

  #formatSseFrame(ev, messageMode) {
    return messageMode
      ? `id: ${ev.seq}\ndata: ${JSON.stringify(ev)}\n\n`
      : `id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`
  }

  #sweep() {
    const now = Date.now()
    for (const [digest, sess] of [...this.cookieSessions.entries()]) {
      if (now >= sess.expiresAt) this.#disposeCookieSession(digest)
    }
    for (const [k, list] of [...this.loginRateWindows.entries()]) {
      const fresh = list.filter(ts => now - ts < 60000)
      if (fresh.length === 0) this.loginRateWindows.delete(k)
      else this.loginRateWindows.set(k, fresh)
    }
  }

  #cleanupLifecycle() {
    this.unsubscribeBus?.()
    this.unsubscribeBus = null
    if (this.sseSweepTimer) {
      clearInterval(this.sseSweepTimer)
      this.sseSweepTimer = null
    }
  }

  async start() {
    if (this._lifecycleState === 'STARTING' || this._lifecycleState === 'RUNNING' || this.server) {
      throw Object.assign(new Error('COMPANION_SERVER_ALREADY_STARTED'), { code: 'COMPANION_SERVER_ALREADY_STARTED' })
    }
    if (this._lifecycleState === 'STOPPING' && this._stopPromise) {
      await this._stopPromise
    }
    if (!this.uiSecretKey || String(this.uiSecretKey).trim().length < 8) {
      throw Object.assign(new Error('WEB_UI_SECRET_REQUIRED: uiSecretKey (>= 8 chars) is required.'), { code: 'WEB_UI_SECRET_REQUIRED' })
    }
    if (!isLoopbackBindHost(this.host) && !this.tlsOptions && !this.trustedReverseProxy) {
      throw Object.assign(new Error('REMOTE_TLS_OR_TRUSTED_PROXY_REQUIRED'), { code: 'REMOTE_TLS_OR_TRUSTED_PROXY_REQUIRED' })
    }
    if (!this.uiAssets?.hasCoreViewModel) {
      throw Object.assign(new Error('WEB_UI_CORE_VIEW_MODEL_MISSING'), { code: 'WEB_UI_CORE_VIEW_MODEL_MISSING' })
    }

    // Reserve startup ownership synchronously before any await (prevents concurrent start() orphaning).
    this._lifecycleState = 'STARTING'
    this._stopRequestedDuringStart = false

    const startTask = (async () => {
      const handler = (req, res) => { void this.#handleRequest(req, res) }
      const srv = this.tlsOptions ? https.createServer(this.tlsOptions, handler) : http.createServer(handler)
      srv.headersTimeout = 15000
      srv.requestTimeout = 60000
      srv.keepAliveTimeout = 30000

      this.unsubscribeBus = this.eventRing.subscribe(ev => {
        for (const client of [...this.sseClients]) {
          if (client.sessionHash && !this.cookieSessions.has(client.sessionHash)) {
            this.sseClients.delete(client)
            try { client.res.end() } catch {}
            continue
          }
          if (client.workflowId && ev.workflowId && client.workflowId !== ev.workflowId) continue
          try { client.res.write(this.#formatSseFrame(ev, client.messageMode)) } catch {}
        }
      })
      this.sseSweepTimer = setInterval(() => this.#sweep(), 15000)
      this.sseSweepTimer.unref?.()

      try {
        await new Promise((resolve, reject) => {
          srv.once('error', reject)
          srv.listen(this.port, this.host, resolve)
        })
      } catch (err) {
        this.#cleanupLifecycle()
        try { srv.close() } catch {}
        this._lifecycleState = 'STOPPED'
        throw err
      }

      if (this._stopRequestedDuringStart) {
        this.#cleanupLifecycle()
        await new Promise(resolve => srv.close(resolve))
        this._lifecycleState = 'STOPPED'
        throw Object.assign(new Error('COMPANION_SERVER_STOPPED_DURING_START'), { code: 'COMPANION_SERVER_STOPPED_DURING_START' })
      }

      this.server = srv
      this._lifecycleState = 'RUNNING'
      const addr = this.server.address()
      this.boundPort = addr.port
      const scheme = this.tlsOptions ? 'https' : 'http'
      const hostDisplay = addr.address.includes(':') ? `[${addr.address}]` : addr.address
      return {
        host: addr.address,
        port: addr.port,
        scheme,
        hostName: this.hostName,
        baseUrl: `${scheme}://${hostDisplay}:${addr.port}`,
        webUiUrl: `${scheme}://${hostDisplay}:${addr.port}/`,
      }
    })()

    this._startPromise = startTask
    try {
      return await startTask
    } finally {
      if (this._startPromise === startTask) this._startPromise = null
    }
  }

  async stop() {
    if (this._lifecycleState === 'STOPPING' && this._stopPromise) {
      return this._stopPromise
    }
    const stopTask = (async () => {
      if (this._lifecycleState === 'STARTING' && this._startPromise) {
        this._stopRequestedDuringStart = true
        try { await this._startPromise } catch {}
      }
      this._lifecycleState = 'STOPPING'
      this.#cleanupLifecycle()
      for (const c of this.sseClients) {
        try { c.res.end() } catch {}
      }
      this.sseClients.clear()
      this.cookieSessions.clear()
      this.loginRateWindows.clear()
      if (this.server) {
        const srv = this.server
        this.server = null
        await new Promise(resolve => srv.close(resolve))
      }
      this._lifecycleState = 'STOPPED'
    })()
    this._stopPromise = stopTask
    try {
      await stopTask
    } finally {
      if (this._stopPromise === stopTask) this._stopPromise = null
    }
  }

  async #handleRequest(req, res) {
    const netCheck = this.#checkHostAndOrigin(req)
    if (!netCheck.ok) return this.#sendJson(req, res, netCheck.status, { ok: false, errorCode: netCheck.errorCode })

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-headers': 'content-type, authorization, x-unitflow-ui',
        'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      })
      res.end()
      return
    }

    const scheme = this.tlsOptions ? 'https' : 'http'
    const url = new URL(req.url, `${scheme}://${req.headers.host || '127.0.0.1'}`)
    const pathname = url.pathname

    try {
      // Static Web UI assets
      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html' || pathname.startsWith('/ui/'))) {
        const asset = this.uiAssets.getAsset(pathname)
        if (!asset) return this.#sendJson(req, res, 404, { ok: false, errorCode: 'UI_ASSET_NOT_FOUND' })
        res.writeHead(200, {
          'content-type': asset.contentType,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
          'content-security-policy': WEB_UI_CSP,
        })
        res.end(asset.body)
        return
      }

      if (req.method === 'GET' && pathname === '/v1/health') {
        return this.#sendJson(req, res, 200, {
          ok: true,
          server: `unitflow-companion:${this.hostName}`,
          webUiEnabled: true,
          now: Date.now(),
        })
      }

      if (req.method === 'GET' && pathname === '/v1/auth/session') {
        const auth = this.#authenticate(req)
        return this.#sendJson(req, res, 200, {
          ok: true,
          ...this.#buildClientAccess(req, auth.ok),
        })
      }

      if (req.method === 'POST' && pathname === '/v1/auth/login') {
        const rl = this.#checkLoginRateLimit(this.#clientRemoteAddress(req) || 'unknown')
        if (!rl.allowed) return this.#sendJson(req, res, rl.status, { ok: false, errorCode: rl.errorCode })
        const ct = String(req.headers['content-type'] ?? '').toLowerCase()
        if (!ct.includes('application/json')) return this.#sendJson(req, res, 415, { ok: false, errorCode: 'UNSUPPORTED_MEDIA_TYPE' })
        const body = await readJsonBody(req, 16 * 1024)
        const candidate = String(body.secretKey ?? body.key ?? body.token ?? '').trim()
        if (!candidate) return this.#sendJson(req, res, 400, { ok: false, errorCode: 'SECRET_KEY_REQUIRED' })
        if (!constantTimeEqualsSecret(candidate, this.uiSecretKey)) {
          return this.#sendJson(req, res, 401, { ok: false, errorCode: 'INVALID_SECRET_KEY' })
        }
        const created = this.#createCookieSession()
        return this.#sendJson(req, res, 200, {
          ok: true,
          session: this.#buildClientAccess(req, true),
        }, {
          'set-cookie': this.#buildSetCookieHeader(created.raw, created.maxAge),
        })
      }

      if (req.method === 'POST' && pathname === '/v1/auth/logout') {
        const sess = this.#readCookieSession(req)
        if (sess?.sessionHash) this.#disposeCookieSession(sess.sessionHash)
        return this.#sendJson(req, res, 200, { ok: true }, {
          'set-cookie': this.#buildSetCookieHeader('', 0),
        })
      }

      if (req.method === 'GET' && pathname === '/v1/capabilities') {
        const auth = this.#authenticate(req)
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        return this.#sendJson(req, res, 200, {
          protocol: 'unitflow.companion.control-api.v1',
          hostName: this.hostName,
          platform: process.platform,
          supportsWebUi: true,
          supportsCookieSession: true,
          loopbackOnlySettings: this.enforceLoopbackSettings,
          supportsSseStream: true,
          clientAccess: this.#buildClientAccess(req, true),
        })
      }

      if (req.method === 'GET' && pathname === '/v1/settings') {
        const auth = this.#authenticate(req)
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        if (this.enforceLoopbackSettings && !this.#isDirectLoopbackRequest(req)) {
          return this.#sendJson(req, res, 403, { ok: false, errorCode: 'SETTINGS_LOOPBACK_ONLY' })
        }
        const st = await this.provider.getSettings()
        return this.#sendJson(req, res, 200, {
          ok: true,
          isLoopback: true,
          version: st.version ?? 1,
          values: st.values ?? {},
          groups: st.groups ?? CORE_CLI_SETTINGS_GROUPS,
          immutableInvariants: st.immutableInvariants ?? {
            loopbackOnlySettings: true,
            httpOnlyCookieSession: true,
            hostName: this.hostName,
          },
        })
      }

      if (req.method === 'PATCH' && (pathname === '/v1/settings' || pathname === '/v1/config')) {
        const auth = this.#authenticate(req, { isMutation: true })
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { updated: false, errorCode: auth.errorCode })
        if (this.enforceLoopbackSettings && !this.#isDirectLoopbackRequest(req)) {
          return this.#sendJson(req, res, 403, { updated: false, errorCode: 'SETTINGS_LOOPBACK_ONLY' })
        }
        const body = await readJsonBody(req)
        const patch = body.patch ?? body
        const current = await this.provider.getSettings()
        const groups = current.groups ?? CORE_CLI_SETTINGS_GROUPS
        const check = validateSettingsDraft(patch, current.values ?? {}, 'en', { groups })
        if (!check.valid) {
          return this.#sendJson(req, res, 400, {
            updated: false,
            errorCode: 'SETTINGS_VALIDATION_FAILED',
            errors: Object.values(check.errors),
          })
        }
        const resPatch = await this.provider.patchSettings(check.patch)
        if (resPatch.updated === false) {
          return this.#sendJson(req, res, 400, {
            updated: false,
            errorCode: resPatch.errorCode || 'SETTINGS_PATCH_REJECTED',
            reason: resPatch.reason || null,
            values: resPatch.values ?? (await this.provider.getSettings()).values,
            version: resPatch.version,
          })
        }
        this.eventRing.emit('config.updated', { payload: { changedKeys: Object.keys(check.patch) } })
        return this.#sendJson(req, res, 200, {
          updated: true,
          values: resPatch.values ?? (await this.provider.getSettings()).values,
          ...resPatch,
        })
      }

      if (req.method === 'GET' && pathname === '/v1/workflows') {
        const auth = this.#authenticate(req)
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        const workflows = await this.provider.listWorkflows()
        return this.#sendJson(req, res, 200, {
          schema: 'unitflow.mproto.server-overview.v1',
          generatedAt: Date.now(),
          workflowCount: workflows.length,
          workflows,
          latestEventSeq: this.eventRing.seq,
        })
      }

      if (req.method === 'GET' && pathname === '/v1/events/stream') {
        const auth = this.#authenticate(req)
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        if (this.sseClients.size >= this.maxSseClients) {
          return this.#sendJson(req, res, 503, { ok: false, errorCode: 'SSE_CLIENT_LIMIT_REACHED' })
        }
        const workflowId = url.searchParams.get('workflowId') || null
        const since = Number(req.headers['last-event-id'] ?? url.searchParams.get('since') ?? 0) || 0
        const messageMode = url.searchParams.get('format') === 'message'
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-transform',
          connection: 'keep-alive',
        })
        res.write(': connected\n\n')
        res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, latestSeq: this.eventRing.seq })}\n\n`)
        let cursor = since
        let emitted = 0
        while (emitted < 1000) {
          const page = this.eventRing.listSince(cursor, { workflowId, limit: 200 })
          if (page.events.length === 0) break
          for (const ev of page.events) {
            cursor = Math.max(cursor, ev.seq)
            res.write(this.#formatSseFrame(ev, messageMode))
            emitted += 1
          }
          if (!page.hasMore) break
        }
        const client = { res, workflowId, messageMode, sessionHash: auth.sessionHash ?? null }
        this.sseClients.add(client)
        req.on('close', () => { this.sseClients.delete(client) })
        return
      }

      const uiMatch = pathname.match(/^\/v1\/workflows\/([^/]+)\/ui$/)
      if (req.method === 'GET' && uiMatch) {
        const auth = this.#authenticate(req)
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        const wfId = decodeURIComponent(uiMatch[1])
        const snap = await this.provider.getWorkflowSnapshot(wfId)
        if (!snap) return this.#sendJson(req, res, 404, { ok: false, errorCode: 'WORKFLOW_NOT_FOUND' })
        return this.#sendJson(req, res, 200, snap)
      }

      const actMatch = pathname.match(/^\/v1\/workflows\/([^/]+)\/actions$/)
      if (req.method === 'POST' && actMatch) {
        const auth = this.#authenticate(req, { isMutation: true })
        if (!auth.ok) return this.#sendJson(req, res, auth.status, { ok: false, errorCode: auth.errorCode })
        if (this.enforceLoopbackSettings && !this.#isDirectLoopbackRequest(req)) {
          return this.#sendJson(req, res, 403, { ok: false, errorCode: 'SETTINGS_LOOPBACK_ONLY' })
        }
        const wfId = decodeURIComponent(actMatch[1])
        const body = await readJsonBody(req)
        if (typeof this.provider.runAction !== 'function') {
          return this.#sendJson(req, res, 400, { ok: false, errorCode: 'ACTIONS_UNSUPPORTED' })
        }
        const out = await this.provider.runAction(wfId, body.action, body)
        this.eventRing.emit('workflow.action', { workflowId: wfId, payload: { action: body.action, ok: Boolean(out?.ok) } })
        return this.#sendJson(req, res, out?.ok === false ? 400 : 200, out ?? { ok: true })
      }

      return this.#sendJson(req, res, 404, { ok: false, errorCode: 'NOT_FOUND' })
    } catch (err) {
      const status = err?.statusCode ?? 500
      return this.#sendJson(req, res, status, {
        ok: false,
        errorCode: typeof err?.code === 'string' ? err.code : 'INTERNAL_ERROR',
      })
    }
  }
}
