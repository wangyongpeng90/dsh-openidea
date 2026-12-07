# OpenIDEA 跟随会话工作区

- **ID**: `261207-o982fk`
- **分支**: `feat/261207-o982fk-openidea-follow-session-workspace`
- **状态**: ✅ 已完成
- **创建日期**: 2026-12-07
- **负责人**: wangyongpeng90

## 背景

右侧面板里的 OpenIDEA 由 `openidea-server --web` 提供（iframe 指向 `http://127.0.0.1:18080/`）。
dsh 的侧边栏 tab 与对话是一对一存储绑定的：对话 A 打开过的 tab 会一直留在 A 上，切回 A 还在。
但 **iframe 的内容不跟着对话走**：

- 对话 A → 工作区 D，打开 OpenIDEA 显示 D ✔
- 切到对话 B → 工作区 E，打开 OpenIDEA 仍然显示 D ✘

### 根因

`openidea-server` 按「window 标签」隔离工作区，标签由页面 URL 的 `?window=` 决定：

1. `openidea/src/platform/webBridge.ts` 的 `allocateWindowLabel()` 在没有 `?window=` 时，
   先读 sessionStorage，读不到就用 `"main"`——所有 iframe 因此都是 `"main"`。
2. 第二个 iframe 以 `main` 连上时，`WebEventHub::subscribe`（`crates/ide-host/src/web_server/mod.rs:149`）
   把第一个连接 supersede 掉，一个标签同时在线的只有一个连接。
3. 新连接的 `Hello { project: E }` 到达 `WebShellState::seed_launch`
   （`crates/ide-host/src/web_server/commands.rs:47`）：该标签**已经有打开的项目**时，
   直接沿用旧项目、忽略本次 `project`。

于是不管切到哪个对话，`main` 窗口都停在被 A 抢先打开的工作区 D 上。

## 目标

- [x] 对话 A（工作区 D）与对话 B（工作区 E）各自打开 OpenIDEA 时，显示各自会话的工作目录
- [x] 切回对话 A，A 的 OpenIDEA tab 仍显示 D（tab 的存储绑定保持不变）
- [x] 同一工作区内的会话共用一个 OpenIDEA 窗口（重载保留各自的工作区，不重复起项目）
- [x] 会话内 agent 切换工作目录（`workingDirectory` 投影）后，OpenIDEA 跟着切
- [x] 会话没有工作目录时给出占位提示，而不是空白 iframe

## 非目标

- 不改 OpenIDEA 上游源码（`openidea/` 是 submodule，保持干净，不用 patch）
- 不改 dsh 侧边栏（`ui-sidebar-right`）的 tab 与对话绑定规则
- 不做 agent 工具，不新增面向模型的工具
- 不把多个工作区塞进同一个 IDE 窗口（一个窗口一个工作区）

## 技术方案

### 架构设计

```
浏览器
  ├─ 会话 A（cwd = D）→ 右侧 tab body → iframe  http://127.0.0.1:18080/?window=dsh-ws-<hash(D)>&project=D
  └─ 会话 B（cwd = E）→ 右侧 tab body → iframe  http://127.0.0.1:18080/?window=dsh-ws-<hash(E)>&project=E
                                                        │
                                        openidea-server 按 window 标签隔离工作区
                                        dsh-ws-<hash(D)> → 工作区 D
                                        dsh-ws-<hash(E)> → 工作区 E
```

- **稳定标签**：`dsh-ws-` + 归一化路径的 FNV-1a 双种子哈希（16 位十六进制），
  同一工作区永远得到同一标签，所以重载 / 重开标签仍落在同一个窗口上，不重复起项目。
- **路径归一化**：分隔符统一为 `/`、去尾部分隔符、Windows 盘符路径转小写（大小写不敏感）。
- **cwd 来源**：优先 `useProjection('workingDirectory')`（agent 切过目录时以它为准），
  退回会话列表行 `sessions.list` 的 `cwd`；两者都通过标准 props 订阅，切换会话即重渲染。
- **key**：iframe 的 `key` 用标签，工作区变化时整页重载到新窗口，而不是留下旧项目的 DOM。

### 关键文件

| 文件 | 作用 |
|------|------|
| `dsh-plugin/client.js` | 唯一的改动点：tab body 按会话工作区生成 `?window=…&project=…` |
| `dsh-plugin/tests/verify-window-labels.mjs` | 对真实 `openidea-server` 的回归脚本（旧行为 vs 新行为对照） |

### 接口/协议

沿用 `openidea-server` 已有的 web 协议，不新增接口：

- 页面 URL：`/?window=<label>&project=<abs path>`
- WebSocket `hello`：`{ "type": "hello", "window": "<label>", "project": "<abs path>" }`
- `window_take_launch` 返回该标签待打开的项目

## 实施步骤

