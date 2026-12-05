# dsh-openidea

将 [OpenIDEA](https://github.com/l0ng-ai/openidea) 深度集成到 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的开源项目。

## 项目结构

    dsh-openidea/
    ├── openidea/          # OpenIDEA 官方源码 (git submodule, v0.1.57)
    ├── bridge/            # WebSocket bridge 服务 (Phase 1 完成 ✅)
    ├── dsh-plugin/        # dsh 插件 (Phase 1 完成 ✅)
    ├── patches/           # 对 openidea 的定制补丁 (Phase 2)
    ├── docs/requirements/ # 需求档案
    ├── scripts/           # 工具脚本
    ├── .cuckoo/CUCKOO.md  # AI 上下文入口
    └── AGENT.md           # AI 上下文入口（根目录）

## 目标

1. **一键打开**：在 dsh 中通过 tool 启动 OpenIDEA 并打开当前会话的项目
2. **双向通信**：dsh agent ⇄ OpenIDEA IDE 深度集成
3. **文件引用**：OpenIDEA 右键文件 → dsh 会话输入框自动插入 @引用
4. **跟随升级**：通过 submodule + patch 机制紧跟 OpenIDEA 上游

## 当前进度

**Phase 1（骨架版）** ✅ 已完成
- Bridge WebSocket 服务（dsh ⇄ openidea 双向通信）
- dsh-plugin cordis 插件（自动启动 bridge、注册 openidea_launch tool、订阅 fileSelected 事件）
- E2E 测试通过

**Phase 2（UI 深度集成）** 🚧 计划中
- 在 dsh 开始面板注册 OpenIDEA 卡片
- fileSelected → @引用自动插入
- OpenIDEA 前端插件（接收 openProject 指令、右键菜单“发送到 dsh”）

## 快速开始

详细的构建/安装/使用指南见 [dsh-plugin/README.md](./dsh-plugin/README.md)。

## 开发规范

- 阅读 [AGENT.md](./AGENT.md) 或 [.cuckoo/CUCKOO.md](./.cuckoo/CUCKOO.md)
- 需求档案：[docs/requirements/INDEX.md](./docs/requirements/INDEX.md)
- 安全提交：node scripts/safe-commit.mjs

## 许可

MIT
