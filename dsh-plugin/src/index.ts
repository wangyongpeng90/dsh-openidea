/**
 * OpenIDEA plugin for DeepSeek Harness
 * 
 * 职责：
 * 1. 启动 bridge server（若未运行）
 * 2. 以 role=dsh 连接 bridge
 * 3. 注册 host 路由 POST /openidea/open —— client 请求启动 OpenIDEA
 * 4. 订阅 dsh.fileSelected / dsh.dirSelected 事件
 * 
 * 清理：所有资源通过 ctx.effect() 注册，插件卸载时自动释放
 */

import type { Context } from '@deepseek-ai/cordis';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isAbsolute } from 'node:path';

import { getConfig } from './config.js';
import { BridgeManager } from './bridge-manager.js';
import { BridgeClient } from './bridge-client.js';
import { OpenideaLauncher } from './launcher.js';
import { ServerManager } from './server-manager.js';
import { applySystemLocale } from './locale.js';
import { CiteQueue, parseCiteParams, registerCiteRoutes } from './cite-queue.js';

/** 插件名 */
export const name = 'openidea';

/** 声明依赖 */
export const inject = ['webServer'];

/** 路由路径 */
const OPEN_PATH = '/openidea/open';

/** 请求体大小上限 */
const MAX_BODY_BYTES = 16 * 1024;

/** 读取 body（带上限） */
async function readBoundedBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** JSON 响应 */
function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

/** 插件入口 */
export function apply(ctx: Context): void {
  const logger = ctx.logger('openidea');
  const config = getConfig();

  logger.info('OpenIDEA plugin loading... config: %o', {
    bridgePort: config.bridgePort,
    autoStartBridge: config.autoStartBridge,
    openideaExe: config.openideaExe,
  });

  // ---- 1. Bridge 管理 + 客户端 ----
  const bridgeManager = new BridgeManager({
    autoStart: config.autoStartBridge,
    port: config.bridgePort,
  });

  const bridgeClient = new BridgeClient({
    url: bridgeManager.getBridgeUrl(),
    role: 'dsh',
  });

  void (async () => {
    try {
      if (config.autoStartBridge) {
        await bridgeManager.start();
      }
      bridgeClient.connect();
    } catch (e) {
      logger.error('Failed to start bridge: %s', (e as Error).message);
    }
  })();

  bridgeClient.on('connected', () => logger.info('Bridge connected'));
  bridgeClient.on('disconnected', () => logger.warn('Bridge disconnected'));
  bridgeClient.on('error', (e: Error) => logger.error('Bridge error: %s', e.message));

  // [261207-6jwc4v] IDE 右键「引用到 dsh」走这里：插件把路径发到 bridge，
  // bridge 转给我们，入队等 client 端来取（真正插入 chip 的是浏览器里的 client 插件）。
  const citeQueue = new CiteQueue();
  bridgeClient.on('event:dsh.fileSelected', (params) => {
    const request = parseCiteParams(params);
    if (request === undefined) {
      logger.warn('ignored malformed dsh.fileSelected: %o', params);
      return;
    }
    citeQueue.push(request);
    logger.info('queued %d cite path(s) from %s', request.entries.length, request.project);
  });
  bridgeClient.on('event:dsh.dirSelected', (params) => {
    const request = parseCiteParams(params);
    if (request === undefined) return;
    citeQueue.push(request);
    logger.info('queued %d cite dir(s) from %s', request.entries.length, request.project);
  });

  // ---- 2. OpenIDEA 启动器 ----
  const launcher = new OpenideaLauncher({
    explicitPath: config.openideaExe !== 'openidea' ? config.openideaExe : undefined,
  });

  // ---- 3. OpenIDEA Server 管理 ----
  const serverManager = new ServerManager({
    explicitPath: config.serverExe || undefined,
    port: config.serverPort,
  });

  void (async () => {
    // 在服务进程起来之前落语言：openidea-server --web 不跑桌面版的
    // initialize_global_locale，默认值写死 en；这里按系统语言补上（不覆盖用户已选）。
    try {
      const applied = applySystemLocale();
      if (applied.state === 'seeded') logger.info('OpenIDEA UI language set to %s (%s)', applied.locale, applied.path);
      else if (applied.state === 'already-set') logger.info('OpenIDEA UI language already chosen: %s', applied.locale);
      else logger.warn('cannot seed OpenIDEA UI language: %s', applied.error);
    } catch (e) {
      logger.warn('cannot seed OpenIDEA UI language: %s', (e as Error).message);
    }

    try {
      await serverManager.start();
      logger.info('OpenIDEA server ready at %s', serverManager.getWebUrl());
    } catch (e) {
      logger.warn('OpenIDEA server not started: %s (plugin will still work but iframe will be empty)', (e as Error).message);
    }
  })();

  // ---- 4. 路由：引用投递（client 从这里取待插入的引用）----
  // [261207-6jwc4v] 见 docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md
  ctx.effect(() => {
    const dispose = registerCiteRoutes(citeQueue, (path, handler) =>
      ctx.webServer.register({ kind: 'exact', path, handler }));
    return dispose;
  }, 'openidea: cite routes');

  // ---- 5. 路由：GET /openidea/web-url（返回 iframe URL）----
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/openidea/web-url',
    handler: (req: IncomingMessage, res: ServerResponse) => {
      sendJson(res, 200, {
        url: serverManager.getWebUrl(),
        port: serverManager.getPort(),
        status: serverManager.getStatus().state,
      });
    },
  }), 'openidea: GET /openidea/web-url');

  // ---- 5. Host 路由：POST /openidea/open ----
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: OPEN_PATH,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'method-not-allowed' });
        return;
      }

      // 检查 content-type
      const contentType = (req.headers['content-type'] ?? '').toString().toLowerCase();
      if (!contentType.startsWith('application/json')) {
        sendJson(res, 415, { error: 'content-type must be application/json' });
        return;
      }

      // 读 body
      let text: string | null;
      try {
        text = await readBoundedBody(req);
      } catch {
        sendJson(res, 400, { error: 'body unreadable' });
        return;
      }
      if (text === null) {
        sendJson(res, 413, { error: 'body too large' });
        return;
      }

      // 解析
      let parsed: { path?: unknown };
      try {
        parsed = JSON.parse(text);
      } catch {
        sendJson(res, 400, { error: 'invalid JSON' });
        return;
      }
      if (typeof parsed.path !== 'string' || !isAbsolute(parsed.path)) {
        sendJson(res, 400, { error: 'path must be an absolute string' });
        return;
      }

      // 启动 OpenIDEA
      try {
        const result = await launcher.launch({ projectPath: parsed.path });
        logger.info('Launched OpenIDEA (pid=%d, path=%s)', result.pid, parsed.path);
        sendJson(res, 200, {
          ok: true,
          pid: result.pid,
          projectPath: result.projectPath,
        });
      } catch (e) {
        const err = e as Error;
        logger.error('Launch failed: %s', err.message);
        sendJson(res, 500, { error: err.message });
      }
    },
  }), 'openidea: POST /openidea/open');

  logger.info('OpenIDEA plugin ready. Route %s registered.', OPEN_PATH);

  // ---- 4. 清理 ----
  ctx.effect(() => {
    logger.info('OpenIDEA plugin disposing...');
    return () => {
      bridgeClient.disconnect();
      bridgeManager.dispose();
      launcher.dispose();
      serverManager.dispose();
      logger.info('OpenIDEA plugin disposed');
    };
  });
}



