/**
 * Bridge Server
 *
 * 管理两个 WebSocket 客户端（dsh 和 openidea），转发消息。
 */
import { type ClientRole } from './protocol.js';
export declare class BridgeServer {
    private wss;
    private clients;
    private pendingRequests;
    constructor(port?: number);
    private setupHandlers;
    private handleMessage;
    private forwardToPeer;
    private notifyPeer;
    private send;
    /** 从 dsh 主动发请求给 openidea（供内部使用） */
    requestToOpenidea(method: string, params?: unknown, timeoutMs?: number): Promise<unknown>;
    /** 从 openidea 主动发请求给 dsh */
    requestToDsh(method: string, params?: unknown, timeoutMs?: number): Promise<unknown>;
    private requestTo;
    /** 获取已连接客户端信息 */
    getStatus(): {
        clients: {
            role: ClientRole;
            connectedAt: number;
            connectedSeconds: number;
        }[];
    };
    close(): Promise<void>;
}
