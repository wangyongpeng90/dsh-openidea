/**
 * Bridge Server 进程管理
 * 
 * - 自动启动 bridge server（如果 autoStartBridge=true）
 * - 健康检查（ping 端口）
 * - 清理子进程（插件卸载时）
 */

import { spawn, ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { getBridgePort, getAutoStartBridge } from './config.js';
import { WebSocket } from 'ws';

export interface BridgeManagerOptions {
  /** 自动启动？默认 true */
  autoStart?: boolean;
  /** bridge server 端口，默认 3081 */
  port?: number;
  /** bridge 启动超时（毫秒），默认 10000 */
  startupTimeout?: number;
  /** bridge 源码根目录（默认为本文件上两级的 ../../bridge） */
  bridgeDir?: string;
}

export type BridgeStatus = 
  | { state: 'stopped' }
  | { state: 'starting'; startedAt: number }
  | { state: 'running'; pid: number; port: number; startedAt: number }
  | { state: 'external'; port: number; startedAt: number }
  | { state: 'error'; error: Error };

/** 探测 bridge 目录（are we inside dsh-plugin/src/ ?） */
function detectBridgeDir(): string {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    // 从 src/bridge-manager.ts → 上两级 → 项目根 → bridge
    const candidates = [
      resolve(here, '..', '..', 'bridge'),
      resolve(here, '..', 'bridge'),
      resolve(process.cwd(), 'bridge'),
    ];
    for (const c of candidates) {
      if (existsSync(c)) return c;
    }
  } catch {
    // ignore
  }
  return resolve(process.cwd(), 'bridge');
}

export class BridgeManager {
  private child: ChildProcess | null = null;
  private status: BridgeStatus = { state: 'stopped' };
  private options: Required<BridgeManagerOptions>;

  constructor(opts: BridgeManagerOptions = {}) {
    this.options = {
      autoStart: opts.autoStart ?? getAutoStartBridge(),
      port: opts.port ?? getBridgePort(),
      startupTimeout: opts.startupTimeout ?? 10000,
      bridgeDir: opts.bridgeDir ?? detectBridgeDir(),
    };
  }

  get bridgeDir(): string {
    return this.options.bridgeDir;
  }

  async start(): Promise<void> {
    if (this.status.state === 'running' || this.status.state === 'starting') {
      return;
    }

    const port = this.options.port;
    this.status = { state: 'starting', startedAt: Date.now() };
    console.log(`[bridge-manager] Starting bridge on port ${port} (dir=${this.options.bridgeDir})...`);

    try {
      // 先检查端口是否已开（可能是外部已经启动）
      if (await this.ping(port)) {
        console.log(`[bridge-manager] Bridge already running on port ${port} (external)`);
        this.status = { state: 'external', port, startedAt: Date.now() };
        return;
      }

      // 用 process.execPath（当前 node 可执行文件）避免 PATH 问题
      const nodeExe = process.execPath;
      const bridgeDir = this.options.bridgeDir;

      // 优先用已构建的 dist/index.js；否则用 tsx 跑 src/index.ts
      const distEntry = resolve(bridgeDir, 'dist', 'index.js');
      const srcEntry = resolve(bridgeDir, 'src', 'index.ts');
      const useDist = existsSync(distEntry);
      const entry = useDist ? distEntry : srcEntry;
      const args = useDist
        ? [entry]
        : ['--import', 'tsx', entry];

      console.log(`[bridge-manager] Spawning: ${nodeExe} ${args.join(' ')}`);

      this.child = spawn(nodeExe, args, {
        cwd: bridgeDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          BRIDGE_PORT: String(port),
        },
        // Windows 上配合 execPath 一般无需 shell，但如果 entry 路径含空格才需要
      });

      const pid = this.child.pid!;
      this.child.stdout?.on('data', (d) => console.log(`[bridge:${pid}] ${d.toString().trim()}`));
      this.child.stderr?.on('data', (d) => console.error(`[bridge:${pid}] ${d.toString().trim()}`));

      this.child.on('error', (err) => {
        console.error(`[bridge-manager] Child error: ${err.message}`);
        this.status = { state: 'error', error: err };
      });

      this.child.on('close', (code, signal) => {
        console.log(`[bridge-manager] Child exited (code=${code}, signal=${signal})`);
        this.child = null;
        if (this.status.state === 'running') {
          this.status = { state: 'stopped' };
        }
      });

      // 等待就绪
      const t0 = Date.now();
      while (Date.now() - t0 < this.options.startupTimeout) {
        await new Promise((r) => setTimeout(r, 400));
        if (await this.ping(port)) {
          this.status = { state: 'running', pid, port, startedAt: Date.now() };
          console.log(`[bridge-manager] Bridge ready (pid=${pid}, port=${port})`);
          return;
        }
      }

      this.stop();
      throw new Error(`Bridge failed to start within ${this.options.startupTimeout}ms`);
    } catch (error) {
      this.status = { state: 'error', error: error as Error };
      throw error;
    }
  }

  stop(): void {
    if (this.child) {
      console.log(`[bridge-manager] Stopping bridge (pid=${this.child.pid})`);
      try {
        this.child.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.child = null;
    }
    if (this.status.state === 'running' || this.status.state === 'starting') {
      this.status = { state: 'stopped' };
    }
  }

  private async ping(port: number): Promise<boolean> {
    return new Promise((resolve_) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?role=dsh`);
      const to = setTimeout(() => {
        ws.removeAllListeners();
        try { ws.terminate(); } catch {}
        resolve_(false);
      }, 2000);

      ws.on('open', () => {
        clearTimeout(to);
        try { ws.close(); } catch {}
        resolve_(true);
      });
      ws.on('error', () => {
        clearTimeout(to);
        resolve_(false);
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
    return `ws://127.0.0.1:${this.options.port}`;
  }

  dispose(): void {
    this.stop();
  }
}
