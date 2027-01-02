# Changelog

## [Unreleased]

### Fixed

- **DSH 0.4.1-alpha.2 / Cordis 4.3.1 激活修复**：函数插件返回普通对象会被 Cordis 判为 `TypeError: Invalid effect`，导致整个 Suite entry 未激活。`apply()` 现在返回幂等清理函数并把 `state` 访问器挂在其上，`ctx.effect` 生命周期仍为旧版 Cordis（构造函数插件并忽略返回值）保留清理；保留 `apply(...).state()` 调用方式，并新增回归测试覆盖 effect 返回值与重复清理。

### Verified

- Audited against DSH `0.4.1-alpha.2`: suite Host/Client surfaces, provider adapters and router modules match the alpha2 APIs; `npm test` passes, `validate.mjs` passes on `0.4.0-rc.2` and `0.4.1-alpha.2`, and alpha2 startup logs report no unactivated plugin entries.

## [0.1.0] - 2027-01-01

### Added
- 新增统一安装的 `dsh-subagent-suite` Bundle：一个 npm 包、一个 Bundle、一个 Client 入口，内部模块化管理 Provider 与 Router。
- ProviderManager 支持 Codex / Antigravity / Pi / ZCode 四个内部适配器；全部默认关闭，显式启用才加载；Codex 懒加载隔离 `@openai/codex` 依赖；复用外部同名 Provider 不重复注册。
- 集成现有 Router 动态绑定、`delegate` 路由、State v3、任务/用量 API 与设置页；检测外部已有 `delegate` 时避免重复注册。
- 统一 Client 设置页顶部展示 Suite Provider 健康状态（状态 API `GET /api/subagent-suite/state`）。
- 保留独立 Provider / Router 插件不改动，不包含侧聊/群聊。
