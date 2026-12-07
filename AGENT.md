# AGENT.md — dsh-openidea AI 上下文入口

> 本文件供 AI Agent（含 Claude Code / Cursor / Cuckoo / DSH 等）在开工前阅读。
> **做任何改动前先读它。**
> 本文件与 `.cuckoo/CUCKOO.md` 内容一致，是 AI 的"项目全貌 + 建档方案"入口。

## 一、这是什么

**dsh-openidea** 是将 [OpenIDEA](https://github.com/l0ng-ai/openidea) 深度集成到 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness) 的开源插件项目。

- 用户在 dsh 的"开始"面板点卡片即可打开 OpenIDEA，并自动带上当前会话的工作目录
- 双向通信：dsh agent ⇄ OpenIDEA IDE（通过 WebSocket bridge）
- OpenIDEA 中右键文件/目录可以直接在 dsh 对话框插入 `@文件引用`
- 追随 OpenIDEA 上游升级，通过 **submodule + patch** 机制维护

## 二、技术栈

| 项 | 说明 |
|---|---|
| 运行时 | Node.js（本机 v26.x）|
| 语言 | TypeScript（strict）|
| 模块 | 纯 ESM（`"type": "module"`）|
| 包管理 | pnpm（workspace）|
| 通信协议 | WebSocket + JSON-RPC 风格 |
| 集成方式 | Submodule + Patch |
| OpenIDEA 版本 | v0.1.57 (tag) |

## 三、目录结构

```
dsh-openidea/
├── openidea/           # OpenIDEA 官方源码（git submodule，不改）
├── patches/            # 对 openidea 的定制补丁（可版本化）
├── bridge/             # WebSocket bridge 服务（已完成）
│   ├── src/
│   │   ├── index.ts
│   │   ├── server.ts
│   │   └── protocol.ts
│   └── tests/
├── dsh-plugin/         # dsh 插件（进行中）
├── scripts/            # 工具脚本（建档、升级、打补丁等）
├── docs/               # 项目文档
│   ├── requirements/   # ★ 需求档案（本文重点）
│   └── ...
├── .cuckoo/CUCKOO.md   # 本文件（Cuckoo 约定）
├── AGENT.md            # AI 上下文入口（根目录，与本文件同内容）
└── package.json
```

## 四、依赖方向（铁律）

```
openidea/        独立（不依赖本项目其它代码）
patches/         独立（只应用在 openidea 上）
bridge/          独立（Node.js 服务，不依赖 dsh/openidea 代码）
dsh-plugin/      依赖 bridge（通过 WebSocket），依赖 openidea（spawn 子进程）
scripts/         独立（结账、打包、升级）
```

- **不要**让 bridge 直接 import dsh-plugin 或 openidea
- **不要**让 dsh-plugin 直接改 openidea 源码（用 patch）
- 补丁维护在 `patches/`，通过 `scripts/apply-patches.mjs` 应用

## 五、开工前：先读文档

1. 读 `docs/architecture.md`（如有）
2. 读 `docs/requirements/INDEX.md` 了解已有需求
3. 若任务有对应需求档案（`docs/requirements/<id>-<slug>.md`），**完整读它并逐项执行**

## 六、常见任务

| 任务 | 关键点 |
|---|---|
| **加桥接能力** | 在 `bridge/src/protocol.ts` 加 method 常量，在 `server.ts` 加转发/处理 |
| **改 OpenIDEA** | 改 `openidea/` → `git diff > patches/xxx.patch` → `git checkout openidea/`（保持 submodule 干净） |
| **加 dsh 工具** | 新建 `dsh-plugin/src/tools/xxx.ts` 并注册到插件入口 |
| **改通信协议** | 同步改 `bridge/src/protocol.ts` + `dsh-plugin` 和 `openidea` 端的对应代码 |

## 七、构建与验证

```bash
# 安装依赖
pnpm install

# Bridge 开发
cd bridge && pnpm dev         # 启动 bridge server（端口 3081）
cd bridge && pnpm build       # 构建
cd bridge && node tests/test-dual.mjs   # 双客户端互通测试

# 全项目
pnpm build                    # 构建全部

# 推送前必做
pnpm build && node scripts/apply-patches.mjs
```

**提交前必做**：typecheck + 单元测试 + 补丁可应用，**全绿**。
**改了 IPC / 协议 / 桥接行为 → 必须实际跑一次 `bridge/tests/test-dual.mjs` 验证。**

## 八、★ 建档方案（需求档案规范）

### 触发时机

- **新功能** / **行为变更** / **多文件改动** → **必须建档 + 建分支**
- 小改动（单文件单行、纯文案、纯注释）→ 免档案，直接改
- 修复 bug：如涉及行为变更或超过 2 个文件 → 建档；否则免档

### 文件与分支命名

- **文件路径**：`docs/requirements/<id>-<slug>.md`
- **分支名**：`<type>/<id>-<slug>`
- `<id>` = `<YYMMDD>-<6位小写字母数字>`，例如 `251205-a1b2c3`
- `<slug>` = 简短英文标识（小写、数字、连字符），例如 `bridge-server`、`openidea-launcher`
- `<type>` = `feat` / `fix` / `refactor` / `docs` / `chore`
- 完整示例：`feat/251205-a1b2c3-bridge-server`

### 一键创建

```bash
node scripts/new-requirement.mjs <slug> "<Title>" [type]
# 例：node scripts/new-requirement.mjs openidea-launcher "OpenIDEA 启动器" feat
```

该脚本会自动：
1. 生成 `<id>` 并拷贝 `TEMPLATE.md` 到新档案
2. 创建并切换到 `<type>/<id>-<slug>` 分支
3. 更新 `INDEX.md`

### 手工创建（没有脚本时的备选）

1. 复制 `docs/requirements/TEMPLATE.md` 到 `docs/requirements/<id>-<slug>.md`
2. 填写 ID、分支、状态、目标、步骤等
3. 切分支：`git checkout -b feat/<id>-<slug>`
4. 更新索引：`node scripts/update-index.mjs`

### 档案内容要求

档案必须包含以下章节（模板已覆盖，勿删）：

- **背景**：为什么需要这个需求
- **目标**：可验证的目标列表
- **非目标**：明确不做什么，防止范围蔓延
- **技术方案**：架构、关键文件、接口/协议
- **实施步骤**：可勾选的 checklist
- **验证方式**：怎么证明做完了
- **风险与决策记录**：边做边追加

### ★ 代码注释必须标明档案

**凡是需求档案涉及的代码，关键位置必须写明档案 ID**，让后来的人（和 AI）从代码能追溯回决策。

格式统一为：

```ts
// [<id>] <一句话说明这段代码为什么这样写 / 它属于哪个需求>
```

例：

```ts
// [261207-6jwc4v] 连接不随项目关闭而断，所以整个 IDE 进程只用一条 WebSocket。
const socket = await connect(BRIDGE_URL)

// [261207-6jwc4v] 插到草稿末尾而不是光标处：用户此时焦点在 IDE 里，
// dsh 输入框的光标是陈旧值，按光标插会插到用户没注意的地方。
insertAtEnd(reference)
```

要求：

- **标在"为什么"，不是"是什么"** —— 代码已经说明做了什么，注释要说清决策背景与档案里的哪一条对应
- **文件头**：新建文件在顶部注释里写明所属档案 ID
- **跨模块接口**：协议常量、消息定义、patch 文件顶部，必须标 ID
- **补丁文件**：`patches/*.patch` 顶部注释写明用途和对应档案 ID（本文档第十节已有此要求）
- 改代码时若行为变了，**同步更新注释里的档案 ID**

### 收尾纪律

- 每完成一步，勾选 checklist 并 **提交一次**
- 完成时更新状态为 ✅，并在 "决策记录" 里追加总结
- **不许默默少做**：不做的项必须在档案里写明原因

## 九、任务纪律（硬要求）

- **逐项完成**：档案列了 checklist，**每项都做，不许跳**
- **用 todoWrite 跟踪**：多步任务先列 todo，做一项勾一项
- **做不了就明说**：无法完成的项，**立即说明原因**，不许默默跳过
- **边做边验**：每完成一项，立即 typecheck + 测试，全绿再继续
- **收尾必须交付报告**：做了什么 / 没做什么（及原因） / 验证结果 / 后续建议

## 十、OpenIDEA 升级流程（关键）

因为 OpenIDEA 是 submodule，我们的改动都在 `patches/`：

```bash
# 1. 拉取新版本
cd openidea && git fetch --tags && git checkout <new-tag>

# 2. 回到根目录，更新 submodule 指针
cd .. && git add openidea

# 3. 尝试应用补丁
node scripts/apply-patches.mjs

# 4. 有冲突的话，手动解决，然后重新生成补丁
cd openidea && git diff > ../patches/xxx.patch && git checkout .

# 5. 测试
pnpm build && node bridge/tests/test-dual.mjs

# 6. 提交
git add . && git commit -m "chore: upgrade openidea to <new-tag>"
```

**补丁准则**：
- 只对必要文件打补丁，越小越好
- 新补丁前先 review 上游是否已经加入同样功能（可能可以删补丁）
- 每个补丁文件顶部注释说明用途和对应的 issue/需求 ID

## 十一、其它

- 有疑问先问，别猜
- 相关文档：`docs/architecture.md`、`docs/requirements/INDEX.md`、`bridge/README.md`
- 上游参考：https://github.com/l0ng-ai/openidea  /  https://github.com/deepseek-ai/deepseek-harness


## 安全提交流程（重要）

永远不要用 git add -A，因为 node_modules 里 pnpm 的 symlink 可能骗过 .gitignore。

正确做法：

    # 1. 精确列出要提交的文件
    git add file1 file2 dir1/

    # 2. 用安全提交脚本（自动检查）
    node scripts/safe-commit.mjs feat:描述

    # 3. 手动检查
    git diff --cached --name-only | findstr node_modules
    # 如果输出内容 → git reset 后重新精确 add

### read() + write() 反模式警告

read() 返回带行号前缀的 UI 文本，不是文件原文。

绝不能把 read() 结果直接传给 write()，否则会把行号前缀写回文件造成污染。

正确做法：用 pwsh 读原文 [IO.File]::ReadAllText(path)。
