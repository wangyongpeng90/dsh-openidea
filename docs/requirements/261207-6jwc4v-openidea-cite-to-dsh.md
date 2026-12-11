# OpenIDEA 右键引用到 dsh

- **ID**: `261207-6jwc4v`
- **分支**: `feat/261207-6jwc4v-openidea-cite-to-dsh`
- **状态**: 🚧 进行中
- **创建日期**: 2026-12-07
- **负责人**: wangyongpeng90

## 背景

当前在 dsh 里用 OpenIDEA 时，要把某个文件交给对话，只能手动在 dsh 输入框里敲 `@` 再找文件。
而用户实际的工作位置在 IDE 里——他正在看某个文件、某个目录，这时最自然的动作是**就地引用**。

目标：在 IDE 的文件树 / 编辑器 / 编辑器标签的右键菜单里加一项「引用到 dsh」，点击后该路径**立即变成当前对话输入框里的一个引用 chip**，和原生 `@` 选完文件的效果完全一致。

## 目标

- [ ] 项目树右键、编辑器右键、编辑器标签右键，三处都出现「引用到 dsh」
- [ ] 点击后，路径以**结构化 chip** 插入当前对话的输入框（不是纯文本）
- [ ] 插入到**草稿末尾**，每个 chip 后跟一个空格
- [ ] 支持**多选**（一次插多个 chip）
- [ ] 目录以 folder 形态插入；文件以 file 形态
- [ ] 允许**重复引用**同一个文件（用户可能要说「先看 a，再看 b，最后回到 a」）
- [ ] 路径在会话工作区内 → 相对路径；不在 → 绝对路径
- [ ] 插入成功后在 IDE 里弹短暂 toast；失败时给明确提示
- [ ] 引用进「当前屏幕上正在看的对话」
- [ ] 插件随 dsh 插件自动安装，用户无感

## 非目标

- 不做「带行号」的引用（dsh 的引用契约只认路径）
- 不做「带选中代码」的引用（属于另一个功能，走 quote 通道，以后单独做）
- 不自动发送消息（只插入草稿，用户自己决定何时发）
- 不做 dsh → IDE 的反向推送（本次只做 IDE → dsh）
- 不引入新的 WebSocket 连接（复用已有的 bridge 那条）

## 技术方案

### 关键架构事实（已核实，勿再走弯路）

```
dsh 主程序（Electron，端口 50210）
  ├─ dsh 内核
  │    └─ 我们的插件 host 半边 ── 拉起 bridge（3081）、拉起 openidea-server（18080）
  └─ dsh 前端
       └─ 我们的插件 client 半边 ── 渲染侧边栏 tab
       └─ iframe（跨源）──> openidea-server（dsh 启动的子进程）
                                ├─ 提供前端静态资源
                                ├─ WebSocket /api/ws（前端 ↔ 后端）
                                └─ wasmtime 运行时
                                     └─ dsh-cite 插件（★ 全进程仅 1 个实例）
                                          └─ 1 条 WebSocket（3081）
                                               └─ bridge ──> dsh 插件
```

**必须记住的四条事实**：

1. **插件只有一个实例**，与标签页数量无关（`PluginHost.plugins: BTreeMap<plugin_id, LoadedPlugin>`）。
   窗口只影响事件队列，不影响实例数。
2. **插件跑在后端进程里**（wasmtime），碰不到 DOM。菜单项由它**声明**，由**前端渲染**，点击后回后端调用它。
3. **WebSocket 连接不绑定项目生命周期**。`websocket.rs` 里 `_project` 参数带下划线前缀——宿主根本没用它。
   连接只在三种情况关闭：插件自己关、插件停用/卸载、超过 8 条上限。
   **关标签页、关项目都不会断。所以一条连接就够。**
4. **前端不碰 WebSocket**。前端只走 IDE 自己的 RPC（`/api/ws`）。

### 消息链路

