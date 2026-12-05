/**
 * Bridge 协议定义
 *
 * 消息格式（JSON-RPC 风格）：
 * - 请求：{ id, method, params }
 * - 响应：{ id, result } 或 { id, error }
 * - 事件：{ method, params } （无 id，单向通知）
 */
/** 已知的 method 名称（约定） */
export const Methods = {
    // dsh -> openidea
    OPEN_PROJECT: 'openidea.openProject',
    OPEN_FILE: 'openidea.openFile',
    GET_WORKSPACE: 'openidea.getWorkspace',
    // openidea -> dsh
    FILE_SELECTED: 'dsh.fileSelected',
    DIR_SELECTED: 'dsh.dirSelected',
    // 系统
    HELLO: 'bridge.hello',
    PING: 'bridge.ping',
};
/** 判断是否为请求（有 id 且有 method） */
export function isRequest(msg) {
    return 'id' in msg && 'method' in msg;
}
/** 判断是否为响应（有 id 无 method，或有 error） */
export function isResponse(msg) {
    return 'id' in msg && (!('method' in msg) || 'error' in msg) && ('result' in msg || 'error' in msg);
}
/** 判断是否为事件（有 method 无 id） */
export function isEvent(msg) {
    return 'method' in msg && !('id' in msg);
}
/** 生成唯一 id */
export function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
}
//# sourceMappingURL=protocol.js.map