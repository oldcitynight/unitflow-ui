// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOST_THEMES,
  HOST_PLACEMENT_PROFILES,
  buildThemeCss,
  buildAllThemesCss,
  UI_LOCALE,
  mapRawStateToSemanticTone,
  normalizeMProtoSnapshotToGraph,
  buildUnifiedViewModel,
  SETTINGS_GROUPS,
  getSettingsSchema,
  coerceFieldValue,
  validateSettingsDraft,
  DSH_PLACEMENT_PROFILE,
  DSH_LOCALIZED_CSS,
  adaptSettingsGroupsForDsh,
  createWebUiAssetLoader,
  CompanionEventRing,
  UnitFlowCompanionWebServer,
  projectUnitFlowCoreSnapshot,
} from '../index.mjs'

test('host themes cover all frontends and generate valid --uf-* semantic CSS', () => {
  for (const id of ['default', 'dsh', 'codex', 'chatgpt', 'antigravity', 'opencode', 'pi']) {
    assert.ok(HOST_THEMES[id], `missing theme ${id}`)
    const css = buildThemeCss(id)
    assert.match(css, /--uf-bg:/)
    assert.match(css, /--uf-complete:/)
    assert.match(css, /--uf-failed:/)
  }
  assert.match(DSH_LOCALIZED_CSS, /--dsw-alias-bg-base/)
  assert.equal(DSH_PLACEMENT_PROFILE.unitGraphPlacement, 'conversation-above-composer-collapsible-dock')
  assert.equal(DSH_PLACEMENT_PROFILE.settingsPlacement, 'host-plugin-settings-slot')
  assert.equal(HOST_PLACEMENT_PROFILES['codex-companion'].requiresSecretKeyAuth, true)
  assert.equal(HOST_PLACEMENT_PROFILES['chatgpt-companion'].usesHttpOnlyCookieCache, true)
  const allCss = buildAllThemesCss()
  assert.match(allCss, /\[data-uf-theme="codex"\]/)
  assert.match(allCss, /\[data-uf-theme="chatgpt"\]/)
  assert.match(allCss, /\[data-uf-theme="dsh"\]/)
})

test('paradigm maps COMMITTED handoffs as COMPLETE, carries generation metadata, respects v2 excluded branches, and strips admin actions for non-loopback viewers', () => {
  const sampleSnapshot = {
    workflowId: 'wf_demo_01',
    objective: 'Implement feature X cleanly',
    header: { phase: 'EXECUTING', contractRev: 2 },
    rolesGraph: {
      cards: [
        { handoffId: 'ho_1', role: 'executor', generation: 1, state: 'COMMITTED', authority: 'MUTATION_WORKSPACE', toolEventCount: 5, contractRev: 1 },
        { handoffId: 'ho_2', role: 'result_check', generation: 2, state: 'CLAIMED', authority: 'READONLY_AUDIT', toolEventCount: 2, contractRev: 2 },
      ],
      fissionSubgraphs: [],
    },
    availableActions: [{ id: 'export', label: 'Export' }, { id: 'revoke_active', label: 'Revoke' }],
  }

  const graph = normalizeMProtoSnapshotToGraph(sampleSnapshot)
  assert.equal(graph.nodes.length, 3) // 1 container + 2 leaves
  assert.equal(graph.nodes[1].status, 'COMPLETE')
  assert.equal(graph.nodes[1].meta.generation, 1)
  assert.equal(graph.nodes[2].meta.generation, 2)
  assert.equal(graph.edges.length, 1)
  assert.equal(graph.active.nodeId, 'ho_2')
  assert.equal(mapRawStateToSemanticTone('COMMITTED'), 'complete')
  assert.equal(mapRawStateToSemanticTone('CLAIMED'), 'inProgress')
  assert.equal(mapRawStateToSemanticTone('REVOKED'), 'failed')
  assert.equal(mapRawStateToSemanticTone('STALE'), 'blocked')

  const remoteVm = buildUnifiedViewModel({
    snapshot: sampleSnapshot,
    session: { authenticated: true, role: 'viewer', isLoopback: false, canAccessSettings: false, canEditSettings: false, canRunAdminActions: false },
    locale: 'zh',
  })
  assert.equal(remoteVm.access.viewerMode, 'read-only-viewer')
  assert.equal(remoteVm.access.canAccessSettings, false)
  assert.deepEqual(remoteVm.workflow.availableActions, [])
  assert.deepEqual(remoteVm.unitGraph.progress, { done: 1, total: 2, excluded: 0 })

  const loopbackVm = buildUnifiedViewModel({
    snapshot: sampleSnapshot,
    session: { authenticated: true, role: 'admin', isLoopback: true, canAccessSettings: true, canEditSettings: true, canRunAdminActions: true },
    locale: 'en',
  })
  assert.equal(loopbackVm.access.viewerMode, 'loopback-admin')
  assert.equal(loopbackVm.workflow.availableActions.length, 2)
  assert.equal(loopbackVm.dict.settings, UI_LOCALE.en.settings)

  // Version-2 Core graph progress must exclude NOT_SELECTED branches and count ruleState === 'PASS'
  const v2Vm = buildUnifiedViewModel({
    snapshot: {
      ...sampleSnapshot,
      coreGraph: {
        title: 'Core v2 graph',
        hierarchy: { version: 2, focusScopeId: 'root' },
        nodes: [
          { id: 'root', parent: null, kind: 'unit', mode: 'planned', ruleState: 'PASS', branchState: 'SELECTED' },
          { id: 'u1', parent: 'root', kind: 'unit', mode: 'direct', ruleState: 'PASS', branchState: 'SELECTED' },
          { id: 'u2', parent: 'root', kind: 'unit', mode: 'direct', ruleState: 'READY', branchState: 'NOT_SELECTED' },
        ],
        edges: [],
        legalNext: [],
        active: null,
      },
    },
    session: { authenticated: true, role: 'admin', isLoopback: true, canAccessSettings: true, canEditSettings: true, canRunAdminActions: true },
  })
  assert.equal(v2Vm.unitGraph.source, 'core')
  assert.deepEqual(v2Vm.unitGraph.progress, { done: 2, total: 2, excluded: 1 })
})

