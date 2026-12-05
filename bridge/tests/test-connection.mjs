
import WebSocket from 'ws';

const test = (role) => new Promise((resolve, reject) => {
  const ws = new WebSocket('ws://127.0.0.1:3081/?role=' + role);
  const messages = [];
  
  ws.on('open', () => {
    console.log('[' + role + '] Connected');
    // 发 ping
    ws.send(JSON.stringify({ id: 'ping-' + role, method: 'bridge.ping' }));
  });
  
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    console.log('[' + role + '] Received:', JSON.stringify(msg));
    messages.push(msg);
    
    // 收到 pong 就断开
    if (msg.result === 'pong') {
      setTimeout(() => {
        ws.close();
        resolve(messages);
      }, 500);
    }
  });
  
  ws.on('error', reject);
  setTimeout(() => reject(new Error('timeout')), 5000);
});

try {
  // 先连 dsh
  const dshMsgs = await test('dsh');
  console.log('--- dsh done, messages:', dshMsgs.length);
} catch (e) {
  console.error('Test failed:', e.message);
  process.exit(1);
}
