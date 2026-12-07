# OpenIDEA 跟随系统语言

- **ID**: `261207-l4m8x2`
- **分支**: `feat/261207-l4m8x2-openidea-system-locale`
- **状态**: ✅ 已完成
- **创建日期**: 2026-12-07
- **负责人**: wangyongpeng90

## 背景

右侧面板里的 OpenIDEA 打开后永远是**英文**，即使系统是中文。

### 根因

OpenIDEA 的 UI 语言来自全局设置 `appearance.locale`：

- `crates/ide-core/src/settings.rs` 的 `AppearanceSettings::default()` 把 `locale` 写死成 `"en"`。
- 桌面版（`src-tauri/src/state.rs`）启动时会调用 `ide_workspace::settings::initialize_global_locale`：配置文件还不存在时，用 `system_ui_language()` 探测系统语言并写进 `config/settings.toml`。
- 但 **`openidea-server --web`（也就是我们 iframe 用的那个服务）完全没有这一步**，它直接读 `SettingsStore`，读不到就是默认的 `en`。

所以桌面版能跟随系统语言，而我们嵌入的 web 版不能。

## 目标

- [x] 首次打开时，OpenIDEA 的 UI 语言跟随操作系统语言（中文系统 → 中文界面）
- [x] 系统语言不受支持时回退英文（如 `ja-JP`、`de-DE`）
- [x] 用户已在 IDE 里手动选过语言时，**绝不覆盖**
- [x] 遵循 OpenIDEA 自己的语言映射规则（`zh-Hant-HK` → `zh-TW` 等）
- [x] 不修改 OpenIDEA 上游源码

## 非目标

- 不做 IDE 内的语言切换界面（OpenIDEA 自带 Settings › 语言，用户仍可自己改）
- 不跟随 dsh 自己的界面语言（两者是独立的设置体系）
- 不翻译任何新增文案

## 技术方案

### 架构设计

```
插件启动
   └─ applySystemLocale()            ← dsh-plugin/src/locale.ts
        ├─ detectSystemLanguage()   LC_ALL/LC_MESSAGES/LANG → Intl 区域 → LANGUAGE
        ├─ uiLocaleFor()            与上游 ui_locale_for 同规则映射到 10 种语言
        └─ 写 ~/.openidea/config/settings.toml 的 [appearance] locale
                 │
                 ▼  （必须在 openidea-server 启动之前）
          openidea-server --web 读取 SettingsStore → 前端 setLocale()
```

关键约束：

- **时机**：必须在 `serverManager.start()` 之前完成写入，否则服务已经用旧的默认值起来了。
- **不覆盖**：文件里已有非空 `[appearance] locale` 就直接跳过（`already-set`）。
- **编码**：写文件不带 BOM —— TOML 解析器遇到 BOM 会把整层设置当无效丢掉（实测踩过：PowerShell 的 `Set-Content -Encoding utf8` 会写 BOM，导致设置完全不生效）。
- **最小编辑**：只动 `[appearance]` 表里的 `locale` 一行，其余内容和用户注释原样保留。

### 关键文件

| 文件 | 作用 |
|------|------|
| `dsh-plugin/src/locale.ts` | 语言探测、映射、设置文件读写（唯一新增模块） |
| `dsh-plugin/src/index.ts` | 在拉起 server 之前调用 `applySystemLocale()` |
| `dsh-plugin/tests/locale.test.mjs` | 9 个单元测试（映射 / 解析 / 编辑 / 播种 / 不覆盖 / 无 BOM） |

### 接口/协议

不改任何上游接口，只写 OpenIDEA 本来就认的全局设置：

```toml
[appearance]
locale = "zh"     # en | zh | zh-TW | ko | fr | pl | pt | es | tr | ru
```

## 实施步骤

- [x] 定位根因：`AppearanceSettings::default()` 写死 `en`，web 服务不跑 `initialize_global_locale`
- [x] 手工验证设置确实生效：`settings_set(scope:'global', key:'appearance.locale', value:'"zh"')` → 界面立即变中文
- [x] 新增 `src/locale.ts`：探测、映射、最小化 TOML 编辑、无 BOM 写入
- [x] 接入 `src/index.ts`，在 `serverManager.start()` 之前执行
- [x] 9 个单元测试全绿
- [x] 真机验证：删掉设置文件 → 跑播种 → 重启 server → iframe `lang=zh-CN`、`locale=zh`、界面显示「项目」
- [x] 真机验证不覆盖：预设 `locale = "ko"` → 再跑播种 → 仍是 `ko`，注释和 `theme` 原样保留

## 验证方式

```bash
# 单元测试
cd dsh-plugin && npx tsc -p tsconfig.json && node --test tests/locale.test.mjs
```

实测输出（9/9 通过）：

```
✔ uiLocaleFor 与上游 ui_locale_for 同规则
✔ readConfiguredLocale 只认 [appearance] 表里的 locale
✔ withLocale 在空内容上建 [appearance] 表
✔ withLocale 保留其他内容与注释
✔ withLocale 覆盖已有 locale 但不重复
✔ withLocale 插进已有 [appearance] 表
✔ applySystemLocale 在文件不存在时按系统语言播种
✔ applySystemLocale 不覆盖用户已选的语言
✔ applySystemLocale 遵从 OPENIDEA_SERVER_HOME 之类的覆盖路径
```

语言映射实测：

```
zh-CN        -> zh
zh-TW        -> zh-TW
zh-Hant-HK   -> zh-TW
fr-CA        -> fr
ja-JP        -> en
de-DE        -> en
tr-TR        -> tr
```

真机（本机系统 `zh-CN`）：iframe `document.documentElement.lang = "zh-CN"`、`settings_get().appearance.locale = "zh"`、界面文案 `Project` → `项目`。

## 风险与决策记录

| 日期 | 决策/风险 | 说明 |
|------|-----------|------|
| 2026-12-07 | 写设置文件而不是打补丁改上游 | 上游的 `initialize_global_locale` 本就是干这个的，只是 web 入口没调用；我们要的东西上游全都支持，改上游没有收益 |
| 2026-12-07 | 只在「没有 locale」时写 | 用户手动选过的语言是更强的意图；每次启动都按系统语言覆盖会把用户的设置冲掉 |
| 2026-12-07 | 写 BOM 会让设置完全失效 | 实测：带 BOM 的 settings.toml 被 TOML 解析器整层丢弃，界面仍为英文；Node 的 `writeFileSync(..., 'utf8')` 不写 BOM |
| 2026-12-07 | 系统语言改了不会自动跟随 | 已经写过一次之后文件里就有值了，按「不覆盖」规则不再改；用户想换在 IDE 设置里改，或删掉该行后重启 dsh 重新探测 |

## 附录

- 上游默认值：`openidea/crates/ide-core/src/settings.rs`（`AppearanceSettings::default`）
- 上游映射规则：`openidea/crates/ide-workspace/src/settings.rs`（`ui_locale_for` / `UI_LOCALES`）
- 上游前端语言表：`openidea/src/platform/i18n.ts`（`LOCALES`）
- 桌面版播种入口：`openidea/src-tauri/src/state.rs:90`（web 服务没有这一步）
