/**
 * E2E 测试：真实的 BridgeClient + 模拟 openidea 客户端
 *
 * 验证：
 * 1. BridgeManager 能启动 bridge server
 * 2. BridgeClient（我们的代码）以 role=dsh 连接
 * 3. dsh -> openidea 请求转发 + 响应回传
 * 4. openidea -> dsh 事件推送
 */

import { BridgeManager } from '../src/bridge-manager.js';
import { BridgeClient } from '../src/bridge-client.js';
import { WebSocket } from 'ws';

function waitFor(emitter: { once: (e: string, cb: (arg: unknown) => void) => void }, event: string, timeoutMs = 5000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout: ' + event)), timeoutMs);
    emitter.once(event, (arg: unknown) => {
      clearTimeout(t);
      resolve(arg);
    });
  });
}

/** 等待 WS 上匹配某个 predicate 的消息，非匹配的丢弃 */
function waitWsMessage(ws: WebSocket, predicate: (m: Record<string, unknown>) => boolean, timeoutMs = 5000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      ws.removeListener('message', onMsg);
      reject(new Error('timeout waiting for matching message'));
    }, timeoutMs);
    function onMsg(data: Buffer): void {
      let m: Record<string, unknown>;
      try {
        m = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (predicate(m)) {
        clearTimeout(t);
        ws.removeListener('message', onMsg);
        resolve(m);
      }
    }
    ws.on('message', onMsg);
  });
}

async function main(): Promise<void> {
  console.log('=== Phase 1 E2E ===');

  // 1. 启动 bridge
  const manager = new BridgeManager({ port: 3099 });
  console.log('[1/6] starting bridge...');
  await manager.start();

  // 2. 真实 BridgeClient（role=dsh）
  const dshClient = new BridgeClient({ url: manager.getBridgeUrl(), role: 'dsh' });
  const dshConnected = waitFor(dshClient, 'connected');
  dshClient.connect();
  await dshConnected;
  console.log('[2/6] dsh client connected');

  // 3. 普通 WS 模拟 openidea
  const oiWs = new WebSocket(manager.getBridgeUrl() + '/?role=openidea');
  await new Promise<void>((resolve, reject) => {
    oiWs.once('open', () => resolve());
    oiWs.once('error', reject);
  });
  console.log('[3/6] openidea client connected');

  // 4. dsh -> openidea 请求（等待 method=openidea.openProject 的消息）
  const seq = { port: 3099 };
  void seq;
  const rpcPromise = dshClient.send('openidea.openProject', { path: 'C:/test/project' }, 5000);
  const req = await waitWsMessage(oiWs, (m) => m.method === 'openidea.openProject');
  console.log('[4/6] openidea got request:', req.method, JSON.stringify(req.params));

  // 5. openidea 回复，dsh 收到
  oiWs.send(JSON.stringify({ id: req.id, result: { ok: true, projectId: 'proj-1' } }));
  const resp = await rpcPromise;
  console.log('[5/6] dsh got response:', JSON.stringify(resp));

  // 6. openidea -> dsh 事件
  const recvEvent = waitFor(dshClient, 'event:dsh.fileSelected', 5000);
  oiWs.send(JSON.stringify({ method: 'dsh.fileSelected', params: { path: 'C:/test/main.ts' } }));
  const evt = await recvEvent;
  console.log('[6/6] dsh got event:', JSON.stringify(evt));

  // 清理
  dshClient.disconnect();
  oiWs.close();
  manager.dispose();
  await new Promise((r) => setTimeout(r, 300));

  console.log('');
  console.log('=== ✅ E2E PASSED ===');
}

main().catch((e: unknown) => {
  const err = e instanceof Error ? e.message : String(e);
  console.error('');
  console.error('=== ❌ E2E FAILED:', err, '===');
  process.exit(1);
});
