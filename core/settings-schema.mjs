// SPDX-License-Identifier: GPL-3.0-only
// Declarative Guarded Settings Schema shared by:
//   1) `unitflow-ui` Web Dashboard Settings Page (strictly loopback 127.0.0.1 only!)
//   2) Native GUI host Settings slots (e.g. DSH `plugins.item` via SettingsFormModel adapter)
// Reflects the exact 3-tier safety boundary enforced by `GuardedServerConfigManager`.

export const SETTINGS_TIERS = Object.freeze({
  MUTABLE_RUNTIME: 'MUTABLE_RUNTIME',
  NEXT_WORKFLOW_ONLY: 'NEXT_WORKFLOW_ONLY',
  IMMUTABLE_SECURITY_INVARIANT: 'IMMUTABLE_SECURITY_INVARIANT',
})

export const SETTINGS_GROUPS = Object.freeze([
  Object.freeze({
    id: 'execution',
    titleZh: '工作流模式与隔离边界',
    titleEn: 'Workflow Mode & Isolation',
    fields: Object.freeze([
      {
        key: 'activationMode',
        type: 'choice',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        choices: ['sparse', 'classic'],
        labelZh: '激活模式',
        labelEn: 'Activation Mode',
        hintZh: 'sparse 为 2 角色直达执行+盲审；classic 为完整规划/评审/路由/执行/审计链路。',
        hintEn: 'sparse: direct execute + blind audit; classic: full plan/review/route/execute/audit chain.',
      },
      {
        key: 'defaultIsolationMode',
        type: 'choice',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        choices: ['auto', 'private-cow', 'private-precopy', 'private-authoritative', 'direct-remote', 'shared-compat'],
        labelZh: '默认沙箱隔离模式',
        labelEn: 'Default Isolation Mode',
        hintZh: 'remoteStrictMode 下禁止 shared-compat。',
        hintEn: 'shared-compat is locked out in remoteStrictMode.',
      },
      {
        key: 'requireOsSandbox',
        type: 'boolean',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '强制 OS 空根沙箱（bwrap）',
        labelEn: 'Require OS Sandbox (bwrap)',
        hintZh: '开启后若主机不具备 bwrap-emptyroot-netns 则 fail-closed 拒绝执行。',
        hintEn: 'Fail closed if empty-root network-isolated bwrap is unavailable.',
      },
      {
        key: 'requireCow',
        type: 'boolean',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '强制写时复制（CoW）',
        labelEn: 'Require Copy-on-Write (CoW)',
        hintZh: '仅在支持 reflink/overlay 的文件系统上启用零拷贝工作区。',
        hintEn: 'Require CoW materialization instead of pre-copy fallback.',
      },
      {
        key: 'remoteHostIsolated',
        type: 'boolean',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '声明远端宿主机已由外部隔离',
        labelEn: 'Declare External Remote Host Isolation',
        hintZh: '供 direct-remote 模式使用，显式声明外部容器/虚拟机隔离边界。',
        hintEn: 'Used by direct-remote mode to attest external VM/container isolation.',
      },
      {
        key: 'requiresIndependentAudit',
        type: 'boolean',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '要求独立实体盲审',
        labelEn: 'Require Independent Auditor',
        hintZh: '要求 result_check 由区别于 executor 的实体认领（新工作流生效）。',
        hintEn: 'Require result_check to be claimed by a distinct entityId from executor (next workflows).',
      },
      {
        key: 'roMountDeps',
        type: 'string-array',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '只读挂载依赖目录',
        labelEn: 'Read-Only Dependency Mounts',
        hintZh: '逗号分隔的相对目录名（如 node_modules, .venv），避免复制大依赖。',
        hintEn: 'Comma-separated relative directory names (e.g. node_modules, .venv).',
      },
      {
        key: 'roToolchainPaths',
        type: 'string-array',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        localOnly: true,
        labelZh: '本机只读工具链路径（非严格远端）',
        labelEn: 'Local Read-Only Toolchain Paths',
        hintZh: '逗号分隔的已展开绝对路径（如 /opt/toolchains/node-22）；remoteStrictMode 下硬锁定为空。',
        hintEn: 'Comma-separated expanded absolute paths; locked empty in remoteStrictMode.',
      },
    ]),
  }),
  Object.freeze({
    id: 'leases_budgets',
    titleZh: '租约、返工与预算治理',
    titleEn: 'Leases, Rework & Budgets',
    fields: Object.freeze([
      {
        key: 'defaultLeaseTtlMs',
        type: 'integer',
        min: 1000,
        max: 3600000,
        tier: SETTINGS_TIERS.MUTABLE_RUNTIME,
        labelZh: '默认租约 TTL（毫秒）',
        labelEn: 'Default Lease TTL (ms)',
        hintZh: '范围 1000 – 3600000 ms（长任务推荐 900000 ms）。',
        hintEn: 'Range 1000–3600000 ms (900000 ms recommended for long tasks).',
      },
      {
        key: 'maxWorkReturns',
        type: 'integer',
        min: 0,
        max: 10,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '单单元最大返工次数',
        labelEn: 'Max Work Returns',
        hintZh: '范围 0 – 10；超限后诚实收敛提交 FAILED。',
        hintEn: 'Range 0–10; commits honestly as FAILED once exhausted.',
      },
      {
        key: 'defaultTaskBudgetUsd',
        type: 'number',
        min: 0.0001,
        max: 1000,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '默认单任务预算（USD）',
        labelEn: 'Default Task Budget (USD)',
        hintZh: '大于 0 且不超过 1000 USD。',
        hintEn: 'Greater than 0 and up to 1000 USD.',
      },
      {
        key: 'defaultFinalRevalidationReserveUsd',
        type: 'number',
        min: 0,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '终验保留预算（USD）',
        labelEn: 'Final Revalidation Reserve (USD)',
        hintZh: '非负数值，为最终验证与审计预留的不可挪用预算。',
        hintEn: 'Non-negative reserved budget protected for final verification.',
      },
      {
        key: 'defaultBillingAttestation',
        type: 'choice',
        choices: ['TRUSTED_PROVIDER_METERING', 'SELF_REPORTED_UNVERIFIED', 'HOST_ESTIMATED'],
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '默认计费证明级别',
        labelEn: 'Default Billing Attestation',
        hintZh: '定义预算账本默认采信的计量证明来源。',
        hintEn: 'Default billing attestation level for workflow budget ledgers.',
      },
      {
        key: 'o7MaxCostMultiplier',
        type: 'number',
        min: 1,
        max: 15,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: 'O7 成本倍率硬上限',
        labelEn: 'O7 Max Cost Multiplier',
        hintZh: '硬边界 1 – 15x（新工作流生效）。',
        hintEn: 'Hard bounded to [1, 15] (next workflows).',
      },
      {
        key: 'uiEventBufferSize',
        type: 'integer',
        min: 50,
        max: 20000,
        tier: SETTINGS_TIERS.MUTABLE_RUNTIME,
        labelZh: 'UI 事件环形缓冲大小',
        labelEn: 'UI Event Ring Buffer Size',
        hintZh: '范围 50 – 20000 条。',
        hintEn: 'Range 50–20000 events.',
      },
    ]),
  }),
  Object.freeze({
    id: 'limits_gc',
    titleZh: '工作区扫描边界与沙箱回收（GC）',
    titleEn: 'Tree Limits & Sandbox GC',
    fields: Object.freeze([
      {
        key: 'maxTreeBytes',
        type: 'integer',
        min: 1048576,
        max: 8589934592,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '最大工作区哈希字节数',
        labelEn: 'Max Tree Hash Bytes',
        hintZh: '范围 1 MiB – 8 GiB。',
        hintEn: 'Range 1 MiB – 8 GiB.',
      },
      {
        key: 'maxTreeFiles',
        type: 'integer',
        min: 100,
        max: 500000,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '最大工作区文件数',
        labelEn: 'Max Tree File Count',
        hintZh: '范围 100 – 500000。',
        hintEn: 'Range 100–500000 files.',
      },
      {
        key: 'maxTreeDepth',
        type: 'integer',
        min: 8,
        max: 128,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '最大目录递归深度',
        labelEn: 'Max Tree Depth',
        hintZh: '范围 8 – 128 层。',
        hintEn: 'Range 8–128 levels.',
      },
      {
        key: 'sandboxRetentionHours',
        type: 'integer',
        min: 1,
        max: 720,
        tier: SETTINGS_TIERS.MUTABLE_RUNTIME,
        labelZh: '终态沙箱保留小时数',
        labelEn: 'Terminal Sandbox Retention (hours)',
        hintZh: '范围 1 – 720 小时；活跃工作流永不被回收。',
        hintEn: 'Range 1–720 hours; active workflows are never pruned.',
      },
      {
        key: 'maxRetainedSandboxes',
        type: 'integer',
        min: 1,
        max: 200,
        tier: SETTINGS_TIERS.MUTABLE_RUNTIME,
        labelZh: '最多保留终态沙箱数',
        labelEn: 'Max Retained Sandboxes',
        hintZh: '范围 1 – 200 个。',
        hintEn: 'Range 1–200 sandboxes.',
      },
      {
        key: 'autoPruneTerminalSandboxes',
        type: 'boolean',
        tier: SETTINGS_TIERS.MUTABLE_RUNTIME,
        labelZh: '导出后自动清理过期终态沙箱',
        labelEn: 'Auto-Prune Expired Terminal Sandboxes',
        hintZh: '默认保留 control/ 审计轨迹，仅清理重目录。',
        hintEn: 'Retains control/ audit trails while pruning heavy scratch directories.',
      },
    ]),
  }),
])

