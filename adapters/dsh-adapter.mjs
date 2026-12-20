// SPDX-License-Identifier: GPL-3.0-only
// DSH Native GUI Compatibility & Aesthetic Localization Adapter for `unitflow-ui`.
// Maps unified UnitFlow display paradigms onto DSH's native extension surfaces:
//   - Unit Graph -> Collapsible dock above chat composer (`conversation.input.dock`) + fullscreen modal
//   - Settings   -> Native DSH Plugin Settings card (`plugins.item` via `SettingsFormModel`)
//   - Aesthetics -> Binds `--uf-*` semantic tokens onto DSH `--dsw-*` design tokens

import { HOST_THEMES, HOST_PLACEMENT_PROFILES, buildThemeCss } from '../tokens/theme.mjs'
import { SETTINGS_GROUPS } from '../core/settings-schema.mjs'

export const DSH_PLACEMENT_PROFILE = HOST_PLACEMENT_PROFILES['dsh-embedded']

export const DSH_THEME_TOKENS = HOST_THEMES.dsh.tokens

export const DSH_LOCALIZED_CSS = buildThemeCss('dsh', '.tg-dock, .tg-viewer, .uf-dsh-host')

/**
 * Convert shared `unitflow-ui` Settings groups into DSH `settings-form.mjs` compatible
 * group descriptors (`configField` shape) so GUI hosts with native plugin settings slots
 * never fork setting definitions.
 */
export function adaptSettingsGroupsForDsh(groups = SETTINGS_GROUPS, { prefix = '' } = {}) {
  return groups.map(group => ({
    title: group.titleZh,
    fields: group.fields.map(field => {
      const key = prefix ? `${prefix}.${field.key}` : field.key
      const dshType = field.type === 'string-array'
        ? 'json'
        : field.type === 'choice'
          ? 'choice'
          : field.type
      const hint = field.type === 'string-array'
        ? `${field.hintZh}（DSH 原生 JSON 数组格式，例如 ["node_modules", ".venv"]）`
        : field.hintZh
      return {
        key,
        label: field.labelZh,
        type: dshType,
        ...(field.choices ? { choices: [...field.choices] } : {}),
        ...(field.min !== undefined ? { min: field.min } : {}),
        ...(field.max !== undefined ? { max: field.max } : {}),
        hint,
      }
    }),
  }))
}
