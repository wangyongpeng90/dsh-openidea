
import WebSocket from 'ws';

const connect = (role) => new Promise((resolve) => {
  const ws = new WebSocket('ws://127.0.0.1:3081/?role=' + role);
  const messages = [];
  ws.on('open', () => resolve({ ws, messages }));
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    messages.push(msg);
    console.log('[' + role + '] ←', JSON.stringify(msg).substring(0, 150));
  });
});

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

try {
  console.log('=== 连接两个客户端 ===');
  const dsh = await connect('dsh');
  await sleep(300);
  const openidea = await connect('openidea');
  await sleep(500);
  
  console.log('\n=== 测试 1: dsh → openidea 请求 ===');
  dsh.ws.send(JSON.stringify({
    id: 'req-1',
    method: 'openidea.openProject',
    params: { path: 'C:/test/project' }
  }));
  await sleep(500);
  
  // 检查 openidea 是否收到
  const reqReceived = openidea.messages.find(m => m.method === 'openidea.openProject');
  console.log('openidea 收到请求:', reqReceived ? '✅' : '❌');
  
  // openidea 回复
  if (reqReceived) {
    openidea.ws.send(JSON.stringify({
      id: reqReceived.id,
      result: { ok: true, projectId: 'proj-123' }
    }));
    await sleep(500);
  }
  
  // 检查 dsh 是否收到回复
  const responseReceived = dsh.messages.find(m => m.id === 'req-1' && m.result);
  console.log('dsh 收到回复:', responseReceived ? '✅' : '❌');
  
  console.log('\n=== 测试 2: openidea → dsh 事件 ===');
  openidea.ws.send(JSON.stringify({
    method: 'dsh.fileSelected',
    params: { path: 'C:/test/project/main.ts' }
  }));
  await sleep(500);
  
  const eventReceived = dsh.messages.find(m => m.method === 'dsh.fileSelected');
  console.log('dsh 收到事件:', eventReceived ? '✅' : '❌');
  
  console.log('\n=== 测试 3: 断开一方，另一方收到通知 ===');
  openidea.ws.close();
  await sleep(500);
  
  const disconnectNotified = dsh.messages.find(m => m.method === 'bridge.peerDisconnected');
  console.log('dsh 收到断开通知:', disconnectNotified ? '✅' : '❌');
  
  dsh.ws.close();
  await sleep(300);
  
  console.log('\n=== 全部测试完成 ===');
  process.exit(0);
} catch (e) {
  console.error('测试失败:', e);
  process.exit(1);
}
