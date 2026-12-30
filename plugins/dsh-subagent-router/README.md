# dsh-subagent-router (Subagent delegation)

> **0.4.0 — V1.0 generic subagent onboarding**: manually bind any registered DSH Provider, dynamic routing, truthful registration/compatibility/observation states, profile-scoped State v3, and an owner-only Agents settings page.

English | [中文](README.zh.md)

## What this release does

- **接入 Agent (Onboard Agent)**: the first settings tab (`#agents`). Enter an exact `providerName`; DSH `getProvider()` validates registration and compatibility before binding. Rename, enable/disable, recheck, and remove unreferenced instances.
- **Dynamic routing**: route targets are stable Router `agentId`s, and dropdown options come from current instances. `primary: null` is valid for unconfigured routes. Adding a registered Provider plugin enables routing without changing Router source.
- **Truthful states**: disabled, unregistered, unknown, incompatible, not ready, ready, and registered/unverified are distinct. Model, auth, usage, and quota independently show unreported / unsupported / unavailable / stale. Missing usage or quota does not mean an Agent is unavailable.
- **Start boundary**: Router may fall back only for deterministic pre-flight failures before calling `startActivation()` (missing, disabled, unregistered, incompatible). Any failure after start was invoked is **never retried automatically**, and prompts no longer encourage same-turn retry.
- **Stable task/usage attribution**: task and attempt are persisted before start; late/out-of-order events are joined by `childId`, `runId`, and `senderSessionId`. Lifecycle events provide identity only; token usage comes only from Provider reports. Missing usage shows unreported; Provider identity is never guessed from child-name prefixes.
- **Profile isolation**: state and usage ledger (and future onboarding data) are scoped to the current DSH profile; writes use a cross-process lock and re-read/merge inside it. Legacy shared state is never treated as profile authority; import requires explicit Owner confirmation.
- **Permissions**: settings APIs require Owner, same-origin, and CSRF. `allowMainAgentRouting` defaults off; the ordinary main Agent can only assign authorized targets through `delegation_router_update` and cannot manage instances, CLI, environment, or Provider configuration.
- **Migration**: v1/v2 migrate to State v3 with old default semantics and preserved explicit unknown route refs; `.v1.bak`/`.v2.bak` backups never overwrite differing older backups; legacy Provider config fields are one-time migration inputs only.
- **Legacy shortcuts**: `/codex`, `/antigravity`, `/zcode`, `/pi` remain, but work only for existing, enabled, compatible legacy instances. A fresh manual binding does not restore an old alias.
- **Settings tabs**: fixed four tabs **接入 Agent / Routing / Tasks / Usage** with `#agents`, `#routing`, `#tasks`, `#usage`; old `#models` maps to `#agents`. Default is Agents when no routable instance exists, otherwise Routing; refresh/enable/disable does not force a tab change.
- **Session-page progress**: running external subagent runs appear in a compact dock above the composer and in the Session panel's **Delegated runs** activity (with the header island count). Each entry shows provider, task title, status, and real elapsed time from the Host lifecycle events; no percentage progress is fabricated. The client polls one owner-only `GET /api/delegation-router/runs?sessionId=` snapshot per observed session, with lazy start, page-hidden pause, backoff, and cleanup on unsubscribe.

### Not in V1.0

- Automatic Provider enumeration (`listProviders()` does not exist), auto-scanning or probing unknown CLIs.
- Automatic plugin install/enable, controlled install, automatic login, or configuration editing.
- AI-assisted onboarding jobs (V2.0, gated by an independent security PoC; this release exposes `capabilities.aiOnboarding=false`).
- Linked route cleanup on instance removal and first-agent one-click default setup (V1.1).
- Generic CLI adapter, shared Agent SDK, dynamic slash commands.

## Onboarding flow

