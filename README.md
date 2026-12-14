# dsh-openidea

[English](README.en.md) | 简体中文

OpenIDEA 与 DeepSeek Harness (dsh) 的集成插件。在 dsh 会话中一键打开当前工作区的 OpenIDEA，并通过 WebSocket 桥接，让 dsh Agent 与 OpenIDEA 双向通信。

---

## 功能特性

- 右侧面板集成 OpenIDEA：在 dsh 的会话侧边栏中打开 OpenIDEA，工作区自动跟随当前会话的工作目录，切换会话即切换工作区。
- OpenIDEA 界面语言跟随系统语言，不支持的语言自动回退为英文。
- 右键菜单「引用到 dsh」：在 OpenIDEA 的项目树、编辑器或编辑器标签上右键，可将文件路径作为引用插入到当前 dsh 对话的输入框，与 dsh 原生 @ 引用行为一致。
- 自动部署与启动：插件首次启动时自动将 OpenIDEA 服务器可执行文件部署到用户数据目录，确保信任记录和索引缓存正常写入。
- 跨平台支持：Windows、macOS、Linux（x64 与 arm64）。

---

## 安装

通过 npm 安装：

```bash
npm install dsh-openidea
```

安装完成后，在 dsh 中启用该插件即可。首次启用时，插件会自动部署当前平台的 OpenIDEA 服务器可执行文件到 `~/.dsh/openidea-bin/`。

---

## 使用方法

1. 在 dsh 中打开任意会话，确保该会话有明确的工作目录。
2. 在侧边栏找到 OpenIDEA 入口，点击打开。OpenIDEA 会加载当前会话工作区的项目。
3. 切换到另一个会话时，OpenIDEA 会自动切换到新会话的工作区。
4. 在 OpenIDEA 中，右键点击项目树中的文件、编辑器中的代码，或编辑器标签，选择「引用到 dsh」，即可将该文件路径插入到当前 dsh 对话的输入框。

---

## 配置

| 配置项 | 说明 |
| --- | --- |
| `DSH_OPENIDEA_SERVER_EXE` | 环境变量，显式指定 OpenIDEA 服务器可执行文件路径。设置后优先使用该路径。 |
| `~/.dsh/openidea-bin/` | OpenIDEA 服务器的默认部署位置。插件会自动将可执行文件部署到此处。 |

---

## 系统要求

- Node.js 20 及以上
- dsh（DeepSeek Harness）
- OpenIDEA 服务器可执行文件（首次启用时自动部署）

---

## 致谢

非常非常感谢 OpenIDEA 项目。本插件的实现深度依赖 OpenIDEA 的 Web 模式与插件系统，正是 OpenIDEA 提供了强大的 IDE 内核与可扩展架构，才使得将 OpenIDEA 集成进 dsh 成为可能。

OpenIDEA 项目地址：<https://github.com/l0ng-ai/openidea>

---

## 社区

加入我们的交流群，获取帮助、反馈问题、分享使用经验。

**QQ 群**

![QQ 群](../docs/assets/qq-group.jpg)

**微信群**

![微信群](../docs/assets/wechat-group.jpg)

---

## 许可证

本项目基于 GNU Affero 通用公共许可证 v3.0（AGPL-3.0）发布。

详见 [LICENSE](dsh-plugin/LICENSE) 文件。
