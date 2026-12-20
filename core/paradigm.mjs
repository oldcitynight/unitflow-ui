// SPDX-License-Identifier: GPL-3.0-only
// Shared UnitFlow Display Paradigm & Cross-Host View-Model Normalizer.
// Guarantees consistent status semantics, stage labels, graph projections, and
// role/evidence presentation across DSH native GUI and Web UI frontends.

export const UI_LOCALE = Object.freeze({
  zh: Object.freeze({
    brand: 'UnitFlow 控制台',
    workflows: '工作流',
    unitGraph: '单元图',
    rolesLeases: '角色与租约',
    evidence: '契约与证据',
    timeline: '实时事件流',
    settings: '设置',
    loginTitle: '密钥验证登录',
    loginHint: '请输入服务器密钥或能力令牌（验证通过后写入 HttpOnly 会话 Cookie 缓存）',
    secretKeyPlaceholder: '输入访问密钥 / Capability Token',
    signIn: '验证并进入',
    signOut: '退出登录',
    signingIn: '正在验证…',
    loopbackAdminBadge: '本机回环 (127.0.0.1 / ::1) · 设置页已开放',
    loopbackReadOnlyBadge: '本机回环 · 只读凭证（无修改权限）',
    remoteViewerBadge: '只读观看模式 · 设置仅对 127.0.0.1 / ::1 开放',
    viewerOnlyNotice: '当前会话非本机回环（127.0.0.1 / ::1）访问，仅提供只读观看功能，设置与变更操作已由服务端拦截关闭。',
    loopbackReadOnlyNotice: '当前虽为本机回环访问，但凭证仅包含只读范围（无 admin 权限），设置与变更操作已关闭。',
    settingsLoopbackHint: '仅限来自 127.0.0.1 / ::1 的直连本机回环请求访问与保存设置；非本机地址仅允许观看。',
    dockExpand: '展开单元图',
    dockCollapse: '折叠单元图',
    fullscreen: '全屏画布',
    exitFullscreen: '退出全屏',
    fitGraph: '适配全图',
    actualSize: '100%',
    zoomIn: '放大',
    zoomOut: '缩小',
    refresh: '刷新',
    noWorkflows: '当前尚无已启动的工作流。通过 MCP（unitflow_start）或宿主命令启动后将实时显示。',
    selectWorkflow: '选择工作流',
    isolation: '隔离边界',
    budget: '预算与成本',
    requirements: '不可变 Layer-1 契约要求',
    terminalGate: '终态交付门禁',
    saveSettings: '保存设置',
    resetDraft: '还原未保存修改',
    settingsSaved: '设置已保存（新工作流生效）',
    settingsUnchanged: '没有需要保存的修改',
    invariantsTitle: '不可削弱安全不变量（只读）',
    liveConnected: 'SSE 实时连接正常',
    liveDisconnected: 'SSE 重连中…',
    theme: '主题美学',
    language: '语言',
    progress: '单元通过 {done}/{total}',
    activeNode: '当前单元',
    details: '节点详情',
    incoming: '前置进入条件',
    noEdges: '无前置进入条件',
    actions: '控制器动作',
    exportDeliverable: '导出认证成果',
    revokeActive: '撤销待处理租约/交接',
    pauseWorkflow: '暂停工作流',
    resumeWorkflow: '继续工作流',
    applyGuidance: '注入用户指导（重基线）',
    targetWorkflow: '目标工作流',
    guidancePlaceholder: '输入追加指导或约束说明…',
    legendComplete: '已完成 / 前置满足',
    legendActive: '执行中 / 选中路径',
    legendReview: '待评审 / 门禁',
    legendBlocked: '受阻 / 退回',
    legendFailed: '失败',
    legendExcluded: '未选分支',
    graphSourceCore: 'UnitFlowCore 分层单元图',
    graphSourceHandoff: '角色交接时间线',
    groupUnits: '{count} 个单元',
    status: Object.freeze({
      COMPLETE: '完成',
      COMMITTED: '已提交',
      PASS: '通过',
      ACTIVE: '执行中',
      READY: '可开始',
      WAITING: '等待前置',
      CLAIMED: '已认领',
      OFFERED: '待认领',
      PENDING: '待执行',
      BLOCKED: '受阻',
      BLOCK: '受阻',
      FAILED: '失败',
      RETURNED: '退回返工',
      INCOMPLETE: '未完成',
      SKIPPED: '已跳过',
      INACTIVE: '未激活',
      NOT_ADOPTED: '待启动',
      PAUSED: '已暂停',
      PAUSING: '暂停中',
      IDLE: '待继续',
      TERMINATED_NO_DELIVERY: '未交付结束',
      SUBMITTED: '已提交',
      REVOKED: '已吊销',
      STALE: '已过期',
      CANCELLED: '已取消',
      EXPIRED: '已超时',
      RECONCILE_REQUIRED: '待对账',
      VERIFIED: '已验证',
      NOT_VERIFIED: '未验证',
      UNAVAILABLE: '暂无逐项记录',
      LIMITED: '受限验证',
    }),
    stages: Object.freeze({
      ACTIVE: '进行中',
      PAUSED: '已暂停',
      NOT_ADOPTED: '待启动',
      IDLE: '待继续',
      TERMINATED_NO_DELIVERY: '未交付结束',
      PREPLANNING: '预规划',
      EXECUTING: '单元执行',
      COMPLETE: '已完成',
      NEEDS_ATTENTION: '待关注',
      PLANNING_INCOMPLETE: '规划未完成',
      preplanning: '预规划',
      reviewer: '计划审计',
      unit_router: '单元路由',
      unit_planner: '单元规划',
      unit_plan_audit: '规划审计',
      unit_rebaseline: '重基线',
      executor: '单元执行',
      result_check: '独立盲审',
      result_work: '成果返工',
      result_repair: '报告补正',
      plan_check: '计划复查',
      group_audit: '组级终审',
      unit_audit: '单元终审',
      task_reporter: '任务报告',
    }),
  }),
  en: Object.freeze({
    brand: 'UnitFlow Console',
    workflows: 'Workflows',
    unitGraph: 'Unit Graph',
    rolesLeases: 'Roles & Leases',
    evidence: 'Contract & Evidence',
    timeline: 'Live Timeline',
    settings: 'Settings',
    loginTitle: 'Secret-Key Sign In',
    loginHint: 'Enter your server secret key or capability token (cached via HttpOnly session cookie after verification).',
    secretKeyPlaceholder: 'Enter Secret Key / Capability Token',
    signIn: 'Verify & Sign In',
    signOut: 'Sign Out',
    signingIn: 'Verifying…',
    loopbackAdminBadge: 'Loopback (127.0.0.1 / ::1) · Settings Enabled',
    loopbackReadOnlyBadge: 'Loopback · Read-Only Credential',
    remoteViewerBadge: 'Read-Only Viewer · Settings Restricted to 127.0.0.1 / ::1',
    viewerOnlyNotice: 'Non-loopback session: read-only viewing only. Settings and mutation endpoints are enforced as 127.0.0.1 / ::1 loopback-only by the server.',
    loopbackReadOnlyNotice: 'Loopback session using a read-only credential (no admin scope): viewing is enabled while settings and mutations are disabled.',
    settingsLoopbackHint: 'Settings page & mutations are exclusively open to direct loopback (127.0.0.1 / ::1) connections; remote addresses are read-only viewers.',
    dockExpand: 'Expand Unit Graph',
    dockCollapse: 'Collapse Unit Graph',
    fullscreen: 'Full Canvas',
    exitFullscreen: 'Exit Fullscreen',
    fitGraph: 'Fit',
    actualSize: '100%',
    zoomIn: 'Zoom In',
    zoomOut: 'Zoom Out',
    refresh: 'Refresh',
    noWorkflows: 'No active workflows yet. Start a workflow via MCP (unitflow_start) or a host command to stream live progress.',
    selectWorkflow: 'Select workflow',
    isolation: 'Isolation Boundary',
    budget: 'Budget & Metering',
    requirements: 'Immutable Layer-1 Requirements',
    terminalGate: 'Terminal Delivery Gate',
    saveSettings: 'Save Settings',
    resetDraft: 'Discard Unsaved',
    settingsSaved: 'Settings saved (applied to next workflows)',
    settingsUnchanged: 'No unsaved changes',
    invariantsTitle: 'Immutable Security Invariants (Read-Only)',
    liveConnected: 'SSE Live Connected',
    liveDisconnected: 'SSE Reconnecting…',
    theme: 'Theme',
    language: 'Language',
    progress: '{done}/{total} units complete',
    activeNode: 'Active Unit',
    details: 'Node Details',
    incoming: 'Entry Prerequisites',
    noEdges: 'No entry prerequisites',
    actions: 'Controller Actions',
    exportDeliverable: 'Export Certified Deliverable',
    revokeActive: 'Revoke Pending Leases/Offers',
    pauseWorkflow: 'Pause Workflow',
    resumeWorkflow: 'Resume Workflow',
    applyGuidance: 'Inject Guidance (Rebaseline)',
    targetWorkflow: 'Target workflow',
    guidancePlaceholder: 'Enter guidance or constraint note…',
    legendComplete: 'Complete / Met',
    legendActive: 'Active / Chosen',
    legendReview: 'Review / Gate',
    legendBlocked: 'Blocked / Returned',
    legendFailed: 'Failed',
    legendExcluded: 'Unselected Branch',
    graphSourceCore: 'UnitFlowCore Hierarchy Graph',
    graphSourceHandoff: 'Role Handoff Timeline',
    groupUnits: '{count} units',
    status: Object.freeze({
      COMPLETE: 'Complete',
      COMMITTED: 'Committed',
      PASS: 'Passed',
      ACTIVE: 'Active',
      READY: 'Ready',
      WAITING: 'Waiting',
      CLAIMED: 'Claimed',
      OFFERED: 'Offered',
      PENDING: 'Pending',
      BLOCKED: 'Blocked',
      BLOCK: 'Blocked',
      FAILED: 'Failed',
      RETURNED: 'Returned',
      INCOMPLETE: 'Incomplete',
      SKIPPED: 'Skipped',
      INACTIVE: 'Inactive',
      NOT_ADOPTED: 'Ready',
      PAUSED: 'Paused',
      PAUSING: 'Pausing',
      IDLE: 'Idle',
      TERMINATED_NO_DELIVERY: 'Ended (No Delivery)',
      SUBMITTED: 'Submitted',
      REVOKED: 'Revoked',
      STALE: 'Stale',
      CANCELLED: 'Cancelled',
      EXPIRED: 'Expired',
      RECONCILE_REQUIRED: 'Reconcile Required',
      VERIFIED: 'Verified',
      NOT_VERIFIED: 'Not Verified',
      UNAVAILABLE: 'Unavailable',
      LIMITED: 'Limited',
    }),
    stages: Object.freeze({
      ACTIVE: 'Active',
      PAUSED: 'Paused',
      NOT_ADOPTED: 'Ready',
      IDLE: 'Idle',
      TERMINATED_NO_DELIVERY: 'Ended',
      PREPLANNING: 'Preplanning',
      EXECUTING: 'Executing',
      COMPLETE: 'Complete',
      NEEDS_ATTENTION: 'Needs Attention',
      PLANNING_INCOMPLETE: 'Planning Incomplete',
      preplanning: 'Preplanning',
      reviewer: 'Plan Review',
      unit_router: 'Unit Router',
      unit_planner: 'Unit Planner',
      unit_plan_audit: 'Plan Audit',
      unit_rebaseline: 'Rebaseline',
      executor: 'Executor',
      result_check: 'Independent Audit',
      result_work: 'Rework',
      result_repair: 'Report Repair',
      plan_check: 'Plan Check',
      group_audit: 'Group Audit',
      unit_audit: 'Unit Audit',
      task_reporter: 'Task Reporter',
    }),
  }),
})

