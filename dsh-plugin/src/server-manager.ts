/**
 * OpenIDEA Server 进程管理
 * 
 * 职责：启动/停止 `openidea-server --web`，暴露 Web URL 给 client 端。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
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
 * 可执行文件与前端资源的落地目录（用户数据目录下）。
 *
 * [261207-6jwc4v] 为什么不放在仓库里：server 会往 `~/.openidea/` 写信任记录、
 * 索引缓存、最近项目。当 exe 位于某些受管控的源码目录（例如带有
 * `Everyone: Deny DeleteSubdirectoriesAndFiles` ACL 的目录树）时，进程写这些
 * 文件会一律得到 `os error 5 拒绝访问` —— 表现就是「点了信任项目没反应」、
 * 「索引缓存每次重建」。放到用户数据目录后一切正常。
 */
export function serverInstallDir(): string {
  const base = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(base, 'openidea-bin');
}

/**
 * 探测 openidea-server 可执行文件
 *
 * 优先顺序：
 * 1. 显式指定（参数）
 * 2. DSH_OPENIDEA_SERVER_EXE 环境变量
 * 3. 用户数据目录 ~/.dsh/openidea-bin/（安装落点，见 serverInstallDir）
 * 4. 项目构建产物（开发时用：debug 优先于 release，debug 迭代快）
 */
export function findServerExe(explicitPath?: string): string | null {
  const exeName = process.platform === 'win32' ? 'openidea-server.exe' : 'openidea-server';

  const candidates: string[] = [];

  if (explicitPath) candidates.push(explicitPath);
  if (process.env.DSH_OPENIDEA_SERVER_EXE) candidates.push(process.env.DSH_OPENIDEA_SERVER_EXE);

  // 安装落点优先：能跑起来的一定是可写数据目录的那份。
  candidates.push(join(serverInstallDir(), exeName));

  // 开发时直接指向构建产物。
  const repoRoot = resolve(process.cwd(), '..');
  candidates.push(resolve(repoRoot, 'openidea', 'target', 'debug', exeName));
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

