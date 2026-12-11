/**
 * 本地类型 shim：@deepseek-ai/dsh-host-webserver 提供的 ctx.webServer 服务
 * 
 * 仅声明本项目用到的子集。完整 API 见 @deepseek-ai/dsh-host-webserver 的 index.d.ts。
 */

import type { IncomingMessage, ServerResponse } from 'node:http';

declare module '@deepseek-ai/cordis' {
  interface Context {
    webServer: WebServer;
  }
}

/** HTTP 路由匹配类型 */
export type WebRouteKind = 'exact' | 'prefix';

/** 一条路由注册 */
export interface WebRoute {
  kind: WebRouteKind;
  /** 绝对路径名，不含尾斜杠 */
  path: string;
  /** 处理请求，拥有完整响应生命周期 */
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
}

/** WebServer 服务（子集） */
export interface WebServer {
  /**
   * 注册命名路由
   * @returns 取消注册的清理函数
   */
  register(route: WebRoute): () => void;

  /** 监听端口 */
  readonly port: number;
  /** 绑定主机 */
  readonly host: '127.0.0.1' | '0.0.0.0';
}