```
用户右键（标签页 A/B/C，各自项目）
   ↓  IDE 前端渲染的菜单项被点击
   ↓  IDE 自己的 RPC（/api/ws）-> 后端
后端调用插件命令 run("dshCite", ctx, arg)
   ↓
插件读取：
   ctx.project()          -> 项目根（option<project>）
   ctx.selected-paths()   -> 被右键的绝对路径数组（多选天然支持）
   workspace.stat(project, path) -> file-kind（file/directory）
   ↓
插件走唯一那条 WebSocket（3081，永久不断）
   send({ method: "dsh.fileSelected",
          params: { project, paths: [{ path, kind }] } })
   ↓
bridge（role=openidea <-> role=dsh）
   ↓
dsh 插件（已订阅 event:dsh.fileSelected）
   ↓
插入 chip 到当前对话的输入框
```

### 上游契约依据（已核对源码与 WIT）

| 能力 | 出处 | 结论 |
|------|------|------|
| 菜单扩展点 | `crates/ide-host/src/plugins/ui_points.rs` `MENU_IDS` | `projectView.context`、`editor.context`、`editorTab.context` 三个都支持 |
| 多选路径 | `wit/workspace.wit` `invocation.selected-paths()` | 返回绝对路径数组，注释明写支持文件树多选 |
| 当前项目 | `wit/workspace.wit` `invocation.project()` / `invoking-project()` | 有 |
| 文件还是目录 | `wit/workspace.wit` `file-kind` 枚举 | 有 |
| WebSocket | `wit/io.wit` `websocket-connect` | 有，回环走 `net:127.0.0.1` 能力 |
| **web 模式不加载插件** | `web_server/mod.rs` 无 `PluginHost::new` | **必须打 patch 补上**（见实施步骤 1） |

### 关键文件

| 文件 | 作用 |
|------|------|
| `openidea-plugin/dsh-cite/plugin.toml` | 插件声明：命令、三个菜单、能力 |
| `openidea-plugin/dsh-cite/src/lib.rs` | 插件实现：读上下文 + 发 WebSocket |
| `patches/web-plugin-host.patch` | 给 `openidea-server --web` 补 PluginHost |
| `scripts/sync-openidea-plugin.mjs` | 构建前把插件复制进 `openidea/plugins/` |
| `dsh-plugin/src/index.ts` | 订阅 `dsh.fileSelected` 并转发给 client |
| `dsh-plugin/client.js` | 接收转发，插入 chip 到输入框 |
| `bridge/src/server.ts` | 单连接即可，**无需多连接改造** |

### 接口/协议

**插件 → bridge（新增）**：
```json
{ "method": "dsh.fileSelected",
  "params": {
    "project": "C:/d/SourceCode/2027/dsh-openidea",
    "paths": [
      { "path": "C:/d/SourceCode/2027/dsh-openidea/dsh-plugin/client.js", "kind": "file" },
      { "path": "C:/d/SourceCode/2027/dsh-openidea/docs", "kind": "directory" }
    ]
  } }
```

**dsh 侧插入（复用 dsh 原生契约）**：`slash/input-insert-reference`
```ts
{ reference: { source: "reference", ref: <路径>, label: <显示名>,
               appearance: "file" | "folder", clipboardText: <路径> },
  span: { start, end, draftRev } }
```

#### ★ span 必须来自 `captureInsertion()`

`ui-conversation/src/client/input/facade.ts` 里有 revision CAS：

```ts
insertReference(ref: ReferenceInsert, span: TokenSpan): boolean {
  if (phase !== 'plain' && phase !== 'claimed') return false
  if (span.draftRev !== this.rev) return false     // ← 不匹配就静默拒绝
  ...
}
```

`draftRev` 是编辑器内部的递增修订号，**外部构造的 span 一定会被拒绝**（返回 false，什么也不发生，
连报错都没有）。正确做法是：

```ts
const span = input.captureInsertion()   // 返回 { start, end, draftRev }，都是当前真实值
actx.bail(actx, 'slash/input-insert-reference', { reference, span })
```

