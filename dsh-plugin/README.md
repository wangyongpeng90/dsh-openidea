# dsh-openidea

OpenIDEA 与 DeepSeek Harness (dsh) 的集成插件。在 dsh 会话中一键打开当前工作区的 OpenIDEA，并通过 WebSocket 桥接，让 dsh Agent 与 OpenIDEA 双向通信。

OpenIDEA Integration Plugin for DeepSeek Harness (dsh). Open the current workspace's OpenIDEA from a dsh conversation in one click, and bridge it with your dsh Agent via WebSocket for two-way communication.

---

## 功能特性

**Features**

- 右侧面板集成 OpenIDEA：在 dsh 的会话侧边栏中打开 OpenIDEA，工作区自动跟随当前会话的工作目录，切换会话即切换工作区。
- OpenIDEA 界面语言跟随系统语言，不支持的语言自动回退为英文。
- 右键菜单「引用到 dsh」：在 OpenIDEA 的项目树、编辑器或编辑器标签上右键，可将文件路径作为引用插入到当前 dsh 对话的输入框，与 dsh 原生 @ 引用行为一致。
- 自动部署与启动：插件首次启动时自动将 OpenIDEA 服务器可执行文件部署到用户数据目录，确保信任记录和索引缓存正常写入。
- 跨平台支持：Windows、macOS、Linux（x64 与 arm64）。

- Sidebar integration: OpenIDEA opens in dsh's conversation sidebar, with the workspace automatically following the current conversation's working directory.
- UI language follows the system language, falling back to English for unsupported languages.
- Right-click "Cite to dsh": from OpenIDEA's project tree, editor, or editor tab context menu, insert a file path as a reference into the current dsh conversation input, matching dsh's native @ reference behavior.
- Automatic deployment: the plugin deploys the OpenIDEA server executable to the user data directory on first launch, ensuring trust records and index caches are written correctly.
- Cross-platform: Windows, macOS, Linux (x64 and arm64).

---

## 安装

**Installation**

通过 npm 安装：

```bash
npm install dsh-openidea
```

安装完成后，在 dsh 中启用该插件即可。首次启用时，插件会自动下载并部署当前平台的 OpenIDEA 服务器可执行文件到 `~/.dsh/openidea-bin/`。

Install via npm:

```bash
npm install dsh-openidea
```

After installation, enable the plugin in dsh. On first activation, the plugin automatically downloads and deploys the OpenIDEA server executable for your platform to `~/.dsh/openidea-bin/`.

---

## 使用方法

**Usage**

1. 在 dsh 中打开任意会话，确保该会话有明确的工作目录。
2. 在侧边栏找到 OpenIDEA 入口，点击打开。OpenIDEA 会加载当前会话工作区的项目。
3. 切换到另一个会话时，OpenIDEA 会自动切换到新会话的工作区。
4. 在 OpenIDEA 中，右键点击项目树中的文件、编辑器中的代码，或编辑器标签，选择「引用到 dsh」，即可将该文件路径插入到当前 dsh 对话的输入框。

1. Open any conversation in dsh and ensure it has a clear working directory.
2. Find the OpenIDEA entry in the sidebar and click to open. OpenIDEA loads the project from the current conversation's workspace.
3. When switching to another conversation, OpenIDEA automatically switches to the new conversation's workspace.
4. In OpenIDEA, right-click a file in the project tree, code in the editor, or an editor tab, and select "Cite to dsh" to insert that file path as a reference into the current dsh conversation input.

---

## 配置

**Configuration**

| 配置项 | 说明 |
| --- | --- |
| `DSH_OPENIDEA_SERVER_EXE` | 环境变量，显式指定 OpenIDEA 服务器可执行文件路径。设置后优先使用该路径。 |
| `~/.dsh/openidea-bin/` | OpenIDEA 服务器的默认部署位置。插件会自动将可执行文件部署到此处。 |

| Option | Description |
| --- | --- |
| `DSH_OPENIDEA_SERVER_EXE` | Environment variable to explicitly specify the path to the OpenIDEA server executable. When set, this path takes priority. |
| `~/.dsh/openidea-bin/` | Default deployment location for the OpenIDEA server. The plugin automatically deploys the executable here. |

---

## 系统要求

**Requirements**

- Node.js 20 及以上
- dsh（DeepSeek Harness）
- OpenIDEA 服务器可执行文件（首次启用时自动部署）

- Node.js 20 or later
- dsh (DeepSeek Harness)
- OpenIDEA server executable (deployed automatically on first activation)

---

## 致谢

**Acknowledgements**

非常非常感谢 OpenIDEA 项目。本插件的实现深度依赖 OpenIDEA 的 Web 模式与插件系统，正是 OpenIDEA 提供了强大的 IDE 内核与可扩展架构，才使得将 OpenIDEA 集成进 dsh 成为可能。

We would like to express our deepest gratitude to the OpenIDEA project. This plugin's implementation relies heavily on OpenIDEA's web mode and plugin system. It is OpenIDEA's powerful IDE core and extensible architecture that makes integrating OpenIDEA into dsh possible.

OpenIDEA 项目地址：<https://github.com/l0ng-ai/openidea>

---

## 社区

**Community**

加入我们的交流群，获取帮助、反馈问题、分享使用经验。

Join our community groups for help, feedback, and sharing experiences.

**QQ 群**

![QQ 群](../docs/assets/qq-group.jpg)

**微信群**

![微信群](../docs/assets/wechat-group.jpg)

---

## 许可证

**License**

本项目基于 GNU Affero 通用公共许可证 v3.0（AGPL-3.0）发布。

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).

详见 [LICENSE](dsh-plugin/LICENSE) 文件。

See the [LICENSE](dsh-plugin/LICENSE) file for details.