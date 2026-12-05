# dsh-plugin Phase 1: OpenIDEA launcher + WebSocket bridge client

- **ID**: `261205-evgppm`
- **分支**: `feat/261205-evgppm-dsh-plugin-phase1`
- **状态**: 🚧 进行中
- **创建日期**: 2026-12-05
- **负责人**: wangyongpeng90

## 背景

我们已在本仓库完成两件事：

1. `openidea/` — 以 submodule 形式引入 OpenIDEA v0.1.57 完整源码
2. `bridge/` — WebSocket 双向桥接服务，已通过单/双客户端测试（`bridge/tests/test-dual.mjs`）

现在需要把它接入 dsh，让用户在 dsh 的"开始"面板中一键打开 OpenIDEA，并打通双向通信。这是本项目的核心目标——把 OpenIDEA 变成 dsh 的深度集成 IDE 面板。

## 目标

- [ ] 建立一个 **cordis 插件包** `dsh-plugin/`，可被 dsh 加载
- [ ] 插件在 dsh 启动时自动拉起 bridge server（如果未运行）
- [ ] 插件以 WebSocket 客户端身份连接 bridge（`?role=dsh`）
- [ ] 插件向 dsh 注册一个 **"OpenIDEA"卡片**（在"开始"面板可见）
- [ ] 点击卡片 → **spawn openidea.exe 并以当前 dsh 会话工作目录为参数**（自动进入对应项目）
- [ ] 插件向 bridge 发送 `openidea.openProject` 消息，让 openidea 端知道要打开哪个项目（由 Phase 2 的 openidea 前端插件接收）
- [ ] 处理 bridge 推送的 `dsh.fileSelected` / `dsh.dirSelected` 事件 → 在 dsh 当前对话框插入 `@相对路径` 引用
- [ ] 优雅处理 bridge 断线重连

## 非目标

- ❌ 不实现 **openidea 前端插件**（接收 `openidea.openProject`、右键菜单"发送到 dsh"）→ 那是 Phase 2
- ❌ 不实现 **打包/发布**（npm 包发布、插件市场）
- ❌ 不修改 openidea 源码（保持 submodule 纯净）
- ❌ 不做 UI 主题/图标（Phase 3）
- ❌ 不支持远程 dsh（本地 127.0.0.1 即可）

## 技术方案

### 架构

```
┌───────────────────────────────────────────────┐
│  dsh (DeepSeek Harness, running)              │
│  ┌─────────────────────────────────────────┐  │
│  │  Cordis Context                         │  │
│  │  ┌────────────────────────────────────┐ │  │
│  │  │  dsh-plugin (this phase)           │ │  │
│  │  │  - bridge manager (spawn bridge)   │ │  │
│  │  │  - ws client (role=dsh)            │ │  │
│  │  │  - config: openidea exe path       │ │  │
│  │  │  - launcher (spawn openidea.exe)   │ │  │
│  │  │  - dsh tool: openidea.launch       │ │  │
│  │  │  - "开始"面板卡片注册              │ │  │
│  │  │  - on fileSelected → insert @ref   │ │  │
│  │  └────────────────────────────────────┘ │  │
│  └─────────────────────────────────────────┘  │
└───────────────────────┬───────────────────────┘
                        │ WS ws://127.0.0.1:3081/?role=dsh
                        ▼
             ┌─────────────────────┐
             │  bridge server      │  (bundle/)
             │  ws://127.0.0.1:3081│
             └──────────┬──────────┘
                        ▲
                        │ WS ws://127.0.0.1:3081/?role=openidea
                        │
             ┌──────────┴──────────┐
             │  openidea (Phase 2) │
             │  dsh-bridge plugin  │
             └─────────────────────┘
```

### 关键文件

