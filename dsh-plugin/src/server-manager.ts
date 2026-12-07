/**
 * OpenIDEA Server 进程管理
 * 
 * 职责：启动/停止 `openidea-server --web`，暴露 Web URL 给 client 端。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { get } from 'node:http';

export interface ServerManagerOptions {
  /** 显式指定 openidea-server.exe 路径 */
  explicitPath?: string;
  /** 启动端口 */
  port?: number;
  /** 启动超时（毫秒） */
  startupTimeout?: number;
}

export type ServerStatus =
  | { state: 'stopped' }
  | { state: 'starting'; port: number; startedAt: number }
  | { state: 'running'; pid: number; port: number; startedAt: number }
  | { state: 'external'; port: number; startedAt: number }
  | { state: 'error'; error: Error };

/**
 * 探测 openidea-server.exe
 * 
 * 优先顺序：
 * 1. 显式指定（DSH_OPENIDEA_SERVER_EXE 环境变量）
 * 2. 项目构建产物 target/release/openidea-server.exe
 */
export function findServerExe(explicitPath?: string): string | null {
  const exeName = process.platform === 'win32' ? 'openidea-server.exe' : 'openidea-server';
  
  const candidates: string[] = [];
  
  if (explicitPath) candidates.push(explicitPath);
  if (process.env.DSH_OPENIDEA_SERVER_EXE) candidates.push(process.env.DSH_OPENIDEA_SERVER_EXE);
  
  // 项目构建产物（我们在编译时用的目录）
  const repoRoot = resolve(process.cwd(), '..');
  candidates.push(resolve(repoRoot, 'openidea', 'target', 'release', exeName));
  candidates.push(resolve(repoRoot, 'openidea', 'src-tauri', 'target', 'release', exeName));
  candidates.push(resolve(repoRoot, 'openidea-bin', exeName));
  
  for (const c of candidates) {
    try {
      if (existsSync(c)) return c;
    } catch {
      // ignore
    }
  }
  return null;
}

export class ServerManager {
  private child: ChildProcess | null = null;
  private status: ServerStatus = { state: 'stopped' };
  private options: Required<ServerManagerOptions>;

  constructor(opts: ServerManagerOptions = {}) {
    this.options = {
      explicitPath: opts.explicitPath ?? process.env.DSH_OPENIDEA_SERVER_EXE ?? '',
      port: opts.port ?? 18080,
      startupTimeout: opts.startupTimeout ?? 30000,
    };
  }

  async start(cwd?: string): Promise<void> {
    if (this.status.state === 'running' || this.status.state === 'starting') return;

    const port = this.options.port;
    this.status = { state: 'starting', port, startedAt: Date.now() };
    console.log('[openidea-server] Starting on port ' + port + '...');

    try {
      // 1. 先看端口是否已被外部占用
      if (await this.ping(port)) {
        console.log('[openidea-server] Server already running on port ' + port);
        this.status = { state: 'external', port, startedAt: Date.now() };
        return;
      }

      // 2. 找 exe
      const exe = findServerExe(this.options.explicitPath);
      if (!exe) {
        throw new Error(
          'openidea-server.exe not found. Set DSH_OPENIDEA_SERVER_EXE env var or build it: ' +
          'cd openidea && cargo build --release --bin openidea-server'
        );
      }

      console.log('[openidea-server] Using exe: ' + exe);

      // 3. spawn
      this.child = spawn(exe, ['--web', '--port', String(port), '--no-auth'], {
        cwd: cwd ?? process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const pid = this.child.pid!;

      this.child.stdout?.on('data', (d) => console.log('[openidea-server:' + pid + '] ' + d.toString().trim()));
      this.child.stderr?.on('data', (d) => console.error('[openidea-server:' + pid + '] ' + d.toString().trim()));

      this.child.on('error', (err) => {
        console.error('[openidea-server] Child error: ' + err.message);
        this.status = { state: 'error', error: err };
      });

      this.child.on('close', (code, signal) => {
        console.log('[openidea-server] Exited (code=' + code + ', signal=' + signal + ')');
        this.child = null;
        if (this.status.state === 'running') {
          this.status = { state: 'stopped' };
        }
      });

      // 4. 等就绪
      const t0 = Date.now();
      while (Date.now() - t0 < this.options.startupTimeout) {
        await new Promise(r => setTimeout(r, 500));
        if (await this.ping(port)) {
          this.status = { state: 'running', pid, port, startedAt: Date.now() };
          console.log('[openidea-server] Ready (pid=' + pid + ', port=' + port + ')');
          return;
        }
      }
      throw new Error('openidea-server failed to start within ' + this.options.startupTimeout + 'ms');
    } catch (e) {
      this.stop();
      this.status = { state: 'error', error: e as Error };
      throw e;
    }
  }

  stop(): void {
    if (this.child) {
      console.log('[openidea-server] Stopping (pid=' + this.child.pid + ')');
      try { this.child.kill('SIGTERM'); } catch { /* ignore */ }
      this.child = null;
    }
    if (this.status.state === 'running' || this.status.state === 'starting') {
      this.status = { state: 'stopped' };
    }
  }

  async ping(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const req = get('http://127.0.0.1:' + port + '/', (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.setTimeout(2000, () => { req.destroy(); resolve(false); });
    });
  }

  getStatus(): ServerStatus {
    return this.status;
  }

  getWebUrl(): string {
    return 'http://127.0.0.1:' + this.options.port + '/';
  }

  getPort(): number {
    return this.options.port;
  }

  dispose(): void {
    this.stop();
  }
}

