# DSH Bot Mac Studio 语音引擎

面向 Apple Silicon Mac Studio 的本地优先、全双工实时语音。不依赖云端语音 API。

- **快脑**连接本机 OpenAI 兼容服务（如 `mlx-lm`），负责短回复、Bot 路由和打断决策。
- **慢脑**使用 `local-auth.token` 连接 `dsh-bot` 本机 WebSocket，转发真实任务、切换、`barge_in`、`confirm_action`，并接收流式增量和委派完成事件。
- 助手说话时采集保持开启。AEC + VAD 实现用户打断，以及 AI 主动插话。
- 实时 `inputLevel` / `outputLevel` 与光球状态 `interrupted` / `ai_interrupting` 走现有 WebSocket，光球表面仍然只有图像。

自动化测试使用确定性的 mock 音频 / ASR / VAD / TTS。真机采集、MLX、Sherpa-ONNX、Silero、LiveKit 和 `say` 需要在 Mac 上验证。

## 准备与检查

```bash
npm run voice:setup --workspace dsh-bot
npm run voice:check --workspace dsh-bot
```

`setup` 会在 `voice-mac/.venv` 里安装 `sherpa-onnx`。引擎会查找该虚拟环境，而不是只使用系统自带的 Python 3.9。正式运行不会静默使用 mock ASR。

## Mac Studio 运行

```bash
npm run serve --workspace dsh-bot
npm run voice:run --workspace dsh-bot -- --audio macos
```

零配置 TTS 回退为 macOS `say`。光球见 [orb-mac/README.md](../orb-mac/README.md)。

## 测试

```bash
npm test --workspace dsh-bot
```
