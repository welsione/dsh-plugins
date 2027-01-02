<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-subagent-router icon">
</p>

<h1 align="center">dsh-subagent-router</h1>

<p align="center"><strong>Onboard any registered provider and delegate tasks reliably.</strong></p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-0.6.2-4D6BFE?style=flat-square" alt="version 0.6.2"></a>
  <a href="#compatibility-and-verification"><img src="https://img.shields.io/badge/DSH-0.4-4D6BFE?style=flat-square" alt="DSH 0.4"></a>
  <img src="https://img.shields.io/badge/Node-22.19%2B-2AB67B?style=flat-square" alt="Node 22.19+">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">English · <a href="README.zh.md">简体中文</a></p>

> **0.6.2 — Dynamic subagent onboarding**: manually bind any registered DSH Provider or let the main Agent configure it automatically, configure dynamic routing, inspect truthful registration/compatibility/observation states, with profile-scoped State v3 and an owner-only four-tab settings page.

## Breaking change: legacy compatibility removed

Since 0.5.0 this plugin maintains only the new dynamic model and **no longer supports legacy layouts or commands**:

- It no longer detects, notices, or imports old shared `$DSH_HOME/delegation-router-state.json`.
- v1/v2 state migration, `.v1.bak`/`.v2.bak` migration backups, and old Provider config fields (`codexProvider` etc.) are removed.
- `/codex`, `/antigravity`, `/zcode`, `/pi` slash commands are no longer registered, and host command rows are no longer decorated. Use `delegate` and the settings page.
- State accepts **v3 only**. An old-schema state file in the current profile enters read-only error state; back it up and move it away, then configure again. Old shared files remain untouched but are never read.

## Capabilities

- **接入 Agent (Onboard Agent)**: first settings tab (`#agents`). Enter an exact `providerName`; DSH `getProvider()` validates registration and compatibility before binding. Rename, enable/disable, inspect, recheck, and remove unreferenced instances. In `manage` mode the main Agent can automate these operations through `delegation_agent_update`.
- **Dynamic routing**: route targets are stable Router `agentId`s; dropdown options come from current instances. `primary: null` is valid for unconfigured routes. Adding a registered Provider plugin enables routing without changing Router source.
- **Provider icons**: onboarded Codex / Antigravity / ZCode / Pi instances use their official icons matched by `providerName`; unknown Providers fall back to initials.
- **Truthful states**: disabled, unregistered, unknown, incompatible, not ready, ready, and registered/unverified are distinct. Model, auth, usage, and quota independently show unreported / unsupported / unavailable / stale. Missing usage or quota does not mean an Agent is unavailable.
- **Model comes only from real reports**: the model display uses the latest usage report for that instance; before any report it shows unreported. Router does not read local Codex/AGY configs/logs or execute CLI probes.
- **Start boundary**: Router may fall back only for deterministic pre-flight failures before calling `startActivation()` (missing, disabled, unregistered, incompatible). Any failure after start was invoked is never retried automatically, and prompts/tool descriptions no longer encourage same-turn retry.
- **Stable task/usage attribution**: task and attempt are persisted before start; late/out-of-order events are joined by `childId`, `runId`, and `senderSessionId`. Lifecycle events provide identity only; token usage comes only from Provider reports. Missing usage shows unreported; Provider identity is never inferred from child-name prefixes.
- **Profile isolation**: state and usage ledger are scoped to the current DSH profile; writes use a cross-process lock and re-read/merge inside it; files are owner-only `0600`.
- **Permissions**: settings APIs require Owner, same-origin, and CSRF. With `agentRouterManagement=manage` (default), the ordinary main Agent can bind, rename, enable/disable and set routing permission through `delegation_agent_update`, and configure routes/task types through `delegation_router_update`; route targets still require `allowMainAgentRouting=true`. When binding, the main Agent may explicitly set `allow_main_agent_routing=true`; the default for new bindings remains off. Removing an instance requires `agentRouterAllowDelete=true`. The Owner can always perform the same operations in the settings page.
- **Four-tab settings page**: **接入 Agent / Routing / Tasks / Usage** with `#agents`, `#routing`, `#tasks`, `#usage`; old `#models` maps to `#agents`. Default is Agents when no routable instance exists, otherwise Routing.