- [x] 定位根因：`allocateWindowLabel` 共用 `main` + `seed_launch` 沿用旧项目
- [x] 重写 `dsh-plugin/client.js` 的 tab body：按会话工作区生成稳定 window 标签
- [x] cwd 改为响应式（`useSessions` + `useProjection('workingDirectory')`），无 cwd 时显示占位
- [x] 会话行 "O" 按钮优先 `openTabIn(sessionId, …)`，开在该行自己的会话上
- [x] 写回归脚本并对着运行中的 `openidea-server` 跑通（旧行为复现 / 新行为通过）
- [x] `node --check` 校验生成的 `client.js`
- [x] 同步到本地安装目录（`~/.dsh/profiles/desktop/node_modules/dsh-openidea/client.js`）
- [x] 在真实界面上验证两个会话来回切换（CDP 实测，见下）

## 验证方式

```bash
# 1. 语法
node --check dsh-plugin/client.js

# 2. 对真实 openidea-server 的回归（需 18080 已监听）
cd dsh-plugin && node tests/verify-window-labels.mjs
```

### 协议层（`tests/verify-window-labels.mjs` 实测输出）

```
main/第一个连接  ->  C:/d/SourceCode/2027/cuko-provider-capy
main/第二个连接  ->  C:/d/SourceCode/2027/cuko-provider-capy   (旧行为：沿用第一个，忽略 E)
label(D)/连接    ->  C:/d/SourceCode/2027/dsh-openidea
label(E)/连接    ->  C:/d/SourceCode/2026/deepseek-harness2    (新行为：各自的工作区)
label(D)/再次连接->  C:/d/SourceCode/2027/dsh-openidea          (重载同一窗口：保留自己的工作区)
```

### 界面层（通过 DSH 桌面版 CDP 实测，切换四次）

| 步骤 | 右侧 iframe |
|------|-------------|
| 会话 A（工作区 `2027\dsh-openidea`）打开 OpenIDEA | `?window=dsh-ws-c15c8ea8aec0dca2&project=C:\d\SourceCode\2027\dsh-openidea` |
| 切到会话 C（工作区 `2027\魔兽脚本\V4.8.2`） | `?window=dsh-ws-7c0d1299249bece3&project=C:\d\SourceCode\2027\魔兽脚本\V4.8.2` |
| 切回会话 A | `?window=dsh-ws-c15c8ea8aec0dca2&project=C:\d\SourceCode\2027\dsh-openidea` |
| 再切回会话 C | `?window=dsh-ws-7c0d1299249bece3&project=C:\d\SourceCode\2027\魔兽脚本\V4.8.2` |

并且两个窗口里的 IDE 实际加载的分别是各自的项目：

- 会话 C 的窗口：`project_current.root = C:/d/SourceCode/2027/魔兽脚本/V4.8.2`
- 会话 A 的窗口：弹出「Trust and Open Project? — C:/d/SourceCode/2027/dsh-openidea」

> 注意：未信任过的工作区首次打开时，OpenIDEA 会弹「Trust and Open Project?」确认框，
> 这是 IDE 自身的安全机制（`~/.openidea/data/project-trust.json`），不是本插件的行为。

## 风险与决策记录

| 日期 | 决策/风险 | 说明 |
|------|-----------|------|
| 2026-12-07 | 用 window 标签隔离，而不是改 OpenIDEA | 上游 `seed_launch` 的"重载沿用旧项目"是为了保住索引/语言服务，改它会伤上游行为；标签是它本就支持的入口 |
| 2026-12-07 | 标签用路径哈希而非 sessionId | 同一工作区的多个会话应当共用一个 IDE 窗口；用 sessionId 会按会话起多个窗口 |
| 2026-12-07 | tab 仍然按会话各自持有 | 侧边栏 tab 与对话的存储绑定是 dsh 既有行为，本需求只让内容跟着会话的**工作区**走 |
| 2026-12-07 | 同时打开 8 个以上工作区 | 每个工作区常驻一个 IDE 后端窗口，内存随工作区数增长；与 IDE 自身行为一致，暂不回收 |
| 2026-12-07 | 会话行 "O" 按钮仍用 `openTab()` | 侧边栏布局按会话存储，未挂载过的会话还没有可写的布局，`openTabIn()` 会静默无响应；改用 `openTab()` 开在当前屏幕的会话上，tab body 自己取该会话的工作区 |
| 2026-12-07 | 首次打开未信任的工作区会弹信任确认 | OpenIDEA 自身的安全机制（`~/.openidea/data/project-trust.json`），与本插件无关；已信任过的工作区不会弹 |

## 附录

- 根因代码：`openidea/crates/ide-host/src/web_server/commands.rs:47`（`seed_launch`）
- 根因代码：`openidea/src/platform/webBridge.ts:143`（`allocateWindowLabel`）
- 相关：`crates/ide-host/src/web_server/mod.rs:149`（`WebEventHub::subscribe` 的 supersede）
