# unitflow-ui

Shared cross-frontend UI resource suite, display paradigm, host aesthetic localization tokens, and zero-dependency Web UI console for the UnitFlow plugin ecosystem.

> **Repository Role (`private: true`)**: `unitflow-ui` is a shared **source/resource repository** — it is **not** independently versioned, packed, or published to npm / GitHub Releases. Downstream adapter repositories (`mcp-unitflow`, `opencode-unitflow`, `pi-unitflow`, `antigravity-unitflow`, `codex-unitflow`, `chatgpt-desktop-unitflow`) check out `unitflow-ui` (`main`) during CI testing and automated packaging and embed its assets directly inside their distributed packages.

## Architecture

`unitflow-ui` keeps visual semantics, graph layout, status vocabulary, and guarded settings boundaries consistent across every host tier:

1. **CLI hosts & GUI hosts without custom extension panes** (`opencode-unitflow`, `pi-unitflow`, Codex CLI/App, ChatGPT Desktop, generic MCP clients):
   - Served through the optional HTTP/HTTPS Web UI backend hosted by `mcp-unitflow` or by CLI harnesses via `unitflow-ui/companion-server` (`UnitFlowCompanionWebServer`).
   - Protected by secret-key authentication (`POST /v1/auth/login`) with `HttpOnly; SameSite=Strict` (`+ Secure` on HTTPS) cookie session caching (`uf_ck`).
   - Settings page & configuration mutations are strictly limited to direct loopback (`127.0.0.1` / `::1`) clients; non-loopback connections operate in read-only viewer mode.
2. **Native GUI hosts with rich custom extension surfaces** (`dsh-unitflow`):
   - Reuses the exact same `--uf-*` semantic design tokens (`tokens/theme.mjs`), `UnitFlowCore/engine/view-model-browser.mjs` SVG branch layout, and declarative settings schema (`adapters/dsh-adapter.mjs`).
   - Adapts placement and aesthetics natively (unit graph docked collapsible above the chat composer; settings mapped into the host's native plugin settings card; `--uf-*` bound onto `--dsw-*` tokens).

## Subpath Exports

- `unitflow-ui/themes` — `HOST_THEMES` (`default`, `dsh`, `codex`, `chatgpt`, `antigravity`, `opencode`, `pi`), `HOST_PLACEMENT_PROFILES`, `buildThemeCss`, `buildAllThemesCss`
- `unitflow-ui/paradigm` — `UI_LOCALE`, `mapRawStateToSemanticTone`, `normalizeMProtoSnapshotToGraph`, `buildUnifiedViewModel`
- `unitflow-ui/settings-schema` — `SETTINGS_TIERS`, `SETTINGS_GROUPS`, `CORE_CLI_SETTINGS_GROUPS`, `getSettingsSchema`, `coerceFieldValue`, `validateSettingsDraft`
- `unitflow-ui/companion-server` — `UnitFlowCompanionWebServer`, `CompanionEventRing`, `projectUnitFlowCoreSnapshot` (reusable opt-in HTTP/HTTPS Companion Web UI server)
- `unitflow-ui/adapters/dsh` — `DSH_PLACEMENT_PROFILE`, `DSH_THEME_TOKENS`, `DSH_LOCALIZED_CSS`, `adaptSettingsGroupsForDsh`
- `unitflow-ui/web-assets` — `createWebUiAssetLoader` (allowlisted zero-traversal static asset loader)

## Test

```bash
npm test
```