test('settings schema covers all 21 writable keys, rejects blank/invalid numerics without partial save, and adapts JSON hints for DSH', () => {
  const zhSchema = getSettingsSchema('zh')
  assert.equal(zhSchema.length, SETTINGS_GROUPS.length)
  const allKeys = zhSchema.flatMap(g => g.fields.map(f => f.key))
  assert.equal(allKeys.length, 21, 'Expected all 21 backend-writable config keys covered')
  for (const key of ['remoteHostIsolated', 'defaultBillingAttestation', 'roToolchainPaths']) {
    assert.ok(allKeys.includes(key), `Missing writable key ${key}`)
  }

  const execGroup = zhSchema.find(g => g.id === 'execution')
  const modeField = execGroup.fields.find(f => f.key === 'activationMode')
  assert.equal(coerceFieldValue(modeField, 'classic'), 'classic')
  assert.equal(coerceFieldValue(modeField, 'invalid-mode'), undefined)

  const budgetGroup = zhSchema.find(g => g.id === 'leases_budgets')
  const ttlField = budgetGroup.fields.find(f => f.key === 'defaultLeaseTtlMs')
  assert.equal(coerceFieldValue(ttlField, '900000'), 900000)
  assert.equal(coerceFieldValue(ttlField, '500'), undefined)
  assert.equal(coerceFieldValue(ttlField, ''), undefined, 'Blank string must NOT coerce to 0')
  assert.equal(coerceFieldValue(ttlField, '   '), undefined)

  const base = { defaultLeaseTtlMs: 120000, maxWorkReturns: 2 }
  const badDraft = validateSettingsDraft({ defaultLeaseTtlMs: '500', maxWorkReturns: '4' }, base, 'zh')
  assert.equal(badDraft.valid, false)
  assert.ok(badDraft.errors.defaultLeaseTtlMs)

  const blankDraft = validateSettingsDraft({ defaultLeaseTtlMs: 120000, maxWorkReturns: '' }, base, 'en')
  assert.equal(blankDraft.valid, false)
  assert.ok(blankDraft.errors.maxWorkReturns)

  const goodDraft = validateSettingsDraft({ defaultLeaseTtlMs: 120000, maxWorkReturns: '4' }, base, 'zh')
  assert.equal(goodDraft.valid, true)
  assert.deepEqual(goodDraft.patch, { maxWorkReturns: 4 })

  const dshAdapted = adaptSettingsGroupsForDsh()
  const dshDeps = dshAdapted[0].fields.find(f => f.key === 'roMountDeps')
  assert.equal(dshDeps.type, 'json')
  assert.match(dshDeps.hint, /\["node_modules", "\.venv"\]/)
})