### Not in scope

- Automatic Provider enumeration (`listProviders()` does not exist), auto-scanning or probing unknown CLIs.
- Automatic plugin install/enable, controlled install, automatic login, or configuration editing.
- Isolated AI-assisted onboarding sessions/jobs (V2.0; this release exposes `capabilities.aiOnboarding=false`; the main Agent currently configures instances directly with management tools).
- Linked route cleanup on instance removal and first-agent one-click defaults (V1.1).
- Generic CLI adapter, shared Agent SDK, dynamic slash commands, legacy compatibility.

## Onboarding flow

1. Install and enable a DSH Provider plugin (Codex, Antigravity, pi, ZCode, or a third party) manually in DSH plugin management.
2. Open **Plugin details → Subagent delegation → 接入 Agent** and click the onboard button.
3. Enter a display name and exact, case-sensitive `Provider identifier`. Saving calls `getProvider()` and requires a registered one-shot Provider (`continuable !== true`, callable `start`).
4. On the **Routing** tab, configure primary/backup and enable the route.
5. Use `delegate(task_type, task[, provider])`; Router still calls only DSH `startActivation()`.

A CLI with no DSH Provider adapter cannot be onboarded this way. Router never builds shell commands or scans unknown binaries.

With `agentRouterManagement=manage` (default), you can also ask the main Agent to configure installed Providers automatically. It uses `delegation_agent_update` and `delegation_router_update`; Router still does not enumerate unregistered Providers, so the Provider identifier comes from the user or is confirmed by the main Agent from the installed plugin's documentation.

## Settings

| Tab | Content |
|---|---|
| 接入 Agent | Instance cards, summary, manual bind, details, rename, enable/disable, recheck, remove; status and model/quota/usage summary |
| Routing | Dynamic primary/backup, task types and triggers, system prompt/reminder switches, draft save and preview |
| Tasks | Task, executing agent, attempts, usage, status; safe failure diagnostics in details |
| Usage | Filter by current/historical instance or source (router/native/unassigned); CSV export; snapshots in details |

- States: `disabled`, `unregistered`, `unknown`, `incompatible`, `action required`, `not ready`, `ready`, `registered/unverified`. `routable = enabled && registered && compatible`; default tab and route eligibility rely on it, not on historical success.
- Observations: model/auth/usage/quota independently use `reported`, `unreported`, `unsupported`, `unavailable`, `stale`. Quota older than its window or snapshots older than 24h are marked stale.
- Recheck queries Provider registration/compatibility and existing records only. It runs no CLI, no real task, and no login/quota probe.
- Disabling or removing affects Router routing and bindings only: in-flight tasks keep running, Provider plugins stay installed, and independent native `subagent_*` tools remain available. Confirmations state this boundary.
- If route drafts are dirty, onboarding-tab writes first ask to save, discard, or cancel the draft to avoid revision conflicts or overwriting unsaved edits.
- A read-only state file shows a global banner and disables every persistent edit; history view and read-only recheck remain available.

## Data and state

Router uses the current DSH profile as its data isolation unit, resolving the directory from host `profileContext.dir`:

- State: `<profileDir>/delegation-router-state.json` (State v3; optional `stateFile` override).
- Usage ledger: `<profileDir>/subagent-usage.json` (optional `usageLedgerFile` override).
- Both use a cross-process lock around re-read / revision check / merge / atomic write / permission check; files are owner-only `0600`.
- Only State v3 is accepted. v1/v2 files enter read-only error state (`UNSUPPORTED_STATE_VERSION`) and are never migrated or overwritten; no migration backups are produced.
- Explicit unknown route refs are preserved; `primary: null, enabled: false` is valid and `primary: null, enabled: true` is invalid. Targets are checked only when changed; existing dangling refs never block unrelated saves.
- Removed instance IDs are retired and never reused; rebinding the same Provider creates a new ID; historical tasks/usage keep old IDs and display snapshots.

`revision` means `settingsRevision`: only instance/route/task-type/trigger changes increment it; task creation/settlement and usage writes do not increment it. Config writes require `expectedRevision`; a stale value returns 409.

## Configuration

