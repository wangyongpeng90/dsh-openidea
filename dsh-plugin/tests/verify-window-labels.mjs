
import { WebSocket } from 'ws';

const BASE = 'ws://127.0.0.1:18080/api/ws';

function labelFor(cwd) {
  let p = String(cwd).replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^[a-zA-Z]:\//.test(p)) p = p.toLowerCase();
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < p.length; i++) {
    const c = p.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0;
  }
  const hex = n => n.toString(16).padStart(8, '0');
  return 'dsh-ws-' + hex(a) + hex(b);
}

function connect(windowLabel, project) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE);
    let nextId = 1;
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', window: windowLabel, project })));
    ws.on('error', reject);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'superseded') { ws.close(); reject(new Error('superseded')); return; }
      if (msg.type === 'ready') {
        ws.send(JSON.stringify({ type: 'invoke', id: nextId++, cmd: 'window_take_launch', args: {} }));
      }
      if (msg.type === 'response' && msg.cmd === undefined) {
        const launch = msg.data && msg.data.project ? msg.data.project : null;
        resolve({ ws, label: windowLabel, launch });
      }
    });
  });
}

const D = 'C:\\d\\SourceCode\\2027\\dsh-openidea';
const E = 'C:\\d\\SourceCode\\2026\\deepseek-harness2';

// 1) 旧行为：两个会话都用 "main"
const a1 = await connect('main', D);
console.log('main/第一个连接 -> ', a1.launch);
const a2 = await connect('main', E);
console.log('main/第二个连接 -> ', a2.launch, '  (旧行为：沿用第一个，忽略 E)');
try { a1.ws.close(); a2.ws.close(); } catch {}

// 2) 新行为：每个工作区一个标签
const labelD = labelFor(D);
const labelE = labelFor(E);
console.log('\nlabel(D) =', labelD);
console.log('label(E) =', labelE);
const b1 = await connect(labelD, D);
console.log('label(D)/连接 -> ', b1.launch);
const b2 = await connect(labelE, E);
console.log('label(E)/连接 -> ', b2.launch, '  (新行为：各自的工作区)');
const b3 = await connect(labelD, D);
console.log('label(D)/再次连接 -> ', b3.launch, '  (重载同一窗口：保留自己的工作区)');
try { b1.ws.close(); b2.ws.close(); b3.ws.close(); } catch {}
process.exit(0);
