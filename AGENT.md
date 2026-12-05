C:\d\SourceCode\2027\dsh-openidea/AGENT.md 读完了，共 196 行，给你看看：

1: # AGENT.md — dsh-openidea AI 上下文入口
2: 
3: > 本文件供 AI Agent（含 Claude Code / Cursor / Cuckoo / DSH 等）在开工前阅读。
4: > **做任何改动前先读它。**
5: > 本文件与 `.cuckoo/CUCKOO.md` 内容一致，是 AI 的"项目全貌 + 建档方案"入口。
6: 
7: ## 一、这是什么
8: 
9: **dsh-openidea** 是将 [OpenIDEA](https://github.com/l0ng-ai/openidea) 深度集成到 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness) 的开源插件项目。
10: 
11: - 用户在 dsh 的"开始"面板点卡片即可打开 OpenIDEA，并自动带上当前会话的工作目录
12: - 双向通信：dsh agent ⇄ OpenIDEA IDE（通过 WebSocket bridge）
13: - OpenIDEA 中右键文件/目录可以直接在 dsh 对话框插入 `@文件引用`
14: - 追随 OpenIDEA 上游升级，通过 **submodule + patch** 机制维护
15: 
16: ## 二、技术栈
17: 
18: | 项 | 说明 |
19: |---|---|
20: | 运行时 | Node.js（本机 v26.x）|
21: | 语言 | TypeScript（strict）|
22: | 模块 | 纯 ESM（`"type": "module"`）|
23: | 包管理 | pnpm（workspace）|
24: | 通信协议 | WebSocket + JSON-RPC 风格 |
25: | 集成方式 | Submodule + Patch |
26: | OpenIDEA 版本 | v0.1.57 (tag) |
27: 
28: ## 三、目录结构
29: 
30: ```
31: dsh-openidea/
32: ├── openidea/           # OpenIDEA 官方源码（git submodule，不改）
33: ├── patches/            # 对 openidea 的定制补丁（可版本化）
34: ├── bridge/             # WebSocket bridge 服务（已完成）
35: │   ├── src/
36: │   │   ├── index.ts
37: │   │   ├── server.ts
38: │   │   └── protocol.ts
39: │   └── tests/
40: ├── dsh-plugin/         # dsh 插件（进行中）
41: ├── scripts/            # 工具脚本（建档、升级、打补丁等）
42: ├── docs/               # 项目文档
43: │   ├── requirements/   # ★ 需求档案（本文重点）
44: │   └── ...
45: ├── .cuckoo/CUCKOO.md   # 本文件（Cuckoo 约定）
46: ├── AGENT.md            # AI 上下文入口（根目录，与本文件同内容）
47: └── package.json
48: ```
49: 
50: ## 四、依赖方向（铁律）
51: 
52: ```
53: openidea/        独立（不依赖本项目其它代码）
54: patches/         独立（只应用在 openidea 上）
55: bridge/          独立（Node.js 服务，不依赖 dsh/openidea 代码）
56: dsh-plugin/      依赖 bridge（通过 WebSocket），依赖 openidea（spawn 子进程）
57: scripts/         独立（结账、打包、升级）
58: ```
59: 
60: - **不要**让 bridge 直接 import dsh-plugin 或 openidea
61: - **不要**让 dsh-plugin 直接改 openidea 源码（用 patch）
62: - 补丁维护在 `patches/`，通过 `scripts/apply-patches.mjs` 应用
63: 
64: ## 五、开工前：先读文档
65: 
66: 1. 读 `docs/architecture.md`（如有）
67: 2. 读 `docs/requirements/INDEX.md` 了解已有需求
68: 3. 若任务有对应需求档案（`docs/requirements/<id>-<slug>.md`），**完整读它并逐项执行**
69: 
70: ## 六、常见任务
71: 
72: | 任务 | 关键点 |
73: |---|---|
74: | **加桥接能力** | 在 `bridge/src/protocol.ts` 加 method 常量，在 `server.ts` 加转发/处理 |
75: | **改 OpenIDEA** | 改 `openidea/` → `git diff > patches/xxx.patch` → `git checkout openidea/`（保持 submodule 干净） |
76: | **加 dsh 工具** | 新建 `dsh-plugin/src/tools/xxx.ts` 并注册到插件入口 |
77: | **改通信协议** | 同步改 `bridge/src/protocol.ts` + `dsh-plugin` 和 `openidea` 端的对应代码 |
78: 
79: ## 七、构建与验证
80: 
81: ```bash
82: # 安装依赖
83: pnpm install
84: 
85: # Bridge 开发
86: cd bridge && pnpm dev         # 启动 bridge server（端口 3081）
87: cd bridge && pnpm build       # 构建
88: cd bridge && node tests/test-dual.mjs   # 双客户端互通测试
89: 
90: # 全项目
91: pnpm build                    # 构建全部
92: 
93: # 推送前必做
94: pnpm build && node scripts/apply-patches.mjs
95: ```
96: 
97: **提交前必做**：typecheck + 单元测试 + 补丁可应用，**全绿**。
98: **改了 IPC / 协议 / 桥接行为 → 必须实际跑一次 `bridge/tests/test-dual.mjs` 验证。**
99: 
100: ## 八、★ 建档方案（需求档案规范）
101: 
102: ### 触发时机
103: 
104: - **新功能** / **行为变更** / **多文件改动** → **必须建档 + 建分支**
105: - 小改动（单文件单行、纯文案、纯注释）→ 免档案，直接改
106: - 修复 bug：如涉及行为变更或超过 2 个文件 → 建档；否则免档
107: 
108: ### 文件与分支命名
109: 
110: - **文件路径**：`docs/requirements/<id>-<slug>.md`
111: - **分支名**：`<type>/<id>-<slug>`
112: - `<id>` = `<YYMMDD>-<6位小写字母数字>`，例如 `251205-a1b2c3`
113: - `<slug>` = 简短英文标识（小写、数字、连字符），例如 `bridge-server`、`openidea-launcher`
114: - `<type>` = `feat` / `fix` / `refactor` / `docs` / `chore`
115: - 完整示例：`feat/251205-a1b2c3-bridge-server`
116: 
117: ### 一键创建
118: 
119: ```bash
120: node scripts/new-requirement.mjs <slug> "<Title>" [type]
121: # 例：node scripts/new-requirement.mjs openidea-launcher "OpenIDEA 启动器" feat
122: ```
123: 
124: 该脚本会自动：
125: 1. 生成 `<id>` 并拷贝 `TEMPLATE.md` 到新档案
126: 2. 创建并切换到 `<type>/<id>-<slug>` 分支
127: 3. 更新 `INDEX.md`
128: 
129: ### 手工创建（没有脚本时的备选）
130: 
131: 1. 复制 `docs/requirements/TEMPLATE.md` 到 `docs/requirements/<id>-<slug>.md`
132: 2. 填写 ID、分支、状态、目标、步骤等
133: 3. 切分支：`git checkout -b feat/<id>-<slug>`
134: 4. 更新索引：`node scripts/update-index.mjs`
135: 
136: ### 档案内容要求
137: 
138: 档案必须包含以下章节（模板已覆盖，勿删）：
139: 
140: - **背景**：为什么需要这个需求
141: - **目标**：可验证的目标列表
142: - **非目标**：明确不做什么，防止范围蔓延
143: - **技术方案**：架构、关键文件、接口/协议
144: - **实施步骤**：可勾选的 checklist
145: - **验证方式**：怎么证明做完了
146: - **风险与决策记录**：边做边追加
147: 
148: ### 收尾纪律
149: 
150: - 每完成一步，勾选 checklist 并 **提交一次**
151: - 完成时更新状态为 ✅，并在 "决策记录" 里追加总结
152: - **不许默默少做**：不做的项必须在档案里写明原因
153: 
154: ## 九、任务纪律（硬要求）
155: 
156: - **逐项完成**：档案列了 checklist，**每项都做，不许跳**
157: - **用 todoWrite 跟踪**：多步任务先列 todo，做一项勾一项
158: - **做不了就明说**：无法完成的项，**立即说明原因**，不许默默跳过
159: - **边做边验**：每完成一项，立即 typecheck + 测试，全绿再继续
160: - **收尾必须交付报告**：做了什么 / 没做什么（及原因） / 验证结果 / 后续建议
161: 
162: ## 十、OpenIDEA 升级流程（关键）
163: 
164: 因为 OpenIDEA 是 submodule，我们的改动都在 `patches/`：
165: 
166: ```bash
167: # 1. 拉取新版本
168: cd openidea && git fetch --tags && git checkout <new-tag>
169: 
170: # 2. 回到根目录，更新 submodule 指针
171: cd .. && git add openidea
172: 
173: # 3. 尝试应用补丁
174: node scripts/apply-patches.mjs
175: 
176: # 4. 有冲突的话，手动解决，然后重新生成补丁
177: cd openidea && git diff > ../patches/xxx.patch && git checkout .
178: 
179: # 5. 测试
180: pnpm build && node bridge/tests/test-dual.mjs
181: 
182: # 6. 提交
183: git add . && git commit -m "chore: upgrade openidea to <new-tag>"
184: ```
185: 
186: **补丁准则**：
187: - 只对必要文件打补丁，越小越好
188: - 新补丁前先 review 上游是否已经加入同样功能（可能可以删补丁）
189: - 每个补丁文件顶部注释说明用途和对应的 issue/需求 ID
190: 
191: ## 十一、其它
192: 
193: - 有疑问先问，别猜
194: - 相关文档：`docs/architecture.md`、`docs/requirements/INDEX.md`、`bridge/README.md`
195: - 上游参考：https://github.com/l0ng-ai/openidea  /  https://github.com/deepseek-ai/deepseek-harness
196: 

(全文 196 行都在这儿了)


## 📌 安全提交流程（重要！）

**永远不要用 `git add -A`**，因为 node_modules 里 pnpm 的 symlink 可能骗过 .gitignore。

正确做法：
```bash
# 1. 明确列出要提交的文件
git add file1 file2 dir1/

# 2. 用安全提交脚本（自动检查）
node scripts/safe-commit.mjs "feat: 描述" "多行 body"

# 或者手动：
git diff --cached --name-only | findstr "node_modules"
# 如果输出任何内容 → 立刻 git reset，重新精确 add
```
