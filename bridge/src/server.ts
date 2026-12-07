/**
 * Bridge Server
 * 
 * 管理两个 WebSocket 客户端（dsh 和 openidea），转发消息。
 */

import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';
import {
  type BridgeMessage,
  type BridgeRequest,
  type BridgeResponse,
  type BridgeError,
  type ClientRole,
  isRequest,
  isResponse,
  isEvent,
  generateId,
} from './protocol.js';

/** 已连接的客户端 */
interface Client {
  role: ClientRole;
  ws: WebSocket;
  connectedAt: number;
}

/** 默认端口 */
const DEFAULT_PORT = 3081;

export class BridgeServer {
  private wss: WebSocketServer;
  private clients = new Map<ClientRole, Client>();
  private pendingRequests = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  constructor(port: number = DEFAULT_PORT) {
    this.wss = new WebSocketServer({ port });
    // [261207-6jwc4v] 握手诊断：IDE 的插件侧连不上时报的是 "HTTP 400"，
    // 但 ws 库只在升级请求本身不合法时才回 400，所以必须看到原始请求头。
    this.wss.on('headers', (headers: string[]) => {
      console.log('[bridge] handshake headers: ' + headers.join(' | '));
    });
    this.wss.on('error', (error: Error) => {
      console.error('[bridge] server error: ' + error.message);
    });
    this.setupHandlers();
    console.log(`[bridge] Server listening on ws://127.0.0.1:${port}`);
  }

  private setupHandlers() {
    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      const url = new URL(req.url || '/', 'ws://localhost');
      const role = (url.searchParams.get('role') || '') as ClientRole;

      if (role !== 'dsh' && role !== 'openidea') {
        console.log(`[bridge] Rejecting client: invalid role "${role}"`);
        ws.close(4000, 'Invalid role. Use ?role=dsh or ?role=openidea');
        return;
      }

      // 如果同角色已有连接，踢掉旧的
      const existing = this.clients.get(role);
      if (existing) {
        console.log(`[bridge] Replacing existing ${role} client`);
        existing.ws.close(4001, 'Replaced by new connection');
      }

      const client: Client = { role, ws, connectedAt: Date.now() };
      this.clients.set(role, client);
      console.log(`[bridge] ${role} connected (total: ${this.clients.size})`);

      // 通知另一方
      this.notifyPeer(role, {
        method: 'bridge.peerConnected',
        params: { role },
      });

      ws.on('message', (data: Buffer) => {
        this.handleMessage(role, data);
      });

      ws.on('close', () => {
        console.log(`[bridge] ${role} disconnected`);
        this.clients.delete(role);
        this.notifyPeer(role, {
          method: 'bridge.peerDisconnected',
          params: { role },
        });
      });

      ws.on('error', (err) => {
        console.error(`[bridge] ${role} error:`, err.message);
      });

      // 发送欢迎消息
      this.send(ws, {
        id: generateId(),
        result: { welcome: true, role, peers: Array.from(this.clients.keys()) },
      });
    });
  }

  private handleMessage(fromRole: ClientRole, data: Buffer) {
    let msg: BridgeMessage;
    try {
      msg = JSON.parse(data.toString());
    } catch (err) {
      console.error(`[bridge] Invalid JSON from ${fromRole}:`, err);
      return;
    }

    console.log(`[bridge] ${fromRole} -> ${JSON.stringify(msg).substring(0, 200)}`);

    // 处理 ping
    if ('method' in msg && msg.method === 'bridge.ping') {
      const client = this.clients.get(fromRole);
      if (client && 'id' in msg) {
        this.send(client.ws, { id: msg.id, result: 'pong' });
      }
      return;
    }

    // 如果是响应，转给等待的 promise
    if (isResponse(msg) && 'id' in msg) {
      const pending = this.pendingRequests.get(msg.id);
      if (pending) {
        this.pendingRequests.delete(msg.id);
        if ('error' in msg && msg.error) {
          pending.reject(new Error(msg.error.message));
        } else if ('result' in msg) {
          pending.resolve(msg.result);
        }
      } else {
        // 可能是另一方发起的请求的响应
        this.forwardToPeer(fromRole, msg);
      }
      return;
    }

    // 请求或事件：转发给另一方
    if (isRequest(msg) || isEvent(msg)) {
      this.forwardToPeer(fromRole, msg);
    }
  }

  private forwardToPeer(fromRole: ClientRole, msg: BridgeMessage) {
    const peerRole: ClientRole = fromRole === 'dsh' ? 'openidea' : 'dsh';
    const peer = this.clients.get(peerRole);
    
    if (!peer) {
      console.log(`[bridge] Cannot forward to ${peerRole}: not connected`);
      // 如果是请求，返回错误
      if (isRequest(msg)) {
        const fromClient = this.clients.get(fromRole);
        if (fromClient) {
          this.send(fromClient.ws, {
            id: msg.id,
            error: { code: 4001, message: `Peer ${peerRole} not connected` },
          });
        }
      }
      return;
    }

    this.send(peer.ws, msg);
  }

  private notifyPeer(fromRole: ClientRole, msg: BridgeMessage) {
    const peerRole: ClientRole = fromRole === 'dsh' ? 'openidea' : 'dsh';
    const peer = this.clients.get(peerRole);
    if (peer) {
      this.send(peer.ws, msg);
    }
  }

  private send(ws: WebSocket, msg: BridgeMessage) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  /** 从 dsh 主动发请求给 openidea（供内部使用） */
  async requestToOpenidea(method: string, params?: unknown, timeoutMs = 10000): Promise<unknown> {
    return this.requestTo('openidea', method, params, timeoutMs);
  }

  /** 从 openidea 主动发请求给 dsh */
  async requestToDsh(method: string, params?: unknown, timeoutMs = 10000): Promise<unknown> {
    return this.requestTo('dsh', method, params, timeoutMs);
  }

  private requestTo(role: ClientRole, method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const client = this.clients.get(role);
      if (!client) {
        reject(new Error(`Client ${role} not connected`));
        return;
      }

      const id = generateId();
      this.pendingRequests.set(id, { resolve, reject });

      this.send(client.ws, { id, method, params });

      setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(new Error(`Request timeout: ${method}`));
        }
      }, timeoutMs);
    });
  }

  /** 获取已连接客户端信息 */
  getStatus() {
    return {
      clients: Array.from(this.clients.values()).map((c) => ({
        role: c.role,
        connectedAt: c.connectedAt,
        connectedSeconds: Math.floor((Date.now() - c.connectedAt) / 1000),
      })),
    };
  }

  async close() {
    return new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