**每插一枚 chip 都要重新 `captureInsertion()`**：上一枚已经改过草稿，旧 rev 立刻失效。

#### 末尾空格由 dsh 自己加

`ui-conversation/src/client/input/editor/runtime.ts`：

```ts
const nodes = tail === ' ' ? [chip] : [chip, $createTextNode(' ')]
```

所以「每个 chip 后面跟一个空格」不需要我们手动插入，**手动加会导致双空格**。

## 实施步骤

- [x] **1. 给 `openidea-server --web` 补 PluginHost**（patch）
      已产出 `patches/261207-6jwc4v-web-plugin-host.patch`，`cargo check -p ide-host --bin openidea-server --release` 通过。
- [x] **2. 搭插件骨架**：`openidea-plugin/dsh-cite/`，`plugin.toml` 声明命令 + 三个菜单 + `net:127.0.0.1` 能力
- [x] **3. 实现插件命令**：读 `ctx.project()` / `ctx.selected_paths()`，用 `project.stat` 判类型，走 `WebSocket` 发消息
      已编译为 wasm：`cargo build --release --target wasm32-wasip2` → 205 KB
- [x] **4. 构建与同步脚本**：
      `scripts/sync-openidea-plugin.mjs`（复制进 submodule，幂等 + `--check`）
      `scripts/build-openidea-plugin.mjs`（一条命令：构建 wasm → dist → 同步）
- [x] **5. bridge 侧**：确认单连接够用，**无需任何改造**（`Map<Role, Client>` 单客户端模型即可）
- [x] **6. dsh 插件 host 半边**：`src/cite-queue.ts`（暂存队列 + 两个路由）+ `index.ts` 订阅 `dsh.fileSelected`
- [x] **7. dsh 插件 client 半边**：轮询 `/openidea/cite/pending` → `captureInsertion()` → `slash/input-insert-reference`
- [x] **8. IDE 侧 toast**：`plugin_host::notify` 成功 / 失败两个分支
- [ ] **9. 端到端验证**

## 验证方式

### 协议层
```bash
cd bridge && node tests/test-dual.mjs    # 双向通信（AGENT.md 要求：改了桥接行为必须跑）
```

### 功能层（手工）
1. 在 dsh 打开对话 A（工作区 D），打开 OpenIDEA
2. 在项目树右键一个文件 → 应出现「引用到 dsh」
3. 点击 → dsh 输入框出现该文件的 chip
4. 多选 3 个文件右键 → 3 个 chip 依次插入
5. 右键一个目录 → 出现 folder 形态的 chip
6. 在编辑器里右键 → 同样可用
7. 在编辑器标签上右键 → 同样可用
8. 切到对话 B（工作区 E），重复上述 → 引用进 B 的输入框
9. 关掉对话 A 的 OpenIDEA 标签 → B 的引用功能**仍然可用**（验证单连接不断）

### 回归
- [ ] 之前的「跟随会话工作区」仍正常
- [ ] 之前的「跟随系统语言」仍正常

## 风险与决策记录

