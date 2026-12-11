/**
 * Bridge Server 进程管理
 * 
 * 路径探测优先级（支持两种运行环境）：
 *   A. 插件自带：<plugin-root>/bridge-dist/index.js（已构建，直接跑）
 *   B. 开发环境：<repo>/bridge/dist/index.js（已构建）
 *   C. 开发环境：<repo>/bridge/src/index.ts（需 tsx）
 */

import { spawn, ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { getBridgePort, getAutoStartBridge } from './config.js';
import { WebSocket } from 'ws';

export interface BridgeManagerOptions {
  autoStart?: boolean;
  port?: number;
  startupTimeout?: number;
  bridgeDir?: string;
}

export type BridgeStatus = 
  | { state: 'stopped' }
  | { state: 'starting'; startedAt: number }
  | { state: 'running'; pid: number; port: number; startedAt: number }
  | { state: 'external'; port: number; startedAt: number }
  | { state: 'error'; error: Error };

interface BridgeEntry {
  /** 启动命令的文件 */
  entry: string;
  /** 是否需要 tsx 加载 .ts */
  needsTsx: boolean;
  /** 工作目录 */
  cwd: string;
}

/**
 * 探测 bridge 入口文件
 * 
 * 在 dist/ 下运行时，import.meta.url 是 .../plugin/dist/bridge-manager.js，
 * 所以 <plugin-root> = dirname(dirname(url)) = .../plugin
 */
function detectBridgeEntry(): BridgeEntry | null {
  const here = dirname(fileURLToPath(import.meta.url)); // .../plugin/dist
  const pluginRoot = resolve(here, '..');               // .../plugin
  const repoRoot = resolve(pluginRoot, '..');            // 开发环境的仓库根

  const candidates: BridgeEntry[] = [
    // A. 插件自带（打包版）
    { entry: resolve(pluginRoot, 'bridge-dist', 'index.js'), needsTsx: false, cwd: resolve(pluginRoot, 'bridge-dist') },
    // B. 开发环境：已构建
    { entry: resolve(repoRoot, 'bridge', 'dist', 'index.js'), needsTsx: false, cwd: resolve(repoRoot, 'bridge') },
    // C. 开发环境：源码
    { entry: resolve(repoRoot, 'bridge', 'src', 'index.ts'), needsTsx: true, cwd: resolve(repoRoot, 'bridge') },
    // D. 从当前工作目录
    { entry: resolve(process.cwd(), 'bridge', 'dist', 'index.js'), needsTsx: false, cwd: resolve(process.cwd(), 'bridge') },
  ];

  for (const c of candidates) {
    try {
      if (existsSync(c.entry)) return c;
    } catch {
      // ignore
    }
  }
  return null;
}

export class BridgeManager {
  private child: ChildProcess | null = null;
  private status: BridgeStatus = { state: 'stopped' };
  private options: Required<Omit<BridgeManagerOptions, 'bridgeDir'>> & { bridgeDir?: string };

  constructor(opts: BridgeManagerOptions = {}) {
    this.options = {
      autoStart: opts.autoStart ?? getAutoStartBridge(),
      port: opts.port ?? getBridgePort(),
      startupTimeout: opts.startupTimeout ?? 10000,
      bridgeDir: opts.bridgeDir,
    };
  }

  /** 探测得到的入口（诊断用） */
  getEntryInfo(): BridgeEntry | null {
    return detectBridgeEntry();
  }

  async start(): Promise<void> {
    if (this.status.state === 'running' || this.status.state === 'starting') {
      return;
    }

    const port = this.options.port;
    this.status = { state: 'starting', startedAt: Date.now() };
    console.log('[bridge-manager] Starting bridge on port ' + port + '...');

    try {
      // 1. 已存在外部 bridge？
      if (await this.ping(port)) {
        console.log('[bridge-manager] Bridge already running on port ' + port + ' (external)');
        this.status = { state: 'external', port, startedAt: Date.now() };
        return;
      }

      // 2. 探测入口
      const info = detectBridgeEntry();
      if (!info) {
        throw new Error(
          'Bridge entry not found. Expected one of: ' +
          '<plugin>/bridge-dist/index.js, <repo>/bridge/dist/index.js, <repo>/bridge/src/index.ts'
        );
      }

      console.log('[bridge-manager] Using entry: ' + info.entry + ' (tsx=' + info.needsTsx + ')');

      // 3. spawn
      const nodeExe = process.execPath;
      const args = info.needsTsx
        ? ['--import', 'tsx', info.entry]
        : [info.entry];

      this.child = spawn(nodeExe, args, {
        cwd: info.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          BRIDGE_PORT: String(port),
        },
      });

      const pid = this.child.pid!;
      this.child.stdout?.on('data', (d) => console.log('[bridge:' + pid + '] ' + d.toString().trim()));
      this.child.stderr?.on('data', (d) => console.error('[bridge:' + pid + '] ' + d.toString().trim()));

      this.child.on('error', (err: Error) => {
        console.error('[bridge-manager] Child error: ' + err.message);
        this.status = { state: 'error', error: err };
      });

      this.child.on('close', (code: number | null, signal: string | null) => {
        console.log('[bridge-manager] Child exited (code=' + code + ', signal=' + signal + ')');
        this.child = null;
        if (this.status.state === 'running') {
          this.status = { state: 'stopped' };
        }
      });

      // 4. 等就绪
      const t0 = Date.now();
      while (Date.now() - t0 < this.options.startupTimeout) {
        await new Promise<void>((r) => setTimeout(r, 400));
        if (await this.ping(port)) {
          this.status = { state: 'running', pid, port, startedAt: Date.now() };
          console.log('[bridge-manager] Bridge ready (pid=' + pid + ', port=' + port + ')');
          return;
        }
      }

      this.stop();
      throw new Error('Bridge failed to start within ' + this.options.startupTimeout + 'ms');
    } catch (error) {
      this.status = { state: 'error', error: error as Error };
      throw error;
    }
  }

  stop(): void {
    if (this.child) {
      console.log('[bridge-manager] Stopping bridge (pid=' + this.child.pid + ')');
      try { this.child.kill('SIGTERM'); } catch { /* ignore */ }
      this.child = null;
    }
    if (this.status.state === 'running' || this.status.state === 'starting') {
      this.status = { state: 'stopped' };
    }
  }

  private async ping(port: number): Promise<boolean> {
    return new Promise<boolean>((res) => {
      const ws = new WebSocket('ws://127.0.0.1:' + port + '/?role=dsh');
      const to = setTimeout(() => {
        ws.removeAllListeners();
        try { ws.terminate(); } catch { /* ignore */ }
        res(false);
      }, 2000);
      ws.on('open', () => {
        clearTimeout(to);
        try { ws.close(); } catch { /* ignore */ }
        res(true);
      });
      ws.on('error', () => {
        clearTimeout(to);
        res(false);
      });
    });
  }

  async healthCheck(): Promise<boolean> {
    return this.ping(this.options.port);
  }

  getStatus(): BridgeStatus {
    return this.status;
  }

  getBridgeUrl(): string {
    return 'ws://127.0.0.1:' + this.options.port;
  }

  dispose(): void {
    this.stop();
  }
}
