/**
 * Bridge 协议定义
 *
 * 消息格式（JSON-RPC 风格）：
 * - 请求：{ id, method, params }
 * - 响应：{ id, result } 或 { id, error }
 * - 事件：{ method, params } （无 id，单向通知）
 */
/** 客户端角色 */
export type ClientRole = 'dsh' | 'openidea';
/** JSON-RPC 请求 */
export interface BridgeRequest {
    id: string;
    method: string;
    params?: unknown;
}
/** JSON-RPC 成功响应 */
export interface BridgeResponse {
    id: string;
    result: unknown;
}
/** JSON-RPC 错误响应 */
export interface BridgeError {
    id: string;
    error: {
        code: number;
        message: string;
        data?: unknown;
    };
}
/** 事件（无 id） */
export interface BridgeEvent {
    method: string;
    params?: unknown;
}
/** 所有消息类型 */
export type BridgeMessage = BridgeRequest | BridgeResponse | BridgeError | BridgeEvent;
/** 已知的 method 名称（约定） */
export declare const Methods: {
    readonly OPEN_PROJECT: "openidea.openProject";
    readonly OPEN_FILE: "openidea.openFile";
    readonly GET_WORKSPACE: "openidea.getWorkspace";
    readonly FILE_SELECTED: "dsh.fileSelected";
    readonly DIR_SELECTED: "dsh.dirSelected";
    readonly HELLO: "bridge.hello";
    readonly PING: "bridge.ping";
};
/** 判断是否为请求（有 id 且有 method） */
export declare function isRequest(msg: BridgeMessage): msg is BridgeRequest;
/** 判断是否为响应（有 id 无 method，或有 error） */
export declare function isResponse(msg: BridgeMessage): msg is BridgeResponse | BridgeError;
/** 判断是否为事件（有 method 无 id） */
export declare function isEvent(msg: BridgeMessage): msg is BridgeEvent;
/** 生成唯一 id */
export declare function generateId(): string;