| 文件 | 作用 |
|------|------|
| `dsh-plugin/package.json` | 包元信息（name: `@dsh-openidea/plugin`） |
| `dsh-plugin/cordis.yml` | cordis 插件清单 |
| `dsh-plugin/tsconfig.json` | TypeScript 配置 |
| `dsh-plugin/src/index.ts` | 插件入口（导出 name/inject/apply） |
| `dsh-plugin/src/bridge-manager.ts` | 管理 bridge server 子进程（spawn / 健康检查 / 退出清理） |
| `dsh-plugin/src/bridge-client.ts` | WebSocket 客户端（连接 / 重连 / 请求响应路由） |
| `dsh-plugin/src/launcher.ts` | 启动 openidea 可执行文件（找路径、spawn、传参） |
| `dsh-plugin/src/tools/openidea.ts` | 注册 dsh tool `openidea.launch` |
| `dsh-plugin/src/card/register.ts` | 在 dsh "开始"面板注册卡片 |
| `dsh-plugin/src/handlers/file-selected.ts` | 监听 fileSelected/dirSelected，插入 @引用 |
| `dsh-plugin/src/config.ts` | 读取配置（openidea exe 路径等） |
| `dsh-plugin/README.md` | 使用说明 |

### 接口/协议

复用 `bridge/src/protocol.ts` 中的 `Methods`：

- dsh → openidea: `openidea.openProject` { path }
- openidea → dsh: `dsh.fileSelected` { path } / `dsh.dirSelected` { path }

### 配置

通过环境变量或 cordis 配置提供：

| 键 | 说明 | 默认 |
|----|------|------|
| `openideaExe` | openidea 可执行文件路径 | 自动探测（`openidea/src-tauri/target/release/openidea.exe` 等） |
| `bridgePort` | bridge 端口 | 3081 |
| `bridgeAutoStart` | 是否自动拉起 bridge | true |
| `autoOpenProject` | 打开 IDEA 时是否自动尝试切到当前会话目录 | true |

## 实施步骤

- [x] 1. 创建 `dsh-plugin/` 骨架（`package.json`、`tsconfig.json`、`cordis.yml`）
- [x] 2. 实现 `config.ts`（读取 openideaExe 等）
- [x] 3. 实现 `bridge-manager.ts`（spawn bridge server / 健康检查 / 退出清理）
- [x] 4. 实现 `bridge-client.ts`（WS 客户端 + 重连 + 请求响应）
- [x] 5. 实现 `launcher.ts`（找到 openidea.exe、spawn、传项目参数）
- [x] 6. 实现 `index.ts`（cordis apply：启动 bridge → 连 WS → 注册卡片 → 注册 tool）
- [ ] 7. 实现卡片注册（若 dsh 支持；否则提供 `dsh` 命令 / tool 作为备用入口）
- [ ] 8. 实现 fileSelected/dirSelected 处理（插入 @引用到当前会话输入框）
- [ ] 9. 编写 unit test（bridge client 可测：mock WS server）
- [ ] 10. 手动 E2E：起 bridge → 用 `bridge/tests/test-dual.mjs` 里的 openidea 部分替换为 dsh-plugin，验证请求响应
- [ ] 11. 提交本档案状态为 ✅

## 验证方式

- `pnpm build` 全绿
- dsh-plugin 能加载（启动 dsh 后能看到"OpenIDEA"卡片或至少在 tool 列表中）
- 点击卡片 → openidea.exe 以当前 dsh 会话路径为参数启动（用 `--dry-run` 或临时打印命令确认）
- dsh 侧收到 `dsh.fileSelected` 后输入框出现 `@相对路径`
- 断线重连：kill bridge server 后 5 秒内自动重连

## 风险与决策记录

| 日期 | 决策/风险 | 说明 |
|------|-----------|------|
| 2026-12-05 | 卡片注册依赖 dsh 扩展点是否稳定 | 如果 dsh 未公开卡片注册 API，先提供 tool/命令入口，Phase 2 再加 UI |
| 2026-12-05 | openidea.exe 自动探测可能不准确 | 优先 config 显式配置；探测作为 fallback |
| 2026-12-05 | dsh 插件必须用 cordis 生命周期管理子进程 | apply() 里 ctx.effect 或 ctx.on('dispose') 保证退出时关 bridge |

## 附录

- 关联档案：无（这是第一个）
- 参考：`bridge/README.md`、`AGENT.md`、dsh 官方 Cordis 文档
- 外部：https://github.com/deepseek-ai/deepseek-harness
