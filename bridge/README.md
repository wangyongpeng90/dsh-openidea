# Bridge Server

dsh 插件和 openidea 插件之间的 WebSocket 通信桥梁。

## 启动

```bash
cd bridge
pnpm install
pnpm dev
```

或者构建后运行：

```bash
pnpm build
pnpm start
```

## 连接

- **dsh 客户端**：`ws://127.0.0.1:3081/?role=dsh`
- **openidea 客户端**：`ws://127.0.0.1:3081/?role=openidea`

## 消息协议

JSON-RPC 风格：

```jsonc
// 请求
{ "id": "abc123", "method": "openidea.openProject", "params": { "path": "C:/my/project" } }

// 响应
{ "id": "abc123", "result": { "ok": true } }

// 错误
{ "id": "abc123", "error": { "code": 1001, "message": "..." } }

// 事件（无 id）
{ "method": "dsh.fileSelected", "params": { "path": "C:/my/project/file.ts" } }
```

## 已定义的 Method

| Method | 方向 | 说明 |
|--------|------|------|
| `openidea.openProject` | dsh → openidea | 打开项目（带路径） |
| `openidea.openFile` | dsh → openidea | 打开单个文件 |
| `dsh.fileSelected` | openidea → dsh | 文件被选中（右键"发送到 dsh"） |
| `dsh.dirSelected` | openidea → dsh | 目录被选中 |
| `bridge.ping` | 双向 | 心跳 |
| `bridge.peerConnected` | bridge → 双方 | 对方已连接（事件） |
| `bridge.peerDisconnected` | bridge → 双方 | 对方断开（事件） |

## 端口

默认 3081，可通过环境变量 `BRIDGE_PORT` 修改。

## 测试

```bash
# 单客户端连通性测试（需要先启动 server）
node tests/test-connection.mjs

# 双客户端互通测试
node tests/test-dual.mjs
```
