C:/d/SourceCode/2027/dsh-openidea/bridge/README.md（总共 58 行），内容如下：

1: # Bridge Server
2: 
3: dsh 插件和 openidea 插件之间的 WebSocket 通信桥梁。
4: 
5: ## 启动
6: 
7: ```bash
8: cd bridge
9: pnpm install
10: pnpm dev
11: ```
12: 
13: 或者构建后运行：
14: 
15: ```bash
16: pnpm build
17: pnpm start
18: ```
19: 
20: ## 连接
21: 
22: - **dsh 客户端**：`ws://127.0.0.1:3081/?role=dsh`
23: - **openidea 客户端**：`ws://127.0.0.1:3081/?role=openidea`
24: 
25: ## 消息协议
26: 
27: JSON-RPC 风格：
28: 
29: ```jsonc
30: // 请求
31: { "id": "abc123", "method": "openidea.openProject", "params": { "path": "C:/my/project" } }
32: 
33: // 响应
34: { "id": "abc123", "result": { "ok": true } }
35: 
36: // 错误
37: { "id": "abc123", "error": { "code": 1001, "message": "..." } }
38: 
39: // 事件（无 id）
40: { "method": "dsh.fileSelected", "params": { "path": "C:/my/project/file.ts" } }
41: ```
42: 
43: ## 已定义的 Method
44: 
45: | Method | 方向 | 说明 |
46: |--------|------|------|
47: | `openidea.openProject` | dsh → openidea | 打开项目（带路径） |
48: | `openidea.openFile` | dsh → openidea | 打开单个文件 |
49: | `dsh.fileSelected` | openidea → dsh | 文件被选中（右键"发送到 dsh"） |
50: | `dsh.dirSelected` | openidea → dsh | 目录被选中 |
51: | `bridge.ping` | 双向 | 心跳 |
52: | `bridge.peerConnected` | bridge → 双方 | 对方已连接（事件） |
53: | `bridge.peerDisconnected` | bridge → 双方 | 对方断开（事件） |
54: 
55: ## 端口
56: 
57: 默认 3081，可通过环境变量 `BRIDGE_PORT` 修改。
58: 

(已经到底了，共 58 行)
## 测试

```bash
# 单客户端连通性测试
node tests/test-connection.mjs

# 双客户端互通测试（需要先启动 server）
node tests/test-dual.mjs
```

测试前请确保 bridge server 已启动：`pnpm dev`
