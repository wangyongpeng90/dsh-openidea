/**
 * [261207-6jwc4v] 引用投递：把 IDE 里右键「引用到 dsh」的路径送到浏览器侧。
 *
 * 为什么需要这一层：IDE 插件（WASM）只能通过 bridge 把消息送到 dsh 的 host 进程，
 * 而真正要把 chip 插进输入框的是浏览器里的 client 插件。两者不在一个进程，
 * 所以这里做一次「暂存 + 轮询消费」的中转。
 *
 * 为什么用暂存而不是推送：dsh 的插件天然是 host/client 两端，client 端要主动来取；
 * 一份待办队列足以支撑，而且页面刷新后还在，不会丢。
 *
 * 详见 docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

/** 一条待插入的引用。 */
export interface CiteEntry {
  /** IDE 里的绝对路径。 */
  readonly path: string;
  /** file 还是 directory（决定 dsh 侧画什么 chip）。 */
  readonly kind: 'file' | 'directory';
}

/** 一次引用请求（对应 IDE 菜单里的一次点击）。 */
export interface CiteRequest {
  /** 产生这次请求的项目根，绝对路径。 */
  readonly project: string;
  readonly entries: readonly CiteEntry[];
  /** 入队时刻，用于丢弃过期项。 */
  readonly at: number;
}

/** 待办项超过这个时间就丢弃：用户早已切走，晚到的引用只会添乱。 */
const MAX_AGE_MS = 30_000;

/** 队列上限：一次多选最多几十个，超过说明出了异常。 */
const MAX_QUEUE = 64;

/**
 * 引用待办队列。
 *
 * [261207-6jwc4v] 有意做成「取走即清空」：引用是一次性动作，重复消费会插出重复 chip。
 */
export class CiteQueue {
  private readonly pending: CiteRequest[] = [];

  /** 入队一次引用。路径为空的请求直接丢弃。 */
  push(request: CiteRequest): void {
    if (request.entries.length === 0) return;
    this.pending.push(request);
    while (this.pending.length > MAX_QUEUE) this.pending.shift();
  }

  /**
   * 取走所有未过期的待办。
   *
   * @param now - 当前时刻（便于测试注入）
   * @returns 待办请求；取走后队列清空
   */
  drain(now: number = Date.now()): CiteRequest[] {
    const fresh = this.pending.filter((item) => now - item.at <= MAX_AGE_MS);
    this.pending.length = 0;
    return fresh;
  }

  /** 当前积压条数（诊断用）。 */
  get size(): number {
    return this.pending.length;
  }
}

/** 读取有上限的请求体。 */
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** 统一的 JSON 响应。 */
function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

/** 从 bridge 事件参数里解析出一次引用请求；格式不对返回 undefined。 */
export function parseCiteParams(params: unknown): CiteRequest | undefined {
  if (typeof params !== 'object' || params === null) return undefined;
  const record = params as { project?: unknown; paths?: unknown };
  if (typeof record.project !== 'string' || !Array.isArray(record.paths)) return undefined;

  const entries: CiteEntry[] = [];
  for (const item of record.paths) {
    if (typeof item !== 'object' || item === null) continue;
    const entry = item as { path?: unknown; kind?: unknown };
    if (typeof entry.path !== 'string' || entry.path === '') continue;
    entries.push({ path: entry.path, kind: entry.kind === 'directory' ? 'directory' : 'file' });
  }
  if (entries.length === 0) return undefined;

  return { project: record.project, entries, at: Date.now() };
}

/** 请求体上限：一次几十个路径，16 KiB 足够。 */
const MAX_BODY_BYTES = 16 * 1024;

/** host 路由的注册函数形状。 */
export type RouteRegistrar = (
  path: string,
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) => () => void;

/**
 * 注册引用相关的 host 路由。
 *
 * - `POST /openidea/cite`  IDE 侧直接投递（备用通道，主通道是 bridge）
 * - `GET  /openidea/cite/pending`  client 插件来取待插入的引用
 *
 * @param queue - 待办队列
 * @param register - host 的路由注册函数
 */
export function registerCiteRoutes(queue: CiteQueue, register: RouteRegistrar): () => void {
  const disposeCite = register('/openidea/cite', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method-not-allowed' });
      return;
    }
    let text: string | null;
    try {
      text = await readBody(req, MAX_BODY_BYTES);
    } catch {
      sendJson(res, 400, { error: 'body-unreadable' });
      return;
    }
    if (text === null) {
      sendJson(res, 413, { error: 'body-too-large' });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      sendJson(res, 400, { error: 'invalid-json' });
      return;
    }

    const request = parseCiteParams(parsed);
    if (request === undefined) {
      sendJson(res, 400, { error: 'expected { project, paths: [{ path, kind }] }' });
      return;
    }
    queue.push(request);
    sendJson(res, 200, { ok: true, queued: request.entries.length });
  });

  const disposePending = register('/openidea/cite/pending', (req, res) => {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'method-not-allowed' });
      return;
    }
    // [261207-6jwc4v] 取走即清空：引用是一次性动作，重复消费会插出重复 chip。
    sendJson(res, 200, { requests: queue.drain() });
  });

  return () => {
    disposeCite();
    disposePending();
  };
}