1. Install and enable a DSH Provider plugin (Codex, Antigravity, pi, ZCode, or a third party) manually in DSH plugin management.
2. Open **Plugin details → Subagent delegation → 接入 Agent** and click the onboard button.
3. Enter a display name and exact, case-sensitive `Provider identifier`. Saving calls `getProvider()` and requires a registered one-shot Provider (`continuable !== true`, callable `start`).
4. On the **Routing** tab, configure primary/backup and enable the route.
5. Use `delegate(task_type, task)` or legacy shortcuts; Router still calls only DSH `startActivation()`.

A CLI with no DSH Provider adapter cannot be onboarded this way. Router never builds shell commands or scans unknown binaries.

## Settings and states

| Tab | Content |
|---|---|
| 接入 Agent | Instance cards, summary, manual bind, details, rename, enable/disable, recheck, remove; status and model/quota/usage summary |
| Routing | Dynamic primary/backup, task types and triggers, system prompt/reminder switches, draft save and preview |
| Tasks | Task, executing agent, attempts, usage, status; safe failure diagnostics in details |
| Usage | Filter by current instance, historical deleted instance, or source (router/native/unassigned); CSV export; historical snapshots in details |

- States: `disabled`, `unregistered`, `unknown`, `incompatible`, `action required`, `not ready`, `ready`, `registered/unverified`. `routable = enabled && registered && compatible`; default tab and route eligibility rely on it, not on historical success.
- Observations: model/auth/usage/quota independently use `reported`, `unreported`, `unsupported`, `unavailable`, `stale`. Quota older than its window or snapshots older than 24h are marked stale; the four legacy providers retain read-only local hints as `builtin_hint` only, never scanning third-party files.
- Recheck queries Provider registration/compatibility and existing records only. It runs no CLI, no real task, and no login/quota probe. Missing usage/model does not block routing and never renders a fake zero.
- Disabling or removing affects Router routing/shortcuts only: **in-flight tasks keep running, Provider plugins stay installed, and independent native `subagent_*` tools remain available**. Confirmations state this boundary.
- If route drafts are dirty, onboarding-tab bind/enable/disable/remove actions first ask to save, discard, or cancel the draft to avoid revision conflicts or overwriting unsaved edits.
- A read-only state file shows a global banner and disables every persistent edit; history view and read-only recheck remain available.

## Data and migration

Router uses the current DSH profile as its data isolation unit, resolving the directory from host `profileContext.dir`:

- State: `<profileDir>/delegation-router-state.json` (State v3; optional `stateFile` override).
- Usage ledger: `<profileDir>/subagent-usage.json` (optional `usageLedgerFile` override).
- Both use a cross-process lock around re-read / revision check / merge / atomic write / permission check; files are owner-only `0600`.
- Legacy shared `$DSH_HOME/delegation-router-state.json` is only offered as an unscoped migration source when the profile has no new state file; the Owner must explicitly import it (this also imports legacy shared usage); source files remain.
- v1/v2 migrate automatically to v3; the first write creates `.v1.bak`/`.v2.bak`. Differing existing backups get a unique suffix; backup/permission failures block the first write.
- Two legacy Provider fields resolving to one real Provider produce a migration conflict that the Owner must resolve; no silent merge.
- Explicit unknown route refs are preserved; `primary: null, enabled: false` is valid and `primary: null, enabled: true` is invalid. Targets are checked only when changed; existing dangling refs never block unrelated saves.
- Removed instance IDs are retired and never reused; rebinding the same Provider creates a new ID; historical tasks/usage keep old IDs and display snapshots.

