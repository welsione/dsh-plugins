# Changelog

## [0.1.0] - 2027-01-01

### Added
- 新增统一安装的 `dsh-subagent-suite` Bundle：一个 npm 包、一个 Bundle、一个 Client 入口，内部模块化管理 Provider 与 Router。
- ProviderManager 支持 Codex / Antigravity / Pi / ZCode 四个内部适配器；全部默认关闭，显式启用才加载；Codex 懒加载隔离 `@openai/codex` 依赖；复用外部同名 Provider 不重复注册。
- 集成现有 Router 动态绑定、`delegate` 路由、State v3、任务/用量 API 与设置页；检测外部已有 `delegate` 时避免重复注册。
- 统一 Client 设置页顶部展示 Suite Provider 健康状态（状态 API `GET /api/subagent-suite/state`）。
- 保留独立 Provider / Router 插件不改动，不包含侧聊/群聊。
