# dsh-openidea

将 OpenIDEA 深度集成到 DeepSeek Harness 的插件项目。

## 项目结构

```
dsh-openidea/
├── openidea/          # OpenIDEA 官方源码 (git submodule)
├── patches/           # 对 openidea 的修改补丁
├── bridge/            # WebSocket Bridge 服务
├── dsh-plugin/        # dsh 插件代码
├── scripts/           # 工具脚本
├── .gitmodules        # Git 子模块配置
├── README.md          # 本文件
└── package.json       # 项目配置
```

## 功能特性

1. **一键启动**: 在 dsh 的"开始"面板点击卡片即可打开 OpenIDEA
2. **上下文感知**: 自动使用当前 dsh 会话的工作目录
3. **双向通信**: dsh ⇄ OpenIDEA 双向桥接
4. **文件引用**: 在 OpenIDEA 中右键文件/目录发送到 dsh 会话

## 开发状态

🚧 开发中 (Phase 1)
