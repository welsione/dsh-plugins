# DSH Bot Mac floating orb

Optional pure-visual client for `dsh-bot`. The plugin itself works fully through text in DSH, the CLI, and WebSocket clients; this orb is only a floating display.

The orb surface has no labels, badges, captions, or chat bubbles. Bot identity is color, aura, and core geometry. Live `audio_level` events drive amplitude. State is motion:

- `idle`: slow breathing
- `listening`: inward contraction
- `thinking` / `working`: orbital particles
- `speaking`: harmonic glow scaled by live output amplitude
- `confirming`: amber pulse
- `interrupted`: brief white snap after user barge-in
- `ai_interrupting`: cyan outward pulse while the assistant interjects

Text controls live only in the right-click menu.

## Requirements

- macOS 13+ on Apple Silicon
- Swift 5.9+ from Xcode Command Line Tools; full Xcode is not required
- `dsh-bot` listening on loopback. The orb checks `DSH_BOT_DATA_DIR` / `DSH_BOT_HOST` / `DSH_BOT_PORT` / `DSH_BOT_TOKEN`, then the newest `$DSH_HOME/profiles/*/dsh-bot/local-host.json`, then `$DSH_HOME/dsh-bot` and `~/.dsh/dsh-bot`, and falls back to `ws://127.0.0.1:17890`

## Build and run

From the repository root:

```bash
npm run serve --workspace dsh-bot
```

In another terminal:

```bash
cd plugins/dsh-bot/orb-mac
swift build -c release
.build/release/DSHOrb
```

The window is transparent, borderless, draggable, and always on top. Right-click the orb to switch bots, send a test line, approve or reject a confirmation, simulate a state, inspect the last event, or quit.

## Browser preview

Open `orb-preview.html` in any browser while the server is running. The default view is the orb only. Right-click or open the collapsed corner panel for the same debug controls.

If the server uses another port, set `DSH_BOT_PORT` or open the preview from the bound host. The AppKit orb has no SwiftUI dependency, so `swift build -c release` works with Command Line Tools alone.
