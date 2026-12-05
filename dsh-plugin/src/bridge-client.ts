/**
 * Bridge WebSocket 客户端
 * 
 * - 连接 bridge server（role=dsh）
 * - 自动重连（断线后按退避策略重试）
 * - 请求/响应路由（send + 等待响应）
 * - 事件订阅（on(event, handler)）
 */

import { WebSocket } from 'ws';
import { EventEmitter } from 'node:events';

export interface BridgeClientOptions {
  /** bridge URL，默认 ws://127.0.0.1:3081 */
  url: string;
  /** 角色，默认 dsh */
  role?: 'dsh' | 'openidea';
  /** 重连间隔（毫秒），默认 [1000, 2000, 5000, 10000] */
  reconnectDelays?: number[];
  /** 请求超时（毫秒），默认 10000 */
  requestTimeout?: number;
}

export type ClientState = 
  | 'disconnected' 
  | 'connecting' 
  | 'connected' 
  | 'reconnecting';

interface PendingRequest {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timeoutHandle: NodeJS.Timeout;
  method: string;
}

/** 消息（与 bridge/src/protocol.ts 保持一致的结构） */
interface RpcMessage {
  id?: string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/**
 * bridge 客户端
 * 
 * 事件：
 *   - 'connected'：连接建立
 *   - 'disconnected'：连接断开
 *   - 'error'：连接错误
 *   - 'message'：收到无法分类的消息（原始）
 *   - 'event:<method>'：收到指定 method 的事件
 */
export class BridgeClient extends EventEmitter {
  private opts: Required<BridgeClientOptions>;
  private ws: WebSocket | null = null;
  private state: ClientState = 'disconnected';
  private pending = new Map<string, PendingRequest>();
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private nextId = 0;
  private disposed = false;

  constructor(opts: BridgeClientOptions) {
    super();
    this.opts = {
      url: opts.url,
      role: opts.role ?? 'dsh',
      reconnectDelays: opts.reconnectDelays ?? [1000, 2000, 5000, 10000],
      requestTimeout: opts.requestTimeout ?? 10000,
    };
  }

  /** 连接（会自动重连） */
  connect(): void {
    if (this.disposed) return;
    if (this.state === 'connecting' || this.state === 'connected') return;

    this.state = 'connecting';
    const url = `${this.opts.url}/?role=${this.opts.role}`;
    console.log(`[bridge-client] Connecting to ${url}...`);

    try {
      this.ws = new WebSocket(url);
    } catch (e) {
      this.state = 'disconnected';
      this.emit('error', e);
      this.scheduleReconnect();
      return;
    }

    this.ws.on('open', () => {
      this.state = 'connected';
      this.reconnectAttempt = 0;
      console.log(`[bridge-client] Connected as ${this.opts.role}`);
      this.emit('connected');
    });

    this.ws.on('message', (data) => {
      let msg: RpcMessage;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      this.handleMessage(msg);
    });

    this.ws.on('close', () => {
      this.state = 'disconnected';
      console.log('[bridge-client] Disconnected');
      this.rejectAllPending(new Error('Connection closed'));
      this.emit('disconnected');
      if (!this.disposed) {
        this.scheduleReconnect();
      }
    });

    this.ws.on('error', (e) => {
      console.error('[bridge-client] Error:', e.message);
      this.emit('error', e);
    });
  }

  /** 手动断开（不会重连） */
  disconnect(): void {
    this.disposed = true;
    this.clearReconnectTimer();
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.state = 'disconnected';
    this.rejectAllPending(new Error('Client disconnected'));
  }

  /** 发送请求，等待响应 */
  send(method: string, params?: unknown, timeoutMs?: number): Promise<unknown> {
    if (this.state !== 'connected' || !this.ws) {
      return Promise.reject(new Error(`Not connected (state=${this.state})`));
    }

    const id = `${this.opts.role}-${++this.nextId}-${Date.now()}`;
    const timeout = timeoutMs ?? this.opts.requestTimeout;

    return new Promise((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Request timeout: ${method} (${timeout}ms)`));
      }, timeout);

      this.pending.set(id, { resolve, reject, timeoutHandle, method });

      try {
        this.ws!.send(JSON.stringify({ id, method, params }));
      } catch (e) {
        clearTimeout(timeoutHandle);
        this.pending.delete(id);
        reject(e as Error);
      }
    });
  }

  /** 发送事件（无响应） */
  sendEvent(method: string, params?: unknown): void {
    if (this.state !== 'connected' || !this.ws) {
      throw new Error(`Not connected (state=${this.state})`);
    }
    this.ws.send(JSON.stringify({ method, params }));
  }

  /** 当前状态 */
  getState(): ClientState {
    return this.state;
  }

  /** 是否已连接 */
  isConnected(): boolean {
    return this.state === 'connected';
  }

  private handleMessage(msg: RpcMessage): void {
    // 响应（有 id，有 result 或 error）
    if (msg.id && (typeof msg.result !== 'undefined' || msg.error)) {
      const pending = this.pending.get(msg.id);
      if (pending) {
        clearTimeout(pending.timeoutHandle);
        this.pending.delete(msg.id);
        if (msg.error) {
          pending.reject(new Error(`${msg.error.message} (code=${msg.error.code})`));
        } else {
          pending.resolve(msg.result);
        }
        return;
      }
      // 找不到对应的 pending，可能是迟到的响应，忽略
      return;
    }

    // 事件（无 id，有 method）
    if (msg.method && !msg.id) {
      this.emit(`event:${msg.method}`, msg.params);
      this.emit('message', msg);
      return;
    }

    // 未分类
    this.emit('message', msg);
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    if (this.reconnectTimer) return;

    const delays = this.opts.reconnectDelays;
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt++;
    this.state = 'reconnecting';
    console.log(`[bridge-client] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempt})...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.state = 'disconnected';
      this.connect();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private rejectAllPending(err: Error): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timeoutHandle);
      p.reject(new Error(`${err.message} (pending: ${p.method})`));
    }
    this.pending.clear();
  }
}