export function mapRawStateToSemanticTone(rawState) {
  const s = String(rawState ?? '').toUpperCase()
  if (['COMPLETE', 'COMMITTED', 'SUBMITTED', 'VERIFIED', 'PASS', 'ACCEPT', 'APPROVE'].includes(s)) return 'complete'
  if (['ACTIVE', 'CLAIMED', 'IN_PROGRESS', 'RUNNING', 'EXECUTING'].includes(s)) return 'inProgress'
  if (['FAILED', 'FAIL', 'REJECT', 'REVOKED', 'CANCELLED', 'ERROR'].includes(s)) return 'failed'
  if (['BLOCKED', 'RETURNED', 'RETURN', 'INCOMPLETE', 'LIMITED', 'NEEDS_ATTENTION', 'STALE', 'EXPIRED', 'RECONCILE_REQUIRED'].includes(s)) return 'blocked'
  if (['GROUP_REVIEW', 'PLAN_REVIEW', 'REVIEW', 'OFFERED'].includes(s)) return 'review'
  return 'pendingNode'
}

function mapHandoffStateToNodeStatus(state) {
  switch (String(state ?? '').toUpperCase()) {
    case 'COMMITTED':
    case 'SUBMITTED':
    case 'COMPLETE':
      return 'COMPLETE'
    case 'CLAIMED':
    case 'ACTIVE':
      return 'ACTIVE'
    case 'REVOKED':
    case 'FAILED':
    case 'STALE':
    case 'CANCELLED':
    case 'EXPIRED':
    case 'RECONCILE_REQUIRED':
      return 'INCOMPLETE'
    case 'OFFERED':
    default:
      return 'PENDING'
  }
}

