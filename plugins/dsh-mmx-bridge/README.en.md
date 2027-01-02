<p align="center">
  <img src="./icon.svg" width="56" height="56" alt="dsh-mmx-bridge icon">
</p>

<h1 align="center">dsh-mmx-bridge</h1>

<p align="center"><strong>One tool for every MiniMax modality.</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-mmx-bridge"><img src="https://img.shields.io/npm/v/dsh-mmx-bridge?style=flat-square" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/dsh-mmx-bridge"><img src="https://img.shields.io/npm/dm/dsh-mmx-bridge?style=flat-square" alt="npm downloads"></a>
  <img src="https://img.shields.io/badge/DSH-0.1%20%E2%80%93%200.4-4D6BFE?style=flat-square" alt="DSH 0.1 to 0.4">
  <img src="https://img.shields.io/badge/Node-%E2%89%A518-2AB67B?style=flat-square" alt="Node &gt;= 18">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6E7781?style=flat-square" alt="MIT License"></a>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome DSH Plugin"></a>
</p>

<p align="center">English · <a href="README.md">简体中文</a></p>

<p align="center">
  <img src="./docs/banner.png" alt="dsh-mmx-bridge banner" width="100%">
</p>

---

## Overview

DSH is text-only by default — **no images, no speech, no video**. `dsh-mmx-bridge` plugs in MiniMax's full multimodal stack through a single `mmx_bridge` tool. Install once, get 8 capabilities:

> **v1.0.5+: just drop an image to send it — your input stays untouched.** Dropping or pasting an image into the chat input works with text-only models: your message (image + prompt) is displayed and stored exactly as you wrote it. Behind the scenes the plugin saves the image to a temp dir (default `/tmp/mmx-out/`) and replaces it with "image URL + local path" text — the Agent then automatically calls `read_image` / `mmx_bridge(describe)` to look at it. Models that genuinely support image input pass through untouched.
>
> **v1.0.7+: image recognition cache (embedded JSON, on by default).** Recognition results are written back into the image itself as standard imgjson blocks (PNG `tEXt` / JPEG `COM`). The same image + the same question is served straight from the embedded cache on later reads — **zero VLM calls**. Follow-up questions are cached per prompt layer, never overwriting each other; when the image is re-encoded the cache invalidates and rebuilds automatically.

<p align="center">
  <img src="./docs/features.png" alt="feature overview" width="90%" />
</p>

## Compatibility