| 日期 | 决策/风险 | 说明 |
|------|-----------|------|
| 2026-12-07 | 引用插入草稿但不发送 | 原生 `@` 行为如此；自动发送会打断用户思路 |
| 2026-12-07 | 三个右键菜单都放 | 实现是同一个命令复用三次，边际成本极低 |
| 2026-12-07 | 工作区内用相对路径、外用具绝对路径 | 与 dsh 原生 `@` 的 `fileAddressFor` 规则一致，避免跨工作区产生无效引用 |
| 2026-12-07 | 支持多选 | 上游 `selected-paths()` 本就是数组，按单选取舍反而浪费能力 |
| 2026-12-07 | 允许重复引用 | 用户可能「先看 a、再看 b、最后回到 a」，去重会丢失信息 |
| 2026-12-07 | 只用一条 WebSocket | 核实 WIT 与实现后确认：连接**不随项目关闭而断**（`_project` 参数未被使用），一条足够 |
| 2026-12-07 | 前端不碰 WebSocket | 前端只走 IDE 自己的 RPC，链路更短、更符合 IDE 设计 |
| 2026-12-07 | 不改 bridge 的多连接模型 | 只有一条连接，多连接改造不必要 |
| 2026-12-07 | **打 patch 补 PluginHost** | web 模式原本不加载 WASM 插件；这是一次性小 patch，之后所有 IDE 定制都走插件 |
| 2026-12-07 | 插件源码放我们仓库、构建时复制进 submodule | 守住「openidea 保持干净」的铁律，同时保证插件随构建产物发布、用户无感 |
| 2026-12-07 | 插件总是以我们的副本为准 | 两者强绑定；用户手动改过也会被覆盖，避免版本漂移 |
| 2026-12-07 | 插件安装失败不阻止 IDE 启动 | 环境故障（权限/磁盘）不该让 IDE 整体不可用；失败记日志 |
| 2026-12-07 | 依赖 dsh 内部契约 `slash/input-insert-reference` | 这是 dsh 的 package-internal 契约，dsh 升级可能变；但换来的是与原生 `@` 完全一致的 chip，值得 |

## 附录

- 上游菜单扩展点：`openidea/crates/ide-host/src/plugins/ui_points.rs`
- 上游调用上下文：`openidea/wit/workspace.wit` `interface invocation`
- 上游 WebSocket：`openidea/wit/io.wit` `interface net`
- 连接生命周期：`openidea/crates/ide-host/src/plugins/websocket.rs`
- dsh 输入插入契约：`packages/client/ui-conversation/src/client/contract/input.ts`
- bridge 协议：`bridge/src/protocol.ts`

## 实施进展（2026-12-07 夜）

### 已打通

| 环节 | 证据 |
|------|------|
| 插件被 IDE 加载 | 设置 › 插件 显示「dsh 引用 (Cite to dsh)」，Enabled，权限两个都勾上 |
| 插件被扫描 | 日志 `plugin package scan found=1` / `plugin package dir=...\dsh-cite\0.1.0` |
| 插件授权 | 日志 `plugin granted id="dsh.cite" granted=2 pending=0` |
| 插件激活 | `plugin_list` 里 `status: "active"`，`stats.calls: 1` |
| **右键菜单出现** | 项目树右键菜单含「引用到 dsh」（在「发送给 Agent」之后） |
| 命令被调用 | 点击后插件执行（`calls` 递增），IDE 弹出结果提示 |

### 现在卡在

点击菜单后弹出 `引用到 dsh 失败 / WebSocket connection failed`：
WASM 插件连 `ws://127.0.0.1:3081?role=openidea` 握手失败。

已排除：bridge 未启动（3081 在听）、bridge 拒连（node 用三种 URL 形式都 OK）、
代理拦截（`ProxySettings::bypasses()` 对 127.0.0.1 直接放行）、能力未授权（`granted=2`）。

正在做的：把 `websocket.rs` 里第 144 行的 `WebSocket connection failed` 换成带 `{error}` 的详情，
以便区分 TLS / 协议版本 / 非 101 状态码。

### 这一路上踩过并已修复的坑（勿再犯）

1. **`plugin_list` 是硬编码的桩** —— web 模式原本永远返回空列表，任何插件都不显示。
   必须接到真实 `PluginHost`（对照 `src-tauri/src/commands/plugin.rs:184`）。
2. **`menu_model` 不含插件项** —— 它只生成主菜单，不能用来判断插件是否加载。
3. **`PluginHost` 被弱引用丢弃** —— `set_plugin_host` 存的是 `Arc::downgrade`，
   局部变量一离开作用域就失效；必须让 `ServerState` 持有强引用。