/**
 * Normalize an `mcp-unitflow` UI snapshot (`unitflow.mproto.ui-snapshot.v1`) into the
 * canonical UnitFlowCore browser graph shape (`{ title, nodes, edges, legalNext, active, hierarchy }`)
 * so BOTH `dsh-unitflow` and `unitflow-ui` Web Dashboard share the EXACT same graph renderer & layout!
 */
export function normalizeMProtoSnapshotToGraph(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null

  // If the workflow has an attached UnitFlowCore graph projection, use it directly!
  if (snapshot.coreGraph && Array.isArray(snapshot.coreGraph.nodes) && snapshot.coreGraph.nodes.length > 0) {
    return snapshot.coreGraph
  }

  const cards = Array.isArray(snapshot.rolesGraph?.cards) ? snapshot.rolesGraph.cards : []
  const subgraphs = Array.isArray(snapshot.rolesGraph?.fissionSubgraphs) ? snapshot.rolesGraph.fissionSubgraphs : []

  const rootId = `wf:${snapshot.workflowId}`
  const nodes = [
    {
      id: rootId,
      parent: null,
      kind: 'container',
      label: snapshot.objective || snapshot.workflowId,
      status: snapshot.header?.phase === 'COMPLETE' ? 'COMPLETE' : 'ACTIVE',
      branchState: 'SELECTED',
      isTerminal: false,
    },
  ]
  const edges = []
  const legalNext = []
  let active = null

  let prevId = null
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i]
    const id = c.handoffId || `step_${i}`
    const status = mapHandoffStateToNodeStatus(c.state)
    const isActive = status === 'ACTIVE' || c.state === 'OFFERED'
    if (!active && status === 'ACTIVE') {
      active = { nodeId: id, role: c.role }
    }
    if (c.state === 'OFFERED') {
      legalNext.push({ id, role: c.role })
    }
    nodes.push({
      id,
      parent: rootId,
      kind: 'leaf',
      label: `${c.role} · #${c.generation ?? 1}`,
      role: c.role,
      stepId: c.stepId,
      status,
      rawState: c.state,
      disposition: c.state === 'REVOKED' ? 'FAILED' : null,
      blocked: c.state === 'REVOKED',
      branchState: 'SELECTED',
      isTerminal: i === cards.length - 1 && snapshot.header?.phase === 'COMPLETE',
      meta: {
        handoffId: c.handoffId,
        runId: c.runId,
        generation: c.generation ?? 1,
        authority: c.authority,
        toolEventCount: c.toolEventCount ?? 0,
        activeLease: c.activeLease ?? null,
        sealed: c.sealed ?? null,
        contractRev: c.contractRev,
      },
    })
    if (prevId) {
      edges.push({ from: prevId, to: id, kind: 'prerequisite' })
    }
    prevId = id
  }

  // Append any adaptive fission subgraphs cleanly as child branch units
  for (let sIdx = 0; sIdx < subgraphs.length; sIdx++) {
    const sg = subgraphs[sIdx]
    const sgId = sg.subgraphId || `fission_${sIdx}`
    nodes.push({
      id: sgId,
      parent: rootId,
      kind: 'leaf',
      label: `Subgraph · ${sg.title || sgId}`,
      status: sg.status === 'COMPLETE' ? 'COMPLETE' : sg.status === 'FAILED' ? 'INCOMPLETE' : 'ACTIVE',
      branchState: 'SELECTED',
      isTerminal: false,
    })
    if (prevId) {
      edges.push({ from: prevId, to: sgId, kind: 'route', outcome: 'complete' })
    }
  }

  return {
    title: snapshot.objective || snapshot.workflowId,
    revision: snapshot.header?.contractRev ?? 1,
    nodes,
    edges,
    legalNext,
    active: active ?? (legalNext[0] ? { nodeId: legalNext[0].id } : null),
    hierarchy: { version: 1, focusScopeId: rootId },
  }
}

