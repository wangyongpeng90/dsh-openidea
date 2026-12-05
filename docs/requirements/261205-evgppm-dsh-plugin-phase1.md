C:\d\SourceCode\2027\dsh-openidea/docs/requirements/261205-evgppm-dsh-plugin-phase1.md 已读完，全 147 行：

1: C:\d\SourceCode\2027\dsh-openidea/docs/requirements/261205-evgppm-dsh-plugin-phase1.md 读完了，全 143 行
2: 
3: 1: # dsh-plugin Phase 1: OpenIDEA launcher + WebSocket bridge client
4: 2: 
5: 3: - **ID**: `261205-evgppm`
6: 4: - **分支**: `feat/261205-evgppm-dsh-plugin-phase1`
7: 5: - **状态**: 🚧 进行中
8: 6: - **创建日期**: 2026-12-05
9: 7: - **负责人**: wangyongpeng90
10: 8: 
11: 9: ## 背景
12: 10: 
13: 11: 我们已在本仓库完成两件事：
14: 12: 
15: 13: 1. `openidea/` — 以 submodule 形式引入 OpenIDEA v0.1.57 完整源码
16: 14: 2. `bridge/` — WebSocket 双向桥接服务，已通过单/双客户端测试（`bridge/tests/test-dual.mjs`）
17: 15: 
18: 16: 现在需要把它接入 dsh，让用户在 dsh 的"开始"面板中一键打开 OpenIDEA，并打通双向通信。这是本项目的核心目标——把 OpenIDEA 变成 dsh 的深度集成 IDE 面板。
19: 17: 
20: 18: ## 目标
21: 19: 
22: 20: - [ ] 建立一个 **cordis 插件包** `dsh-plugin/`，可被 dsh 加载
23: 21: - [ ] 插件在 dsh 启动时自动拉起 bridge server（如果未运行）
24: 22: - [ ] 插件以 WebSocket 客户端身份连接 bridge（`?role=dsh`）
25: 23: - [ ] 插件向 dsh 注册一个 **"OpenIDEA"卡片**（在"开始"面板可见）
26: 24: - [ ] 点击卡片 → **spawn openidea.exe 并以当前 dsh 会话工作目录为参数**（自动进入对应项目）
27: 25: - [ ] 插件向 bridge 发送 `openidea.openProject` 消息，让 openidea 端知道要打开哪个项目（由 Phase 2 的 openidea 前端插件接收）
28: 26: - [ ] 处理 bridge 推送的 `dsh.fileSelected` / `dsh.dirSelected` 事件 → 在 dsh 当前对话框插入 `@相对路径` 引用
29: 27: - [ ] 优雅处理 bridge 断线重连
30: 28: 
31: 29: ## 非目标
32: 30: 
33: 31: - ❌ 不实现 **openidea 前端插件**（接收 `openidea.openProject`、右键菜单"发送到 dsh"）→ 那是 Phase 2
34: 32: - ❌ 不实现 **打包/发布**（npm 包发布、插件市场）
35: 33: - ❌ 不修改 openidea 源码（保持 submodule 纯净）
36: 34: - ❌ 不做 UI 主题/图标（Phase 3）
37: 35: - ❌ 不支持远程 dsh（本地 127.0.0.1 即可）
38: 36: 
39: 37: ## 技术方案
40: 38: 
41: 39: ### 架构
42: 40: 
43: 41: ```
44: 42: ┌───────────────────────────────────────────────┐
45: 43: │  dsh (DeepSeek Harness, running)              │
46: 44: │  ┌─────────────────────────────────────────┐  │
47: 45: │  │  Cordis Context                         │  │
48: 46: │  │  ┌────────────────────────────────────┐ │  │
49: 47: │  │  │  dsh-plugin (this phase)           │ │  │
50: 48: │  │  │  - bridge manager (spawn bridge)   │ │  │
51: 49: │  │  │  - ws client (role=dsh)            │ │  │
52: 50: │  │  │  - config: openidea exe path       │ │  │
53: 51: │  │  │  - launcher (spawn openidea.exe)   │ │  │
54: 52: │  │  │  - dsh tool: openidea.launch       │ │  │
55: 53: │  │  │  - "开始"面板卡片注册              │ │  │
56: 54: │  │  │  - on fileSelected → insert @ref   │ │  │
57: 55: │  │  └────────────────────────────────────┘ │  │
58: 56: │  └─────────────────────────────────────────┘  │
59: 57: └───────────────────────┬───────────────────────┘
60: 58:                         │ WS ws://127.0.0.1:3081/?role=dsh
61: 59:                         ▼
62: 60:              ┌─────────────────────┐
63: 61:              │  bridge server      │  (bundle/)
64: 62:              │  ws://127.0.0.1:3081│
65: 63:              └──────────┬──────────┘
66: 64:                         ▲
67: 65:                         │ WS ws://127.0.0.1:3081/?role=openidea
68: 66:                         │
69: 67:              ┌──────────┴──────────┐
70: 68:              │  openidea (Phase 2) │
71: 69:              │  dsh-bridge plugin  │
72: 70:              └─────────────────────┘
73: 71: ```
74: 72: 
75: 73: ### 关键文件
76: 74: 
77: 75: | 文件 | 作用 |
78: 76: |------|------|
79: 77: | `dsh-plugin/package.json` | 包元信息（name: `@dsh-openidea/plugin`） |
80: 78: | `dsh-plugin/cordis.yml` | cordis 插件清单 |
81: 79: | `dsh-plugin/tsconfig.json` | TypeScript 配置 |
82: 80: | `dsh-plugin/src/index.ts` | 插件入口（导出 name/inject/apply） |
83: 81: | `dsh-plugin/src/bridge-manager.ts` | 管理 bridge server 子进程（spawn / 健康检查 / 退出清理） |
84: 82: | `dsh-plugin/src/bridge-client.ts` | WebSocket 客户端（连接 / 重连 / 请求响应路由） |
85: 83: | `dsh-plugin/src/launcher.ts` | 启动 openidea 可执行文件（找路径、spawn、传参） |
86: 84: | `dsh-plugin/src/tools/openidea.ts` | 注册 dsh tool `openidea.launch` |
87: 85: | `dsh-plugin/src/card/register.ts` | 在 dsh "开始"面板注册卡片 |
88: 86: | `dsh-plugin/src/handlers/file-selected.ts` | 监听 fileSelected/dirSelected，插入 @引用 |
89: 87: | `dsh-plugin/src/config.ts` | 读取配置（openidea exe 路径等） |
90: 88: | `dsh-plugin/README.md` | 使用说明 |
91: 89: 
92: 90: ### 接口/协议
93: 91: 
94: 92: 复用 `bridge/src/protocol.ts` 中的 `Methods`：
95: 93: 
96: 94: - dsh → openidea: `openidea.openProject` { path }
97: 95: - openidea → dsh: `dsh.fileSelected` { path } / `dsh.dirSelected` { path }
98: 96: 
99: 97: ### 配置
100: 98: 
101: 99: 通过环境变量或 cordis 配置提供：
102: 100: 
103: 101: | 键 | 说明 | 默认 |
104: 102: |----|------|------|
105: 103: | `openideaExe` | openidea 可执行文件路径 | 自动探测（`openidea/src-tauri/target/release/openidea.exe` 等） |
106: 104: | `bridgePort` | bridge 端口 | 3081 |
107: 105: | `bridgeAutoStart` | 是否自动拉起 bridge | true |
108: 106: | `autoOpenProject` | 打开 IDEA 时是否自动尝试切到当前会话目录 | true |
109: 107: 
110: 108: ## 实施步骤
111: 109: 
112: 110: - [x] 1. 创建 `dsh-plugin/` 骨架（`package.json`、`tsconfig.json`、`cordis.yml`）
113: 111: - [x] 2. 实现 `config.ts`（读取 openideaExe 等）
114: 112: - [x] 3. 实现 `bridge-manager.ts`（spawn bridge server / 健康检查 / 退出清理）
115: 113: - [x] 4. 实现 `bridge-client.ts`（WS 客户端 + 重连 + 请求响应）
116: 114: - [ ] 5. 实现 `launcher.ts`（找到 openidea.exe、spawn、传项目参数）
117: 115: - [ ] 6. 实现 `index.ts`（cordis apply：启动 bridge → 连 WS → 注册卡片 → 注册 tool）
118: 116: - [ ] 7. 实现卡片注册（若 dsh 支持；否则提供 `dsh` 命令 / tool 作为备用入口）
119: 117: - [ ] 8. 实现 fileSelected/dirSelected 处理（插入 @引用到当前会话输入框）
120: 118: - [ ] 9. 编写 unit test（bridge client 可测：mock WS server）
121: 119: - [ ] 10. 手动 E2E：起 bridge → 用 `bridge/tests/test-dual.mjs` 里的 openidea 部分替换为 dsh-plugin，验证请求响应
122: 120: - [ ] 11. 提交本档案状态为 ✅
123: 121: 
124: 122: ## 验证方式
125: 123: 
126: 124: - `pnpm build` 全绿
127: 125: - dsh-plugin 能加载（启动 dsh 后能看到"OpenIDEA"卡片或至少在 tool 列表中）
128: 126: - 点击卡片 → openidea.exe 以当前 dsh 会话路径为参数启动（用 `--dry-run` 或临时打印命令确认）
129: 127: - dsh 侧收到 `dsh.fileSelected` 后输入框出现 `@相对路径`
130: 128: - 断线重连：kill bridge server 后 5 秒内自动重连
131: 129: 
132: 130: ## 风险与决策记录
133: 131: 
134: 132: | 日期 | 决策/风险 | 说明 |
135: 133: |------|-----------|------|
136: 134: | 2026-12-05 | 卡片注册依赖 dsh 扩展点是否稳定 | 如果 dsh 未公开卡片注册 API，先提供 tool/命令入口，Phase 2 再加 UI |
137: 135: | 2026-12-05 | openidea.exe 自动探测可能不准确 | 优先 config 显式配置；探测作为 fallback |
138: 136: | 2026-12-05 | dsh 插件必须用 cordis 生命周期管理子进程 | apply() 里 ctx.effect 或 ctx.on('dispose') 保证退出时关 bridge |
139: 137: 
140: 138: ## 附录
141: 139: 
142: 140: - 关联档案：无（这是第一个）
143: 141: - 参考：`bridge/README.md`、`AGENT.md`、dsh 官方 Cordis 文档
144: 142: - 外部：https://github.com/deepseek-ai/deepseek-harness
145: 143: 
146: 
147: (全文结束，总共 143 行)

(全文 147 行都在这儿了)