export const CORE_CLI_SETTINGS_GROUPS = Object.freeze([
  Object.freeze({
    id: 'core_execution',
    titleZh: '核心执行与监督参数',
    titleEn: 'Core Execution & Supervision',
    fields: Object.freeze([
      {
        key: 'supervision',
        type: 'boolean',
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '启用层次化监督（Unit Workflow v2）',
        labelEn: 'Enable Hierarchical Supervision (v2)',
        hintZh: '开启后支持递归单元拆解与组级终审（新工作流生效）。',
        hintEn: 'Enables recursive unit planning and group-level audit for new workflows.',
      },
      {
        key: 'maxRequestsPerTask',
        type: 'integer',
        min: 1,
        max: 500,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '单单元最大模型请求数',
        labelEn: 'Max Model Requests per Unit',
        hintZh: '范围 1 – 500 次请求。',
        hintEn: 'Range 1–500 model requests.',
      },
      {
        key: 'timeoutMs',
        type: 'integer',
        min: 5000,
        max: 3600000,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '单请求超时（毫秒）',
        labelEn: 'Request Timeout (ms)',
        hintZh: '范围 5000 – 3600000 ms。',
        hintEn: 'Range 5000–3600000 ms.',
      },
      {
        key: 'maxOutputTokens',
        type: 'integer',
        min: 512,
        max: 131072,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '单次最大输出 Token 数',
        labelEn: 'Max Output Tokens',
        hintZh: '范围 512 – 131072 tokens。',
        hintEn: 'Range 512–131072 tokens.',
      },
    ]),
  }),
  Object.freeze({
    id: 'core_limits',
    titleZh: '单元图规模与上下文边界',
    titleEn: 'Unit Graph & Context Limits',
    fields: Object.freeze([
      {
        key: 'workflowLimits.maxUnits',
        type: 'integer',
        min: 1,
        max: 512,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '全图单元总数上限（含根）',
        labelEn: 'Max Total Units (incl. root)',
        hintZh: '范围 1 – 512 个单元。',
        hintEn: 'Range 1–512 units.',
      },
      {
        key: 'workflowLimits.maxDepth',
        type: 'integer',
        min: 0,
        max: 8,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '最大递归拆解深度',
        labelEn: 'Max Recursive Depth',
        hintZh: '范围 0 – 8 层。',
        hintEn: 'Range 0–8 levels.',
      },
      {
        key: 'workflowLimits.preloadBytes',
        type: 'integer',
        min: 0,
        max: 10485760,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '预装上下文合计字节数',
        labelEn: 'Preload Context Bytes',
        hintZh: '范围 0 – 10 MiB。',
        hintEn: 'Range 0–10 MiB.',
      },
      {
        key: 'workflowLimits.dynamicMaterialBytes',
        type: 'integer',
        min: 0,
        max: 10485760,
        tier: SETTINGS_TIERS.NEXT_WORKFLOW_ONLY,
        labelZh: '动态材料转摘要阈值（字节）',
        labelEn: 'Dynamic Material Summary Threshold (bytes)',
        hintZh: '范围 0 – 10 MiB。',
        hintEn: 'Range 0–10 MiB.',
      },
    ]),
  }),
])