/**
 * Unified View-Model Entrypoint shared across Web UI and GUI hosts.
 */
export function buildUnifiedViewModel({
  snapshot = null,
  overview = null,
  capabilities = null,
  session = null,
  locale = 'zh',
} = {}) {
  const dict = UI_LOCALE[locale] ?? UI_LOCALE.zh
  const graph = normalizeMProtoSnapshotToGraph(snapshot)
  const unitsV2 = graph?.hierarchy?.version === 2
  const participants = (graph?.nodes ?? []).filter(n => unitsV2 || n.kind === 'leaf' || (n.kind === 'unit' && n.mode === 'direct'))
  const included = participants.filter(n => n.branchState !== 'NOT_SELECTED')
  const doneCount = unitsV2
    ? included.filter(n => n.ruleState === 'PASS').length
    : included.filter(n => n.status === 'COMPLETE').length
  const totalCount = included.length
  const excludedCount = participants.length - included.length

  const isLoopback = Boolean(session?.isLoopback ?? capabilities?.clientAccess?.isLoopback)
  const canAccessSettings = Boolean(session?.canAccessSettings ?? capabilities?.clientAccess?.canAccessSettings)
  const canEditSettings = Boolean(session?.canEditSettings ?? capabilities?.clientAccess?.canEditSettings)
  const canRunAdminActions = Boolean(session?.canRunAdminActions ?? capabilities?.clientAccess?.canRunAdminActions)

  return {
    locale: locale in UI_LOCALE ? locale : 'zh',
    dict,
    access: {
      authenticated: Boolean(session?.authenticated),
      role: session?.role ?? 'viewer',
      scope: session?.scope ?? null,
      isLoopback,
      canAccessSettings,
      canEditSettings,
      canRunAdminActions,
      viewerMode: canEditSettings ? 'loopback-admin' : 'read-only-viewer',
    },
    overview: overview ?? { workflowCount: 0, workflows: [] },
    workflow: snapshot ? {
      workflowId: snapshot.workflowId,
      objective: snapshot.objective,
      header: snapshot.header,
      isolationBadge: snapshot.isolationBadge,
      roles: snapshot.rolesGraph?.cards ?? [],
      evidenceMatrix: snapshot.evidenceMatrix,
      budgetPanel: snapshot.budgetPanel,
      recentEvents: snapshot.recentEvents ?? [],
      availableActions: canRunAdminActions ? (snapshot.availableActions ?? []) : [],
    } : null,
    unitGraph: graph ? {
      graph,
      source: snapshot?.coreGraph ? 'core' : 'handoff-timeline',
      progress: { done: doneCount, total: totalCount, excluded: excludedCount },
      activeNodeId: graph.active?.nodeId ?? null,
    } : null,
  }
}
