/**
 * Bridge Server 入口
 */
import { BridgeServer } from './server.js';
const port = parseInt(process.env.BRIDGE_PORT || '3081', 10);
const server = new BridgeServer(port);
// 优雅关闭
const shutdown = async () => {
    console.log('[bridge] Shutting down...');
    await server.close();
    process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
console.log('[bridge] Ready. Waiting for clients...');
console.log('[bridge] dsh client should connect to: ws://127.0.0.1:' + port + '/?role=dsh');
console.log('[bridge] openidea client should connect to: ws://127.0.0.1:' + port + '/?role=openidea');
//# sourceMappingURL=index.js.map