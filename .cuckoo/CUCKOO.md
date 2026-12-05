C:\d\SourceCode\2027\dsh-openidea/.cuckoo/CUCKOO.md（总共 195 行），内容如下：

1: ## Cuckoo Code — dsh-openidea 项目说明
2: 
3: > 本文件在初始化项目时随系统提示词发送给 AI。**做任何改动前先读它。**
4: > 本文件与根目录 `AGENT.md` 内容一致，是 AI 的"项目全貌 + 建档方案"入口。
5: 
6: ## 一、这是什么
7: 
8: **dsh-openidea** 是将 [OpenIDEA](https://github.com/l0ng-ai/openidea) 深度集成到 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness) 的开源插件项目。
9: 
10: - 用户在 dsh 的"开始"面板点卡片即可打开 OpenIDEA，并自动带上当前会话的工作目录
11: - 双向通信：dsh agent ⇄ OpenIDEA IDE（通过 WebSocket bridge）
12: - OpenIDEA 中右键文件/目录可以直接在 dsh 对话框插入 `@文件引用`
13: - 追随 OpenIDEA 上游升级，通过 **submodule + patch** 机制维护
14: 
15: ## 二、技术栈
16: 
17: | 项 | 说明 |
18: |---|---|
19: | 运行时 | Node.js（本机 v26.x）|
20: | 语言 | TypeScript（strict）|
21: | 模块 | 纯 ESM（`"type": "module"`）|
22: | 包管理 | pnpm（workspace）|
23: | 通信协议 | WebSocket + JSON-RPC 风格 |
24: | 集成方式 | Submodule + Patch |
25: | OpenIDEA 版本 | v0.1.57 (tag) |
26: 
27: ## 三、目录结构
28: 
29: ```
30: dsh-openidea/
31: ├── openidea/           # OpenIDEA 官方源码（git submodule，不改）
32: ├── patches/            # 对 openidea 的定制补丁（可版本化）
33: ├── bridge/             # WebSocket bridge 服务（已完成）
34: │   ├── src/
35: │   │   ├── index.ts
36: │   │   ├── server.ts
37: │   │   └── protocol.ts
38: │   └── tests/
39: ├── dsh-plugin/         # dsh 插件（进行中）
40: ├── scripts/            # 工具脚本（建档、升级、打补丁等）
41: ├── docs/               # 项目文档
42: │   ├── requirements/   # ★ 需求档案（本文重点）
43: │   └── ...
44: ├── .cuckoo/CUCKOO.md   # 本文件（Cuckoo 约定）
45: ├── AGENT.md            # AI 上下文入口（根目录，与本文件同内容）
46: └── package.json
47: ```
48: 
49: ## 四、依赖方向（铁律）
50: 
51: ```
52: openidea/        独立（不依赖本项目其它代码）
53: patches/         独立（只应用在 openidea 上）
54: bridge/          独立（Node.js 服务，不依赖 dsh/openidea 代码）
55: dsh-plugin/      依赖 bridge（通过 WebSocket），依赖 openidea（spawn 子进程）
56: scripts/         独立（结账、打包、升级）
57: ```
58: 
59: - **不要**让 bridge 直接 import dsh-plugin 或 openidea
60: - **不要**让 dsh-plugin 直接改 openidea 源码（用 patch）
61: - 补丁维护在 `patches/`，通过 `scripts/apply-patches.mjs` 应用
62: 
63: ## 五、开工前：先读文档
64: 
65: 1. 读 `docs/architecture.md`（如有）
66: 2. 读 `docs/requirements/INDEX.md` 了解已有需求
67: 3. 若任务有对应需求档案（`docs/requirements/<id>-<slug>.md`），**完整读它并逐项执行**
68: 
69: ## 六、常见任务
70: 
71: | 任务 | 关键点 |
72: |---|---|
73: | **加桥接能力** | 在 `bridge/src/protocol.ts` 加 method 常量，在 `server.ts` 加转发/处理 |
74: | **改 OpenIDEA** | 改 `openidea/` → `git diff > patches/xxx.patch` → `git checkout openidea/`（保持 submodule 干净） |
75: | **加 dsh 工具** | 新建 `dsh-plugin/src/tools/xxx.ts` 并注册到插件入口 |
76: | **改通信协议** | 同步改 `bridge/src/protocol.ts` + `dsh-plugin` 和 `openidea` 端的对应代码 |
77: 
78: ## 七、构建与验证
79: 
80: ```bash
81: # 安装依赖
82: pnpm install
83: 
84: # Bridge 开发
85: cd bridge && pnpm dev         # 启动 bridge server（端口 3081）
86: cd bridge && pnpm build       # 构建
87: cd bridge && node tests/test-dual.mjs   # 双客户端互通测试
88: 
89: # 全项目
90: pnpm build                    # 构建全部
91: 
92: # 推送前必做
93: pnpm build && node scripts/apply-patches.mjs
94: ```
95: 
96: **提交前必做**：typecheck + 单元测试 + 补丁可应用，**全绿**。
97: **改了 IPC / 协议 / 桥接行为 → 必须实际跑一次 `bridge/tests/test-dual.mjs` 验证。**
98: 
99: ## 八、★ 建档方案（需求档案规范）
100: 
101: ### 触发时机
102: 
103: - **新功能** / **行为变更** / **多文件改动** → **必须建档 + 建分支**
104: - 小改动（单文件单行、纯文案、纯注释）→ 免档案，直接改
105: - 修复 bug：如涉及行为变更或超过 2 个文件 → 建档；否则免档
106: 
107: ### 文件与分支命名
108: 
109: - **文件路径**：`docs/requirements/<id>-<slug>.md`
110: - **分支名**：`<type>/<id>-<slug>`
111: - `<id>` = `<YYMMDD>-<6位小写字母数字>`，例如 `251205-a1b2c3`
112: - `<slug>` = 简短英文标识（小写、数字、连字符），例如 `bridge-server`、`openidea-launcher`
113: - `<type>` = `feat` / `fix` / `refactor` / `docs` / `chore`
114: - 完整示例：`feat/251205-a1b2c3-bridge-server`
115: 
116: ### 一键创建
117: 
118: ```bash
119: node scripts/new-requirement.mjs <slug> "<Title>" [type]
120: # 例：node scripts/new-requirement.mjs openidea-launcher "OpenIDEA 启动器" feat
121: ```
122: 
123: 该脚本会自动：
124: 1. 生成 `<id>` 并拷贝 `TEMPLATE.md` 到新档案
125: 2. 创建并切换到 `<type>/<id>-<slug>` 分支
126: 3. 更新 `INDEX.md`
127: 
128: ### 手工创建（没有脚本时的备选）
129: 
130: 1. 复制 `docs/requirements/TEMPLATE.md` 到 `docs/requirements/<id>-<slug>.md`
131: 2. 填写 ID、分支、状态、目标、步骤等
132: 3. 切分支：`git checkout -b feat/<id>-<slug>`
133: 4. 更新索引：`node scripts/update-index.mjs`
134: 
135: ### 档案内容要求
136: 
137: 档案必须包含以下章节（模板已覆盖，勿删）：
138: 
139: - **背景**：为什么需要这个需求
140: - **目标**：可验证的目标列表
141: - **非目标**：明确不做什么，防止范围蔓延
142: - **技术方案**：架构、关键文件、接口/协议
143: - **实施步骤**：可勾选的 checklist
144: - **验证方式**：怎么证明做完了
145: - **风险与决策记录**：边做边追加
146: 
147: ### 收尾纪律
148: 
149: - 每完成一步，勾选 checklist 并 **提交一次**
150: - 完成时更新状态为 ✅，并在 "决策记录" 里追加总结
151: - **不许默默少做**：不做的项必须在档案里写明原因
152: 
153: ## 九、任务纪律（硬要求）
154: 
155: - **逐项完成**：档案列了 checklist，**每项都做，不许跳**
156: - **用 todoWrite 跟踪**：多步任务先列 todo，做一项勾一项
157: - **做不了就明说**：无法完成的项，**立即说明原因**，不许默默跳过
158: - **边做边验**：每完成一项，立即 typecheck + 测试，全绿再继续
159: - **收尾必须交付报告**：做了什么 / 没做什么（及原因） / 验证结果 / 后续建议
160: 
161: ## 十、OpenIDEA 升级流程（关键）
162: 
163: 因为 OpenIDEA 是 submodule，我们的改动都在 `patches/`：
164: 
165: ```bash
166: # 1. 拉取新版本
167: cd openidea && git fetch --tags && git checkout <new-tag>
168: 
169: # 2. 回到根目录，更新 submodule 指针
170: cd .. && git add openidea
171: 
172: # 3. 尝试应用补丁
173: node scripts/apply-patches.mjs
174: 
175: # 4. 有冲突的话，手动解决，然后重新生成补丁
176: cd openidea && git diff > ../patches/xxx.patch && git checkout .
177: 
178: # 5. 测试
179: pnpm build && node bridge/tests/test-dual.mjs
180: 
181: # 6. 提交
182: git add . && git commit -m "chore: upgrade openidea to <new-tag>"
183: ```
184: 
185: **补丁准则**：
186: - 只对必要文件打补丁，越小越好
187: - 新补丁前先 review 上游是否已经加入同样功能（可能可以删补丁）
188: - 每个补丁文件顶部注释说明用途和对应的 issue/需求 ID
189: 
190: ## 十一、其它
191: 
192: - 有疑问先问，别猜
193: - 相关文档：`docs/architecture.md`、`docs/requirements/INDEX.md`、`bridge/README.md`
194: - 上游参考：https://github.com/l0ng-ai/openidea  /  https://github.com/deepseek-ai/deepseek-harness
195: 

(没有更多了，全 195 行)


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
