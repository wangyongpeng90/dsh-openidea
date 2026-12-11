/**
 * 配置管理
 * 
 * 优先级：
 *   1. 环境变量
 *   2. cordis 配置（ctx.config）
 *   3. 默认值
 */

/** OpenIDEA 可执行文件路径 */
export function getOpenideaExe(): string {
  // 优先环境变量
  const envExe = process.env.DSH_OPENIDEA_EXE;
  if (envExe) return envExe;

  // 自动探测（按优先级）
  const candidates = [
    // 如果 openidea 在 PATH 中
    'openidea',
    // Windows 开发路径（从 submodule 位置）
    'openidea/src-tauri/target/release/openidea.exe',
    // macOS/Linux
    'openidea/src-tauri/target/release/openidea',
  ];

  // TODO: 实际探测逻辑（可通过 fs.existsSync 等）
  // 这里返回一个默认值，让用户通过环境变量覆盖
  return candidates[1] || 'openidea';
}

/** Bridge server 端口 */
export function getBridgePort(): number {
  const envPort = process.env.DSH_BRIDGE_PORT;
  if (envPort) return parseInt(envPort, 10);
  return 3081;
}

/** 是否自动启动 bridge server */
export function getAutoStartBridge(): boolean {
  const envFlag = process.env.DSH_AUTO_START_BRIDGE;
  if (envFlag) return envFlag.toLowerCase() === 'true';
  return true;
}

/** 是否自动传递当前会话目录到 openidea */
export function getAutoOpenProject(): boolean {
  const envFlag = process.env.DSH_AUTO_OPEN_PROJECT;
  if (envFlag) return envFlag.toLowerCase() === 'true';
  return true;
}

/** Bridge server 地址 */
export function getBridgeUrl(): string {
  const port = getBridgePort();
  return `ws://127.0.0.1:${port}`;
}

/** 所有配置 */
export function getServerPort(): number {
  const envPort = process.env.DSH_OPENIDEA_SERVER_PORT;
  if (envPort) return parseInt(envPort, 10);
  return 18080;
}

export interface OpenideaPluginConfig {
  serverPort: number;
  serverExe: string;
  openideaExe: string;
  bridgePort: number;
  autoStartBridge: boolean;
  autoOpenProject: boolean;
}

/** 获取完整配置 */
export function getConfig(): OpenideaPluginConfig {
  return {
    openideaExe: getOpenideaExe(),
    bridgePort: getBridgePort(),
    autoStartBridge: getAutoStartBridge(),
    autoOpenProject: getAutoOpenProject(),
    serverPort: getServerPort(),
    serverExe: process.env.DSH_OPENIDEA_SERVER_EXE ?? '',
  };
}

