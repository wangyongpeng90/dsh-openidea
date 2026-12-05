# @dsh-openidea/plugin

OpenIDEA 与 DeepSeek Harness 的集成插件。让用户在 dsh 会话中通过 tool 一键在 OpenIDEA 打开当前项目，并建立双向通信。

## 状态

🚧 **Phase 1 骨架版** — 核心桥接和启动器已就绪，UI 集成（卡片、@引用）推迟到 Phase 2。

## 功能（Phase 1）

- ✅ 自动启动 bridge server：dsh 启动时自动 spawn WebSocket bridge（若未运行）
- ✅ WebSocket 客户端：以 role=dsh 连接 bridge，支持断线重连
- ✅ openidea_launch 工具：agent 可调用此工具在 OpenIDEA 中打开项目目录
- ✅ 事件订阅：收到 openidea 推送的 dsh.fileSelected / dsh.dirSelected 事件（Phase 1 仅记录日志）

## 安装

### 1. 构建

    cd dsh-plugin
    pnpm build

### 2. 在 dsh 中加载

在你 dsh profile 的 patch 文件（如 ~/.dsh/profiles/web/cordis.patch.yml）里添加：

    - insert:
        - id: openidea
          name: '<本仓库绝对路径>/dsh-plugin/dist/index.js'

或用命令行临时覆盖：

    dsh web --patch ./dsh-plugin/cordis.patch.yml

### 3. 准备 OpenIDEA 可执行文件

插件会尝试自动探测：

- openidea/src-tauri/target/release/openidea.exe（推荐）
- openidea/src-tauri/target/debug/openidea.exe

手动编译：

    cd openidea/src-tauri
    cargo build --release

或设置环境变量：

    set DSH_OPENIDEA_EXE=C:\path\to\openidea.exe

## 配置

| 环境变量 | 默认 | 说明 |
|---------|------|------|
| DSH_OPENIDEA_EXE | 自动探测 | OpenIDEA 可执行文件绝对路径 |
| DSH_BRIDGE_PORT | 3081 | Bridge WebSocket 端口 |
| DSH_AUTO_START_BRIDGE | true | 是否自动启动 bridge |
| DSH_AUTO_OPEN_PROJECT | true | 打开项目时是否自动切目录 |

## 使用

在 dsh 对话里让 agent 代你操作：

> "用 OpenIDEA 打开当前项目"

agent 会调用 openidea_launch 工具，启动 OpenIDEA 并加载指定目录。

## 开发

    # 类型检查
    npx tsc --noEmit

    # E2E 测试（自动启动 bridge）
    npx tsx tests/e2e.ts

## 架构

    dsh (Cordis plugin)          openidea
         │                            │
         │  ws://127.0.0.1:3081/?role=dsh
         │                            │
         ├──── Bridge Server ─────────┤
         │     (3081)                 │
         │                            │
         │  ws://.../?role=openidea   │
         │                            │
         ▼                            ▼
      BridgeClient  ←→  Bridge Server  ←→  [Phase 2] bridge plugin

## 许可

MIT