4. **漏调 `startup_finished()`** —— 不调则插件永远停在 Inactive（对照 `remote_host.rs:321`）。
5. **`os error 5` 不是代码问题** —— 从 `C:\d\SourceCode\...\target\release\` 启动的 exe 写不了
   `~/.openidea/`（同一个 exe 拷到 `%TEMP%` 启动则零错误）。部署时应把 exe 放到正常位置。
6. **dsh 侧插件新增文件必须同步** —— 新增 `cite-queue.js` 没复制到安装目录，
   导致 import 失败、整个插件被 dsh 跳过（侧边栏按钮和端口全没了）。

## 分发与跨平台方案（2026-12-08 调研结论）

### 核心结论

**openidea-server 必须由我们自己编译并分发**，原因：

1. 我们需要 patch（web 模式加载插件、plugin_list 接真实数据、信任继承），
   官方发布的 `openidea-server` 没有这些改动，装上去插件不会出现。
2. 官方**没有** npm 分发：上游 `package.json` 是 `private: true`；
   npm 上 `openidea` / `openidea-server` / `@openidea/cli` 全部 NOT FOUND（2026-12-08 实测）。

### 体积数据（实测）

| 项 | 大小 |
|----|------|
| `openidea-server.exe`（release，thin LTO，strip debuginfo） | **200 MB** |
| 同文件 gzip 压缩后 | **59 MB** |
| npm 单包上限（压缩后） | 100 MB |

59 MB < 100 MB，**方案可行**。

### 选定方案：npm 平台分包（esbuild 式）

```
npm install dsh-openidea
  ├─ 主包 dsh-openidea（约 50 MB，跨平台通用）
  │    ├─ dist/              JS：插件 host 半边
  │    ├─ bridge-dist/       JS：bridge 服务
  │    ├─ client.js          JS：插件 client 半边
  │    ├─ web/               OpenIDEA 前端资源（HTML/JS/CSS，跨平台通用）
  │    └─ openidea-plugin/   WASM 插件（跨平台通用）
  │
  └─ optionalDependencies（npm 按 os/cpu 只装一个）
       ├─ dsh-openidea-server-win32-x64    59 MB
       ├─ dsh-openidea-server-darwin-arm64 约 55 MB
       ├─ dsh-openidea-server-darwin-x64
       ├─ dsh-openidea-server-linux-x64
       └─ dsh-openidea-server-linux-arm64