test('web asset loader serves allowlisted modules, prepends theme CSS, resolves UnitFlowCore browser layout, and blocks traversal', () => {
  const loader = createWebUiAssetLoader()
  assert.equal(loader.hasCoreViewModel, true)
  const indexAsset = loader.getAsset('/')
  assert.ok(indexAsset)
  assert.match(indexAsset.contentType, /text\/html/)
  assert.match(indexAsset.body, /\/ui\/app\.mjs/)

  const cssAsset = loader.getAsset('/ui/styles.css')
  assert.ok(cssAsset)
  assert.match(cssAsset.body, /--uf-bg:/)
  assert.match(cssAsset.body, /\[data-uf-theme="chatgpt"\]/)

  const coreAsset = loader.getAsset('/ui/core/view-model-browser.mjs')
  assert.ok(coreAsset)
  assert.match(coreAsset.body, /export function branchLayout/)

  assert.equal(loader.getAsset('/../package.json'), null)
  assert.equal(loader.getAsset('/ui/../../etc/passwd'), null)
  assert.equal(loader.getAsset('/nonexistent.js'), null)
})

test('UnitFlowCompanionWebServer enforces secret-key + uf_ck cookie auth and 127.0.0.1 loopback-only Settings for CLI hosts', async () => {
  const settingsState = { supervision: true, maxRequestsPerTask: 32, timeoutMs: 300000, maxOutputTokens: 8192 }
  let simulatedIp = '127.0.0.1'
  const ring = new CompanionEventRing()
  const srv = new UnitFlowCompanionWebServer({
    hostName: 'opencode-unitflow',
    defaultTheme: 'opencode',
    uiSecretKey: 'cli-companion-secret-2026',
    eventRing: ring,
    remoteAddressResolver: () => simulatedIp,
    provider: {
      listWorkflows: () => [{ workflowId: 'wf_cli_1', objective: 'CLI companion test', phase: 'EXECUTING' }],
      getWorkflowSnapshot: id => (id === 'wf_cli_1' ? {
        schema: 'unitflow.mproto.ui-snapshot.v1',
        workflowId: 'wf_cli_1',
        objective: 'CLI companion test',
        header: { phase: 'EXECUTING', contractRev: 1 },
        rolesGraph: { cards: [], fissionSubgraphs: [] },
        availableActions: [{ id: 'pause', label: 'Pause' }],
      } : null),
      getSettings: () => ({ version: 1, values: { ...settingsState } }),
      patchSettings: patch => { Object.assign(settingsState, patch); return { updated: true, values: { ...settingsState } } },
      runAction: (_id, action) => ({ ok: true, action }),
    },
  })

  const bound = await srv.start()
  try {
    // 1. Unauthenticated blocked (401)
    const unauth = await fetch(`${bound.baseUrl}/v1/workflows`)
    assert.equal(unauth.status, 401)

    // 2. Secret-key login -> uf_ck HttpOnly SameSite=Strict cookie
    const login = await fetch(`${bound.baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ secretKey: 'cli-companion-secret-2026' }),
    })
    assert.equal(login.status, 200)
    const setCookie = login.headers.get('set-cookie') || ''
    assert.match(setCookie, /^uf_ck=/)
    assert.match(setCookie, /HttpOnly/)
    assert.match(setCookie, /SameSite=Strict/)
    const ck = setCookie.split(';')[0]

    // 3. Loopback Settings GET & PATCH succeed with X-UnitFlow-UI: 1
    const getSet = await fetch(`${bound.baseUrl}/v1/settings`, { headers: { cookie: ck } })
    assert.equal(getSet.status, 200)
    const csrfFail = await fetch(`${bound.baseUrl}/v1/settings`, {
      method: 'PATCH',
      headers: { cookie: ck, 'content-type': 'application/json' },
      body: JSON.stringify({ patch: { maxRequestsPerTask: 64 } }),
    })
    assert.equal(csrfFail.status, 403)
    const patchOk = await fetch(`${bound.baseUrl}/v1/settings`, {
      method: 'PATCH',
      headers: { cookie: ck, 'content-type': 'application/json', 'x-unitflow-ui': '1' },
      body: JSON.stringify({ patch: { maxRequestsPerTask: 64 } }),
    })
    assert.equal(patchOk.status, 200)
    assert.equal(settingsState.maxRequestsPerTask, 64)

    // 4. Non-loopback IP -> viewer-only! Can read workflows (200), blocked on Settings & Actions (403 SETTINGS_LOOPBACK_ONLY)
    simulatedIp = '198.51.100.22'
    const remoteWfs = await fetch(`${bound.baseUrl}/v1/workflows`, { headers: { cookie: ck } })
    assert.equal(remoteWfs.status, 200)
    const remoteSet = await fetch(`${bound.baseUrl}/v1/settings`, { headers: { cookie: ck } })
    assert.equal(remoteSet.status, 403)
    assert.equal((await remoteSet.json()).errorCode, 'SETTINGS_LOOPBACK_ONLY')
    const remoteAct = await fetch(`${bound.baseUrl}/v1/workflows/wf_cli_1/actions`, {
      method: 'POST',
      headers: { cookie: ck, 'content-type': 'application/json', 'x-unitflow-ui': '1' },
      body: JSON.stringify({ action: 'pause' }),
    })
    assert.equal(remoteAct.status, 403)
  } finally {
    await srv.stop()
  }
})

// --- Astra P1 Closure Regressions ---

function parseHexRgb(hex) {
  const clean = hex.replace('#', '').trim()
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ]
}

function extractLightDarkHex(expr, mode) {
  const m = String(expr).match(/light-dark\(\s*(#[0-9a-fA-F]{3,6})\s*,\s*(#[0-9a-fA-F]{3,6})\s*\)/)
  assert.ok(m, `Expected light-dark(#hex, #hex) in "${expr}"`)
  return mode === 'light' ? m[1] : m[2]
}

function mixSrgb(fgHex, fgPct, bgHex) {
  const [r1, g1, b1] = parseHexRgb(fgHex)
  const [r2, g2, b2] = parseHexRgb(bgHex)
  const a = fgPct / 100
  return [
    Math.round(r1 * a + r2 * (1 - a)),
    Math.round(g1 * a + g2 * (1 - a)),
    Math.round(b1 * a + b2 * (1 - a)),
  ]
}

function relLuminance([r, g, b]) {
  const ch = [r, g, b].map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

function contrastRatio(rgbA, rgbB) {
  const l1 = relLuminance(rgbA)
  const l2 = relLuminance(rgbB)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('B-P1-01 & B-P1-02: all 7 host themes x light/dark meet WCAG AA (>= 4.5:1) for text, accent fills, and all 5 status badges', () => {
  const tones = [
    ['complete', 11],
    ['active', 11],
    ['blocked', 12],
    ['failed', 12],
    ['review', 12],
  ]
  const failures = []
  for (const theme of Object.values(HOST_THEMES)) {
    const t = theme.tokens
    for (const mode of ['light', 'dark']) {
      const bg = parseHexRgb(extractLightDarkHex(t['--uf-bg'], mode))
      const surfaceHex = extractLightDarkHex(t['--uf-surface'], mode)
      const surface = parseHexRgb(surfaceHex)
      const text = parseHexRgb(extractLightDarkHex(t['--uf-text'], mode))
      const muted = parseHexRgb(extractLightDarkHex(t['--uf-text-muted'], mode))
      const accent = parseHexRgb(extractLightDarkHex(t['--uf-accent'], mode))
      const onAccent = parseHexRgb(extractLightDarkHex(t['--uf-on-accent'], mode))

      const pairs = [
        [`${theme.id}/${mode} text-on-bg`, text, bg],
        [`${theme.id}/${mode} text-on-surface`, text, surface],
        [`${theme.id}/${mode} muted-on-surface`, muted, surface],
        [`${theme.id}/${mode} on-accent-on-accent`, onAccent, accent],
      ]
      for (const [tone, mixPct] of tones) {
        const toneHex = extractLightDarkHex(t[`--uf-${tone}`], mode)
        const fgHex = extractLightDarkHex(t[`--uf-${tone}-fg`], mode)
        const badgeBg = mixSrgb(toneHex, mixPct, surfaceHex)
        pairs.push([`${theme.id}/${mode} badge-${tone}`, parseHexRgb(fgHex), badgeBg])
      }
      for (const [label, c1, c2] of pairs) {
        const cr = contrastRatio(c1, c2)
        if (cr < 4.5) failures.push(`${label}: ${cr.toFixed(2)}:1 (< 4.5:1)`)
      }
    }
  }
  assert.deepEqual(failures, [], `WCAG AA contrast failures:\n${failures.join('\n')}`)
})

test('A-P1-01/B-P1-08, A-P1-05 & A-P2-02: companion evidence never invents verification, listRecent returns tail, and concurrent start() is serialized', async () => {
  // 1. Evidence fidelity: COMPLETE without rootOutcome=PASS must NOT claim VERIFIED or canDeliver=true
  const snapNoProof = projectUnitFlowCoreSnapshot({
    workflowId: 'wf_no_proof',
    objective: 'Completed without receipts',
    engine: { config: { revision: { policy: { requirements: [{ id: 'req_1', text: 'Must verify' }] } } } },
    orchestrator: { status: () => ({ phase: 'COMPLETE', rootOutcome: null }) },
    sessionId: 'sess_1',
    formatGraphView: () => null,
  })
  assert.equal(snapNoProof.evidenceMatrix.requirements[0].verificationStatus, 'UNAVAILABLE')
  assert.equal(snapNoProof.evidenceMatrix.requirements[0].verificationMethod, 'NONE')
  assert.equal(snapNoProof.evidenceMatrix.terminalGate.canDeliver, false)

  // Even when rootOutcome=PASS, individual requirements remain UNAVAILABLE unless explicit receipts exist
  const snapRootPass = projectUnitFlowCoreSnapshot({
    workflowId: 'wf_root_pass',
    objective: 'Root audited pass',
    engine: { config: { revision: { policy: { requirements: [{ id: 'req_1', text: 'Must verify' }] } } } },
    orchestrator: { status: () => ({ phase: 'COMPLETE', rootOutcome: 'PASS' }) },
    sessionId: 'sess_1',
    formatGraphView: () => null,
  })
  assert.equal(snapRootPass.evidenceMatrix.requirements[0].verificationStatus, 'UNAVAILABLE')
  assert.equal(snapRootPass.evidenceMatrix.terminalGate.canDeliver, true)

  // Direct-engine completion reconciliation: IDLE orchestrator with authoritative graph rootOutcome=PASS resolves to COMPLETE
  const snapDirectDone = projectUnitFlowCoreSnapshot({
    workflowId: 'wf_direct_done',
    objective: 'Direct engine completed',
    engine: {
      config: { revision: { policy: { requirements: [{ id: 'req_1', text: 'Must verify' }] } } },
      graph: {
        read: () => ({ revision: 3, graph: { state: { plan: { id: 'p1', title: 'T', nodes: [{ id: 'n_root', parent: null }] } } } }),
        status: () => ({ rootOutcome: 'PASS', goalReached: true, active: null, legalNext: [], nodes: [] }),
      },
    },
    orchestrator: { status: () => ({ phase: 'NOT_ADOPTED' }) },
    sessionId: 'sess_direct',
    formatGraphView: () => ({ nodes: [], edges: [] }),
  })
  assert.equal(snapDirectDone.header.phase, 'COMPLETE')
  assert.equal(snapDirectDone.evidenceMatrix.terminalGate.canDeliver, true)
  assert.equal(snapDirectDone.evidenceMatrix.requirements[0].verificationStatus, 'UNAVAILABLE')

  // 2. Tail-oriented listRecent returns latest 30 events (16..45), not oldest (1..30)
  const ring = new CompanionEventRing()
  for (let i = 1; i <= 45; i++) ring.emit('tick', { workflowId: 'wf_tail', payload: { i } })
  const tail = ring.listRecent(30, { workflowId: 'wf_tail' })
  assert.equal(tail.events.length, 30)
  assert.equal(tail.events[0].payload.i, 16)
  assert.equal(tail.events[29].payload.i, 45)

  // 3. Concurrent start() serialization: overlapping start() rejects deterministically with zero orphaned listeners
  const srv = new UnitFlowCompanionWebServer({
    hostName: 'test-cli',
    uiSecretKey: 'concurrent-start-secret-2026',
    eventRing: ring,
    provider: {
      listWorkflows: () => [],
      getWorkflowSnapshot: () => null,
      getSettings: () => ({ version: 1, values: {} }),
      patchSettings: () => ({ updated: true, values: {} }),
      runAction: () => ({ ok: true }),
    },
  })
  const [r1, r2] = await Promise.allSettled([srv.start(), srv.start()])
  assert.equal(r1.status, 'fulfilled')
  assert.equal(r2.status, 'rejected')
  assert.equal(r2.reason?.code, 'COMPANION_SERVER_ALREADY_STARTED')
  assert.equal(ring.listeners.size, 1, 'Exactly one eventRing subscription must exist')
  await srv.stop()
  assert.equal(ring.listeners.size, 0, 'Stop must remove the eventRing subscription completely')
})