| Field | Default | Meaning |
|---|---|---|
| `stateFile` | empty | Empty uses `<profileDir>/delegation-router-state.json`; an explicit path is deployment-owned |
| `usageLedgerFile` | empty | Empty uses `<profileDir>/subagent-usage.json` |
| `agentRouterManagement` | `manage` | Ordinary main Agent management permission: `off` / `read` / `routes` / `manage`; `manage` also allows managing routes, task types, triggers and subagent instances |
| `agentRouterAllowDelete` | `false` | Whether the main Agent may delete custom task types or remove unreferenced subagent instances in `manage` mode |

Install from repository root:

```bash
npm run pack:subagent-router   # rebuilds lib/client.js and emits dsh-subagent-router-0.6.2.tgz
dsh plugin --profile desktop add ./dsh-subagent-router-0.6.2.tgz
```

## Permissions and APIs

Settings HTTP APIs (Owner only, `auth: required`):

- `GET /api/delegation-router/state` — state, instances, routes, tasks, records, capabilities, `csrfToken`.
- `POST /api/delegation-router/settings` — routes/task types/triggers; requires `expectedRevision` and `x-dsh-router-csrf`.
- `POST /api/delegation-router/agents/check` — registration/compatibility check; no writes, no CLI.
- `POST /api/delegation-router/agents/update` — `bind` / `rename` / `enable` / `disable` / `setMainAgentRouting` / `remove`; Owner + CSRF + revision.
- `POST /api/delegation-router/preview` — side-effect-free draft preview.
- `GET /api/subagent-usage` — usage snapshot (Owner).

All writes require strict same-origin and a random CSRF token delivered only in the Owner-only state response; tokens never enter logs/errors. Headless profiles without `webServer` have no management API but still load profile-owned data, run existing bindings, and record tasks/usage/prompts.

Main Agent tools: `delegation_router_get` is read-only (returns the current revision and `permissions.canManageAgents` / `canRemoveAgents`); `delegation_agent_update` performs `bind` / `rename` / `enable` / `disable` / `set_routing_permission` / `remove` in `manage` mode; `delegation_router_update` changes routes/task types and targets must have `allowMainAgentRouting=true`. The main Agent can bind an instance with `allow_main_agent_routing=true` and then configure routes with the new revision. `delegate(provider)` takes an Agent ID and requires an authorized target in the current route's primary/backup.

## Compatibility and verification

- Target host: DSH `0.3.0-rc.5` / `0.4.0-alpha.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2` (all validated via `validate.mjs`; `engines.dsh` accepts the 0.3 and 0.4 lines).
- `node scripts/dsh-upgrade/validate.mjs --version <version> --dsh <DSH CLI> --only dsh-subagent-router` covers pack → isolated-profile install → bundle registration → dump-config → web boot smoke on every matrix version.
- Repository tests use locally resolved DSH `0.4.0-rc.1` tool packages; real matrix host install/boot passed.
- `npm test --workspace dsh-subagent-router` covers 39 tests: State v3, coordination locks/process races, manual bind, main-Agent auto-configuration and permission boundaries, permissions/CSRF, route fallback, event ordering, native usage, headless, client bundle.

### Headless boundary

| Capability | Support |
|---|---|
| Profile-owned loading, existing bindings, routing/tasks/usage/prompts | Supported |
| Automatic import of unowned data, Owner settings API, settings-page binding management, AI onboarding, installation | Not supported |
| Main-Agent management tools | Available when the `tools` service exists and state is writable |

## Development

```bash
npm test --workspace dsh-subagent-router
npm run build:client --workspace dsh-subagent-router
```

`lib/index.js` is the server entry; `lib/router-store.js` owns State v3/profile dataset/cross-process lock; `lib/run-tracker.js` tracks lifecycle/usage; `lib/usage-ledger.js` is the ledger; `src/ui.jsx` is the settings source; `src/client.jsx` only registers the settings page; `lib/client.js` is generated (prepack rebuilds it).

## Security

This plugin starts no external processes, scans no CLI, manages no external Provider credentials/environment, and never edits `cordis.patch.yml` or global CLI config. Provider permissions/models stay with their plugins; Router uses only public DSH subagent services.

MIT, see [LICENSE](LICENSE).