export function getSettingsSchema(locale = 'zh', groups = SETTINGS_GROUPS) {
  const isEn = locale === 'en'
  return groups.map(group => ({
    id: group.id,
    title: group.title ?? (isEn ? group.titleEn : group.titleZh),
    fields: group.fields.map(f => ({
      ...f,
      label: f.label ?? (isEn ? f.labelEn : f.labelZh),
      hint: f.hint ?? (isEn ? f.hintEn : f.hintZh),
    })),
  }))
}

export function coerceFieldValue(field, rawInput) {
  if (field.type === 'boolean') {
    if (typeof rawInput === 'boolean') return rawInput
    if (rawInput === 'true') return true
    if (rawInput === 'false') return false
    return undefined
  }
  if (field.type === 'integer') {
    if (rawInput === null || rawInput === undefined) return undefined
    if (typeof rawInput === 'string' && rawInput.trim() === '') return undefined
    const n = Number(rawInput)
    if (!Number.isSafeInteger(n)) return undefined
    if (field.min !== undefined && n < field.min) return undefined
    if (field.max !== undefined && n > field.max) return undefined
    return n
  }
  if (field.type === 'number') {
    if (rawInput === null || rawInput === undefined) return undefined
    if (typeof rawInput === 'string' && rawInput.trim() === '') return undefined
    const n = Number(rawInput)
    if (!Number.isFinite(n)) return undefined
    if (field.min !== undefined && n < field.min) return undefined
    if (field.max !== undefined && n > field.max) return undefined
    return n
  }
  if (field.type === 'choice') {
    const s = String(rawInput ?? '').trim()
    return field.choices?.includes(s) ? s : undefined
  }
  if (field.type === 'string-array') {
    if (Array.isArray(rawInput)) {
      return rawInput.map(x => String(x).trim()).filter(Boolean)
    }
    return String(rawInput ?? '').split(',').map(x => x.trim()).filter(Boolean)
  }
  return String(rawInput ?? '')
}

export function validateSettingsDraft(draft = {}, base = {}, locale = 'zh', { remoteStrictMode = false, groups = SETTINGS_GROUPS } = {}) {
  const schema = getSettingsSchema(locale, groups)
  const patch = {}
  const errors = {}
  for (const group of schema) {
    for (const field of group.fields) {
      if (field.localOnly && remoteStrictMode) continue
      if (!Object.hasOwn(draft, field.key)) continue
      const raw = draft[field.key]
      const coerced = coerceFieldValue(field, raw)
      if (coerced === undefined) {
        const range = [
          field.min !== undefined ? `>= ${field.min}` : null,
          field.max !== undefined ? `<= ${field.max}` : null,
        ].filter(Boolean).join(', ')
        errors[field.key] = locale === 'en'
          ? `Invalid value for ${field.label}${range ? ` (${range})` : ''}`
          : `${field.label} 数值或格式无效${range ? `（需满足 ${range}）` : ''}`
        continue
      }
      if (JSON.stringify(coerced) !== JSON.stringify(base[field.key])) {
        patch[field.key] = coerced
      }
    }
  }
  return { patch, errors, valid: Object.keys(errors).length === 0 }
}