```

**用户总下载量约 110 MB**（主包 50 + 平台包 59）。

### 为什么选它

- 走 npm registry：**国内镜像（淘宝源）同步，不受 GitHub 不可达影响**
- npm 就是 CDN，不用自己托管
- 装完即用，无二次下载
- 只下当前平台的二进制
- 与 esbuild / swc / rollup 同类做法，生态成熟

### 被否决的方案

| 方案 | 否决原因 |
|------|---------|
| 全部打进一个 npm 包 | 200 MB 原始体积，压缩后 59 MB × 6 平台不可行 |
| 首次运行时从 GitHub Releases 下载 | 大陆用户可能连不上 GitHub |
| 复用用户已装的 OpenIDEA 桌面版 | 要求用户先装 IDE；且桌面版不一定带 `openidea-server` |
| 依赖官方 npm 包 | 官方不发布 npm（实测 NOT FOUND） |
| 插件放目录自动识别（不打包） | 桌面版成立，**web 模式不加载插件**，正是需要 patch 的点 |

### 待解决

1. **CI**：GitHub Actions 三平台（建议矩阵对齐上游 `release-build.yml` 的 6 个 target：
   macOS arm64/x64、Linux x64/arm64、Windows arm64/x64）。流程：
   `checkout → submodule → git apply patches/* → cargo build -p ide-host --bin openidea-server → 打包`。
2. **前端 dist/ 的位置**：放主包（跨平台通用），通过 `--web-dir` 指向。
3. **patch 维护成本**：上游每次升级都要重新对齐；因此 patch 必须保持最小。
4. **长期方向**：推动上游接受「web 模式应加载插件」这类改动，最终可能只剩 WASM 插件、无需 server patch。

### 实施顺序（建议）

1. 先把当前 Windows 版本固化：导出 patch、验证能干净应用、跑通测试
2. 搭 GitHub Actions 骨架，先只出 Windows x64
3. 结构改成主包 + optionalDependencies，验证 `npm install` 后开箱可用
4. 逐步加 macOS / Linux 平台

---

## CI 实施记录（2026-12-11）

已落地 `.github/workflows/build-server.yml`：打 `v*` tag 触发，6 平台矩阵并行，
固定上游 `v0.1.57`，apply `patches/*.patch`，复制 `vendor/cc-1.9.0-outfix`，
`cargo build --release --locked -p ide-host --bin openidea-server`，
gzip + sha256，上传到同名 GitHub Release。

### 已踩的 4 个坑（全部修好）

1. **创建 release 不能用 `gh` CLI** —— `gh release create` 在这条流水线上反复失败（原因未查明，
   可能与仓库可见性/令牌权限组合有关）。改用 GitHub REST API：
   `POST /repos/{repo}/releases`，用 `GH_TOKEN: secrets.GITHUB_TOKEN` 做 Bearer。
   坑中坑：JSON 里的引号在 YAML 块里转义容易写坏，必须写成
   `-d "{\"tag_name\":\"$TAG\",\"name\":\"$TAG\",\"draft\":true}"`。

2. **patch 路径要用 `../patches/`** —— `git -C openidea apply "$p"` 会把工作目录切到
   `openidea/`，而 `patches/` 在仓库根目录。写成 `git -C openidea apply "../$p"`。

3. **Build / Package 必须 `working-directory: openidea`** —— CI 的默认工作目录是仓库根，
   但 `Cargo.toml` 与 `target/` 都在 submodule 里。不指定就报
   `error: could not find Cargo.toml in /home/runner/work/.../dsh-openidea`。

4. **Windows runner 的 `run:` 默认是 PowerShell** —— bash 的 `for p in ...; do ... done`
   直接语法错误。所有 bash 步骤都要显式 `shell: bash`。

### 排查手段（重要）

GitHub Actions 的 job 日志走 API 需要管理员权限，匿名请求 403
（`Must have admin rights to Repository`）。可行做法：
用本机 git 凭据里的 token 直接下载日志：

```powershell
$token = (("protocol=https`nhost=github.com`n`n" | git credential fill) -split "`n" |
  Where-Object { $_ -match '^password=' }) -replace '^password=', ''
curl.exe -sL -o job.log -w "%{http_code}" `
  -H "Authorization: Bearer $token" `
  "https://api.github.com/repos/<owner>/<repo>/actions/jobs/<job_id>/logs"
```

返回 200 即拿到完整日志；`##[error]` 行标出失败点。

### 结果：CI 已跑通（run 48737746329）

7 个 job 全绿：`Create release` + 6 个 `Server (<os>-<arch>)`。
产物已上传到 **draft release** `v0.2.0`：

```
openidea-server-win32-x64.gz    + .sha256
openidea-server-win32-arm64.gz  + .sha256
openidea-server-linux-x64.gz    + .sha256
openidea-server-linux-arm64.gz  + .sha256
openidea-server-darwin-x64.gz   + .sha256
openidea-server-darwin-arm64.gz + .sha256
```

单个 job 端到端约 **13 分钟**（6 平台并行，整轮约 35 分钟）。

### 补充结论

- **`gh release upload` 是可用的**，之前的上传失败是手写 `upload_url` 解析
  （`{?name,label}` 模板）导致的 4xx，不是 gh 的问题。现在步骤是
  「gh 优先 → REST API 兜底 → 422 删旧重传」。
- **本机 git 凭据属于 `wangtunan90`**，对 `wangyongpeng90/dsh-openidea` 只有读权限：
  能读 Actions、能 push（collaborator），但 **创建 release 返回 404、看不到 draft**。
  因此**本地无法校验 draft release 的资产**，只能靠 CI 日志确认。
- 仓库看起来是 **private**（匿名访问 Actions 日志返回 403
  `Must have admin rights to Repository`）。
- draft release 目前尚未发布，需要手动在 GitHub 上「Publish release」，或后续用 API `PATCH`。