`revision` means `settingsRevision`: only instance/route/task-type/trigger changes increment it; task creation/settlement and usage writes do not increment it. Config writes require `expectedRevision`; a stale value returns 409.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `codexProvider` / `antigravityProvider` / `zcodeProvider` / `piProvider` | same-name value | **v1/v2 migration inputs only**; after migration State v3 `providerName` is authoritative and these fields no longer override live bindings |
| `stateFile` | empty | Empty uses `<profileDir>/delegation-router-state.json`; an explicit path is deployment-owned |
| `usageLedgerFile` | empty | Empty uses `<profileDir>/subagent-usage.json` |
| `agentRouterManagement` | `manage` | Ordinary main Agent route-management permission: `off` / `read` / `routes` / `manage` |
| `agentRouterAllowDelete` | `false` | Whether the main Agent may delete custom task types in `manage` mode |

Install from repository root:

```bash
npm pack --workspace dsh-subagent-router   # rebuilds lib/client.js and emits dsh-subagent-router-0.4.0.tgz
dsh plugin --profile desktop add ./dsh-subagent-router-0.4.0.tgz
```

## Permissions and APIs

Settings HTTP APIs (Owner only, `auth: required`):

- `GET /api/delegation-router/state` — state, instances, routes, tasks, records, capabilities, `csrfToken`.
- `POST /api/delegation-router/settings` — routes/task types/triggers; requires `expectedRevision` and `x-dsh-router-csrf`.
- `POST /api/delegation-router/agents/check` — registration/compatibility check; no writes, no CLI.
- `POST /api/delegation-router/agents/update` — `bind` / `rename` / `enable` / `disable` / `setMainAgentRouting` / `remove`; Owner + CSRF + revision.
- `POST /api/delegation-router/migrate` — explicit legacy import and conflict resolution.
- `POST /api/delegation-router/preview` — side-effect-free draft preview.
- `GET /api/subagent-usage` — usage snapshot (Owner).

All writes require strict same-origin and a random CSRF token delivered only in the Owner-only state response; tokens never enter logs/errors. Headless profiles without `webServer` have no management API but still migrate profile-owned data, run existing bindings, and record tasks/usage/prompts.

Main Agent tools: `delegation_router_get` is read-only; `delegation_router_update` changes routes/task types only, cannot manage instances, and targets must have `allowMainAgentRouting=true`. `delegate(provider)` takes an Agent ID or legacy alias and requires an authorized target in the current route's primary/backup.

## Compatibility and verification

- Target host: DSH `0.4.0-rc.2`; `engines.dsh` is narrowed to `>=0.4.0-rc.2 <0.5.0-0`.
- `node scripts/dsh-upgrade/validate.mjs --version 0.4.0-rc.2 --dsh <DSH CLI> --only dsh-subagent-router` passed pack → isolated-profile install → bundle registration → dump-config → web boot smoke.
- Repository dependencies still resolve `dsh-tools`/`dsh-llm` from DSH `0.4.0-rc.1`; the actual `rc.2` host install/boot check passed.
- `npm test --workspace dsh-subagent-router` covers 49 tests: migration/backups/State/coordination locks/process races/manual bind/permissions and CSRF/route fallback/event ordering/native usage/legacy import/headless/client bundle.

### Headless boundary

| Capability | Support |
|---|---|
| Profile-owned migration, existing bindings, routing/tasks/usage/prompts | Supported |
| Automatic import of unscoped shared data, Owner settings API, binding management, AI onboarding, installation | Not supported |

## Development

```bash
npm test --workspace dsh-subagent-router
npm run build:client --workspace dsh-subagent-router
```

`lib/index.js` is the server entry; `lib/router-store.js` owns State v3/profile dataset/cross-process lock; agent-registry logic lives inside the server; `lib/run-tracker.js` joins lifecycle/usage; `lib/usage-ledger.js` is the ledger; `src/ui.jsx` is the settings source and `lib/client.js` is generated (prepack rebuilds it). Tests use isolated temp state/ledger and fake Providers, never real models.

## Security

This plugin starts no external processes, scans no CLI, manages no external Provider credentials/environment, and never edits `cordis.patch.yml` or global CLI config. Provider permissions/models stay with their plugins; Router uses only public DSH subagent services.

MIT, see [LICENSE](LICENSE).
