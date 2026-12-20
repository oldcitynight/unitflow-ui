// SPDX-License-Identifier: GPL-3.0-only
// Strict Allowlisted Static Asset Resolver for `unitflow-ui` Web Backend.
// Serves zero-dependency browser ESM modules and styles with zero path traversal
// and automatic UnitFlowCore `view-model-browser.mjs` resolution across BOTH:
//   - monorepo checkout (`../UnitFlowCore/engine/view-model-browser.mjs`)
//   - vendored client plugin bundle (`../UnitFlowCore/engine/view-model-browser.mjs` inside `vendor/`)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildAllThemesCss } from '../tokens/theme.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const UI_ROOT = path.resolve(HERE, '..')

function resolveCoreViewModelBrowserPath() {
  // 1. Standard npm / ESM package resolution (`unitflow-core` sibling or hoisted in node_modules)
  try {
    const resolved = import.meta.resolve('unitflow-core/view-model-browser')
    if (resolved && resolved.startsWith('file:')) {
      const p = fileURLToPath(resolved)
      if (fs.existsSync(p)) return p
    }
  } catch {}

  // 2. Monorepo checkout, vendored client bundles, and direct sibling fallbacks
  const candidates = [
    path.resolve(UI_ROOT, '../unitflow-core/engine/view-model-browser.mjs'),
    path.resolve(UI_ROOT, '../UnitFlowCore/engine/view-model-browser.mjs'),
    path.resolve(UI_ROOT, '../../UnitFlowCore/engine/view-model-browser.mjs'),
    path.resolve(UI_ROOT, '../node_modules/unitflow-core/engine/view-model-browser.mjs'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

const MIME_BY_EXT = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
})

export function createWebUiAssetLoader({ coreViewModelPath = null } = {}) {
  const resolvedCoreBrowser = coreViewModelPath || resolveCoreViewModelBrowserPath()
  const routes = new Map([
    ['/', { file: path.join(UI_ROOT, 'web/index.html'), contentType: MIME_BY_EXT['.html'] }],
    ['/index.html', { file: path.join(UI_ROOT, 'web/index.html'), contentType: MIME_BY_EXT['.html'] }],
    ['/ui/logo.svg', { file: path.join(UI_ROOT, 'web/logo.svg'), contentType: MIME_BY_EXT['.svg'] }],
    ['/ui/styles.css', { file: path.join(UI_ROOT, 'web/styles.css'), contentType: MIME_BY_EXT['.css'], prependThemes: true }],
    ['/ui/app.mjs', { file: path.join(UI_ROOT, 'web/app.mjs'), contentType: MIME_BY_EXT['.mjs'] }],
    ['/ui/tokens/theme.mjs', { file: path.join(UI_ROOT, 'tokens/theme.mjs'), contentType: MIME_BY_EXT['.mjs'] }],
    ['/ui/core/paradigm.mjs', { file: path.join(UI_ROOT, 'core/paradigm.mjs'), contentType: MIME_BY_EXT['.mjs'] }],
    ['/ui/core/settings-schema.mjs', { file: path.join(UI_ROOT, 'core/settings-schema.mjs'), contentType: MIME_BY_EXT['.mjs'] }],
  ])

  if (resolvedCoreBrowser && fs.existsSync(resolvedCoreBrowser)) {
    routes.set('/ui/core/view-model-browser.mjs', {
      file: resolvedCoreBrowser,
      contentType: MIME_BY_EXT['.mjs'],
    })
  }

  return {
    routes: [...routes.keys()],
    hasCoreViewModel: Boolean(resolvedCoreBrowser && fs.existsSync(resolvedCoreBrowser)),
    getAsset(pathname) {
      if (typeof pathname !== 'string' || pathname.includes('..') || pathname.includes('\\')) {
        return null
      }
      const entry = routes.get(pathname)
      if (!entry) return null
      if (!fs.existsSync(entry.file)) return null
      let body = fs.readFileSync(entry.file, 'utf8')
      if (entry.prependThemes) {
        body = `${buildAllThemesCss()}\n\n${body}`
      }
      return {
        contentType: entry.contentType,
        body,
      }
    },
  }
}
