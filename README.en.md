# dsh-openidea

English | [简体中文](README.md)

OpenIDEA integration plugin for DeepSeek Harness (dsh). Open the current workspace's OpenIDEA from a dsh conversation in one click, and bridge it with your dsh Agent over WebSocket for two-way communication.

---

## Features

- Sidebar integration: OpenIDEA opens in dsh's conversation sidebar, with the workspace automatically following the current conversation's working directory.
- The OpenIDEA UI language follows the system language, falling back to English for unsupported languages.
- Right-click "Cite to dsh": from OpenIDEA's project tree, editor, or editor tab context menu, insert a file path as a reference into the current dsh conversation input, matching dsh's native @ reference behavior.
- Automatic deployment: the plugin deploys the OpenIDEA server executable to the user data directory on first launch, ensuring trust records and index caches are written correctly.
- Cross-platform: Windows, macOS, Linux (x64 and arm64).

---

## Installation

Install via npm:

```bash
npm install dsh-openidea
```

After installation, enable the plugin in dsh. On first activation, the plugin automatically deploys the OpenIDEA server executable for your platform to `~/.dsh/openidea-bin/`.

---

## Usage

1. Open any conversation in dsh and ensure it has a clear working directory.
2. Find the OpenIDEA entry in the sidebar and click to open. OpenIDEA loads the project from the current conversation's workspace.
3. When switching to another conversation, OpenIDEA automatically switches to the new conversation's workspace.
4. In OpenIDEA, right-click a file in the project tree, code in the editor, or an editor tab, and select "Cite to dsh" to insert that file path as a reference into the current dsh conversation input.

---

## Configuration

| Option | Description |
| --- | --- |
| `DSH_OPENIDEA_SERVER_EXE` | Environment variable to explicitly specify the path to the OpenIDEA server executable. When set, this path takes priority. |
| `~/.dsh/openidea-bin/` | Default deployment location for the OpenIDEA server. The plugin automatically deploys the executable here. |

---

## Requirements

- Node.js 20 or later
- dsh (DeepSeek Harness)
- OpenIDEA server executable (deployed automatically on first activation)

---

## Acknowledgements

We would like to express our deepest gratitude to the OpenIDEA project. This plugin's implementation relies heavily on OpenIDEA's web mode and plugin system. It is OpenIDEA's powerful IDE core and extensible architecture that makes integrating OpenIDEA into dsh possible.

OpenIDEA project: <https://github.com/l0ng-ai/openidea>

---

## Community

Join our community groups for help, feedback, and sharing experiences.

**QQ group**

![QQ group](../docs/assets/qq-group.jpg)

**WeChat group**

![WeChat group](../docs/assets/wechat-group.jpg)

---

## License

This project is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).

See the [LICENSE](dsh-plugin/LICENSE) file for details.