| Item | Details |
|:--|:--|
| DSH version | Verified in this repository against `0.1.5-rc.2`, `0.2.2-rc.5`, `0.3.0-rc.5`, `0.4.0-alpha.1`, `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1`, `0.4.0-rc.2`, `0.4.1-alpha.1` and `0.4.1-alpha.2` (Web GUI profile: isolated install + layer check + boot smoke + `/api/mmx-bridge/status`; `0.4.0-rc.1` / `0.4.0-rc.2` / `0.4.1-alpha.1` / `0.4.1-alpha.2` validated via `validate.mjs`, plugin-facing Host/Client interfaces unchanged from `0.4.0-alpha.3`; `0.4.0-rc.2` only changes DSH's default file-write permissions, and the plugin's own private files explicitly use `0600`/`0700`; `0.4.1-alpha.1` changes to Cordis lifecycle/events and browser Binary, workspace and session inbox surfaces, as well as `0.4.1-alpha.2` Cordis `fiber.inject` getter, symbol hosts and function-effect changes, do not affect this plugin); `engines.dsh`: `>=0.1.5-rc.2 <0.2.0-0 \|\| >=0.2.2-rc.5 <0.3.0-0 \|\| >=0.3.0-rc.5 <0.4.0-0 \|\| >=0.4.0-alpha.1 <0.5.0-0 \|\| >=0.4.1-alpha.1 <0.5.0-0` |
| Runtime deps | Node builtins + `@deepseek-ai` ecosystem peers (provided by the host at runtime); no third-party runtime deps |
| External deps | [mmx-cli](https://github.com/MiniMax-AI/cli) (at call time; plugin supports auto-scan / custom path / one-click install / api-key login) |
| OS | macOS / Linux (first-class); Windows best-effort (`os.tmpdir()` defaults, `where mmx` discovery, `cmd.exe` spawn branch adapted, not verified on real hardware) |

## Install / Uninstall

### Prerequisites

1. [DSH](https://github.com/deepseek-ai/deepseek-harness) (verified against 0.1.5-rc.2 / 0.2.2-rc.5 / 0.3.0-rc.5 / 0.4.0-alpha.1 / 0.4.0-alpha.2 / 0.4.0-alpha.3 / 0.4.0-rc.1 / 0.4.0-rc.2 / 0.4.1-alpha.1 / 0.4.1-alpha.2)
2. [mmx-cli](https://github.com/MiniMax-AI/cli) installed & logged in: `npm i -g mmx-cli && mmx auth login`

### Install

From the repository root, pack and install into the `desktop` profile (substitute your profile name when different):

```bash
npm pack --workspace dsh-mmx-bridge
dsh plugin --profile desktop add ./dsh-mmx-bridge-1.0.10.tgz
```

The version published to npm can also be installed directly (use the local pack above when npm is unreachable):

```bash
dsh plugin --profile desktop add dsh-mmx-bridge
```

**Restart dsh** after installing (server-side ESM cache does not hot-reload), then refresh the Web GUI. See [AGENT.md](AGENT.md) for details.

#### Have your agent install it (paste this prompt to your agent)

```text
Install the DSH plugin dsh-mmx-bridge for me (repository https://github.com/welsione/dsh-plugins , directory plugins/dsh-mmx-bridge):

From the repository root, run `npm run pack:mmx-bridge`, then `dsh plugin --profile desktop add ./dsh-mmx-bridge-1.0.10.tgz` to install it into the desktop profile. Verify that the plugin is mounted after installing and remind me to restart dsh (the settings-page card only appears after a restart).
```

### Uninstall

```bash
dsh plugin --profile web rm dsh-mmx-bridge
```

## Quick Start

One tool, the whole multimodal family. `mmx_bridge` dispatches on `action`:

| action | capability | key params |
|:--|:--|:--|
| `describe` | image understanding (VLM) | `image` + optional `prompt` (follow-up) |
| `image` | text-to-image | `prompt` / `aspectRatio` / `count` |
| `video` | text/image-to-video | `prompt` / `image` / `duration` / `ratio` / `model` |
| `speech` | text-to-speech | `text` / `voice` |
| `music` | music generation | `prompt` / `lyrics` / `instrumental` |
| `cover` | audio cover | `prompt` + `audio` reference |
| `search` | web search | `q` |
| `quota` | usage/balance query | — |

> **Video params (since 1.0.10)**: `duration` / `ratio` are only supported by `MiniMax-H3`; passing either auto-selects H3 (or set `model` explicitly: `MiniMax-Hailuo-2.3` default / `MiniMax-Hailuo-2.3-Fast` (i2v only) / `MiniMax-H3` / `MiniMax-H3-Max`). Note that MiniMax **Credits / Token Plan accounts do not cover the H3 series** — H3 requests fail with error 2013; the bridge translates that into an actionable message. On Credits, omit `duration`/`ratio`: the Hailuo-2.3 default yields ~6 s, 16:9.

Just ask the agent in plain language: **"describe this image"**, **"generate a cyberpunk cat"**, **"turn this text into speech"**.

## Configuration

Everything is tunable via the Settings → Plugins → Plugin config card or the control file.

### Control file (default `/tmp/dsh-vision-control.json`)

| key | default | meaning |
|:--|:--|:--|
| `enabled` | `true` | master switch |
| `count` | `3` | images per text-to-image call (1–8) |
| `webSearchEnabled` | `true` | route `web_search` through mmx-cli |
| `readImageEnabled` | `true` | route `read_image` through MiniMax VLM |
| `imageBridgeEnabled` | `true` | image bridge: drop-to-send, save-to-disk before LLM call |
| `imageCacheEnabled` | `true` | recognition cache: embed results back into the image, reuse on same image+question |
| `mmxBin` | auto | path to the mmx executable (empty/remove = back to auto-scan) |

> Missing keys fall back to defaults (set `false` to disable explicitly). Settings-page toggles write to the same file.

### mmx environment management (Settings card → "Environment")

The plugin closes the full mmx-cli discovery / config / install / login loop:

1. **Auto-scan**: `control mmxBin` > env `MMX_BIN` > auto-scan (`command -v mmx` / `where mmx`, `/usr/local/bin/mmx`, `/opt/homebrew/bin/mmx`, npm global dir, …);
2. **Not found → configure**: type a valid path in the card's "mmx path" field (validated for existence); save empty to clear and rescan;
3. **Not installed → one-click install**: runs `npm install -g mmx-cli` (uses the system npm config), then rescans automatically;
4. **Not logged in → api-key login**: paste a MiniMax API Key and hit Login (runs `mmx auth login --api-key` internally); **the key is never persisted, logged, or echoed**; "Login status" button queries `mmx auth status` live.
5. **Model self-healing (no manual config needed)**: a new `mmx_env` tool (`status / install / login / set-path`) is exposed to the agent. When `mmx_bridge` reports "mmx not found / not logged in / command error", the error message includes a fix hint; the agent can `status` to diagnose, then `install` (one-click), `login` (ask the user for an API Key — never echoed back), or `set-path` to fix it on the spot, and confirm with `status` — the user just keeps chatting.

### Environment variables (MMX_*)

| variable | default |
|:--|:--|
| `MMX_BIN` | platform default (macOS `/usr/local/bin/mmx`; Windows `mmx`) |
| `MMX_OUT_DIR` | `mmx-out` under the system temp dir (i.e. `/tmp/mmx-out` on macOS/Linux) |
| `MMX_CONTROL_FILE` | `dsh-vision-control.json` under the system temp dir |
| `MMX_STATUS_FILE` | `dsh-vision-status.json` under the system temp dir |
| `MMX_DEBUG_LOG` | `dsh-mmx-multimodal-debug.log` under the system temp dir |
| `MMX_INSTALL_PATH` | `/api/mmx-bridge/install-mmx` |
| `MMX_LOGIN_PATH` | `/api/mmx-bridge/login-mmx` |
| `MMX_AUTH_STATUS_PATH` | `/api/mmx-bridge/auth-status` |

## Permissions & Data

- **Generated/bridged files**: images, videos, audio are saved to `MMX_OUT_DIR` (default `/tmp/mmx-out/`) and served same-origin via `/mmx-files/` (HTTP Range, path-traversal guarded).
- **Attachment reads**: bridge reads image bytes from the DSH attachment store (`attachments/v1`) by content address — **read-only, never written**.
- **Cache writes**: the plugin only writes back to its own `bridge-*` copies inside the out dir; it **never modifies** the immutable originals in the DSH attachment store.
- **Cache is plaintext**: the embedded JSON is not encrypted — anyone who knows the file format can read it. Do not embed sensitive information.
- **Re-encoding invalidates the cache**: after social-platform re-encoding/compression/screenshots, the embedded cache fails its sha256 check and is reported as stale instead of silently serving old data.

## Troubleshooting

<details>
<summary><b>Q: Don't see the mmx_bridge tool after install?</b></summary>

Verify that the DSH version is within the compatibility range (see above) and mmx-cli is installed (`mmx --version`). Refresh the Web GUI page.
</details>

<details>
<summary><b>Q: "Current model does not support images" when sending a picture?</b></summary>

Upgrade to **v1.0.5+** and **restart dsh** (server-side ESM cache does not hot-reload), hard-refresh the page, then check Settings → Plugins → Plugin config → make sure "Image bridge" is enabled. Models that genuinely support images pass through untouched.
</details>

<details>
<summary><b>Q: How does the recognition cache hit/expire?</b></summary>

Recognition results are embedded into the bridge copy as standard imgjson blocks. The same image + same question (`read_image` or `mmx_bridge(describe)`) is served from the embedded cache with `cached:true` — zero VLM calls. Different questions (follow-ups) get their own cached layer; re-encoding invalidates the cache explicitly and it rebuilds automatically.
</details>

<details>
<summary><b>Q: Don't see the dsh-mmx-bridge card in Settings → Plugins → Plugin config?</b></summary>

Since DSH rc.7, the settings page dispatches cards by the server-registered settings namespace, so **plugin ≥ 1.0.4 is required**. Confirm the installed version, **restart dsh** (server-side ESM cache does not hot-reload), then hard-refresh the Web GUI page.
</details>

<details>
<summary><b>Q: "API key not found" when generating images?</b></summary>

Run `mmx auth login` first. If using Token Plan, ensure your subscription is active.
</details>

<details>
<summary><b>Q: Network issues in mainland China?</b></summary>

mmx-cli connects directly to MiniMax API (api.minimax.chat), usually reachable from China without a proxy. Check your proxy settings if you still have trouble.
</details>

## Development

This plugin now lives in [welsione/dsh-plugins](https://github.com/welsione/dsh-plugins) under `plugins/dsh-mmx-bridge`. Run from the repository root:

```bash
npm run test:mmx-bridge                      # unit tests (image cache / read_image wrapper, real PNG/JPEG)
npm run check --workspace dsh-mmx-bridge     # syntax checks (4 lib files)
npm run pack:mmx-bridge                      # pack into the repository root
```

**Architecture**

```
User chat → DSH Agent → mmx_bridge tool → mmx-cli → MiniMax API
                                                  ↓
                                           /mmx-files/ (same-origin)
                                          (image preview / audio & video players)
Recognition result → imgjson block embedded back into the image (PNG tEXt / JPEG COM)
                  → same image + same question reuses it on the next read
```

- **No third-party runtime deps** — Node builtins + `@deepseek-ai` ecosystem packages (host-provided)
- **Same-origin media** — generated files served via `/mmx-files/` with inline preview
- **Web GUI enhancement** — image preview, audio/video players, settings card auto-load

## License & Security

- **MIT**: [LICENSE](LICENSE)
- No telemetry; no system-credential reads; never modifies the DSH attachment store
- Embedded recognition cache is **plaintext** — encrypt it yourself before writing back if it must stay private

---

## Related

| Project | Description |
|:--|:--|
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | The DSH agent framework |
| [MiniMax CLI](https://github.com/MiniMax-AI/cli) | MiniMax official CLI |
| [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) | DSH plugin curated list (this plugin included) |
| [dsh-recommend](https://github.com/zp-home/dsh-recommend) | DSH plugin rankings (this plugin included) |

<p align="center">
  If this plugin helps you, please consider giving it a ⭐ Star!
</p>
