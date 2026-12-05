/**
 * OpenIDEA 启动器
 * 
 * - 找到 openidea 可执行文件（优先配置，其次常见位置）
 * - spawn 启动，传入项目路径
 * - 跟踪子进程状态
 */

import { spawn, ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve, isAbsolute, join } from 'node:path';

export interface LauncherOptions {
  /** 显式指定 openidea.exe 路径（优先级最高） */
  explicitPath?: string;
  /** 项目根目录（用于探测 openidea/ 子模块里的构建产物） */
  projectRoot?: string;
  /** PATH 里的应用名 */
  binName?: string;
}

export interface LaunchOptions {
  projectPath: string;
  extraArgs?: string[];
  detached?: boolean;
}

export interface LaunchedProcess {
  pid: number;
  exePath: string;
  projectPath: string;
  child: ChildProcess;
}

export type LauncherState =
  | { state: 'idle' }
  | { state: 'starting'; exePath: string; projectPath: string; startedAt: number }
  | { state: 'running'; pid: number; exePath: string; projectPath: string; startedAt: number }
  | { state: 'error'; error: Error };

/**
 * 探测 openidea 可执行文件（只返回真实存在或显式指定的路径）
 * 
 * 优先级：
 * 1. explicitPath
 * 2. 环境变量 DSH_OPENIDEA_EXE
 * 3. <projectRoot>/openidea/src-tauri/target/release/openidea[.exe]
 * 4. <projectRoot>/openidea/src-tauri/target/debug/openidea[.exe]
 * 
 * 不查询 PATH —— 因为无法可靠判断 PATH 里的程序是否存在，
 * 交给 spawning 阶段通过 'error' 事件反馈。
 */
export function findOpenideaExe(opts: LauncherOptions = {}): string | null {
  const isWin = process.platform === 'win32';
  const exeName = isWin ? 'openidea.exe' : 'openidea';

  const candidates: string[] = [];

  if (opts.explicitPath) {
    candidates.push(isAbsolute(opts.explicitPath) ? opts.explicitPath : resolve(opts.explicitPath));
  }

  if (process.env.DSH_OPENIDEA_EXE) {
    candidates.push(process.env.DSH_OPENIDEA_EXE);
  }

  const projRoot = opts.projectRoot || process.cwd();
  const tauriDir = join(projRoot, 'openidea', 'src-tauri', 'target');
  candidates.push(join(tauriDir, 'release', exeName));
  candidates.push(join(tauriDir, 'debug', exeName));

  for (const c of candidates) {
    try {
      if (existsSync(c) && statSync(c).isFile()) {
        return c;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export class OpenideaLauncher {
  private opts: LauncherOptions;
  private current: ChildProcess | null = null;
  private state: LauncherState = { state: 'idle' };

  constructor(opts: LauncherOptions = {}) {
    this.opts = opts;
  }

  resolveExe(): string | null {
    return findOpenideaExe(this.opts);
  }

  getState(): LauncherState {
    return this.state;
  }

  isRunning(): boolean {
    return this.state.state === 'running';
  }

  /**
   * 启动 openidea（异步）
   * 
   * 与 spawn() 不同，本方法会等一段极短窗口以捕获"立即失败"（如 ENOENT），
   * 然后把真实错误返回给调用者，而不是通过未捕获异常崩溃。
   */
  launch(opt: LaunchOptions): Promise<LaunchedProcess> {
    return new Promise((resolveP, reject) => {
      const exePath = this.resolveExe();
      if (!exePath) {
        const err = new Error(
          'openidea 可执行文件未找到。请：\n' +
          '  1. 在 openidea/src-tauri 下执行 cargo build --release，或\n' +
          '  2. 设置环境变量 DSH_OPENIDEA_EXE 指向 openidea.exe'
        );
        this.state = { state: 'error', error: err };
        reject(err);
        return;
      }

      const args = [opt.projectPath, ...(opt.extraArgs ?? [])];

      console.log(`[launcher] Spawning: ${exePath} ${args.join(' ')}`);

      let child: ChildProcess;
      try {
        child = spawn(exePath, args, {
          detached: opt.detached ?? false,
          stdio: 'ignore',
        });
      } catch (e) {
        const err = e instanceof Error ? e : new Error(String(e));
        this.state = { state: 'error', error: err };
        reject(err);
        return;
      }

      // 失败状态（如 ENOENT）会通过 'error' 事件报出，捕捉并 reject
      let settled = false;
      const settleSuccess = (pid: number) => {
        if (settled) return;
        settled = true;
        this.current = child;
        this.state = {
          state: 'running',
          pid,
          exePath,
          projectPath: opt.projectPath,
          startedAt: Date.now(),
        };
        resolveP({ pid, exePath, projectPath: opt.projectPath, child });
      };

      child.once('error', (err) => {
        if (settled) {
          console.error(`[launcher] openidea error (after start): ${err.message}`);
          this.state = { state: 'error', error: err };
          return;
        }
        settled = true;
        this.state = { state: 'error', error: err };
        reject(err);
      });

      child.once('spawn', () => {
        // 'spawn' 表示成功进入运行态
        if (child.pid) settleSuccess(child.pid);
      });

      // 兜底：如果 Node 版本不支持 'spawn' 事件（旧版本），用 pid 检查
      if (!(child as any).pid && typeof setImmediate === 'function') {
        setImmediate(() => {
          if (!settled) {
            if (child.pid) {
              settleSuccess(child.pid);
            } else {
              const err = new Error('spawn produced no pid (ENOENT?)');
              this.state = { state: 'error', error: err };
              reject(err);
            }
          }
        });
      } else if (child.pid) {
        // Node 会在 spawn 成功时同步给 pid；直接成功
        settleSuccess(child.pid);
      }

      child.on('exit', (code, signal) => {
        console.log(`[launcher] openidea exited (pid=${child.pid}, code=${code}, signal=${signal})`);
        if (this.current === child) {
          this.current = null;
          this.state = { state: 'idle' };
        }
      });
    });
  }

  async kill(timeoutMs: number = 3000): Promise<void> {
    if (!this.current || !this.current.pid) return;
    const child = this.current;
    child.kill('SIGTERM');

    const exited = new Promise<boolean>((resolve_) => {
      const t = setTimeout(() => resolve_(false), timeoutMs);
      child.once('exit', () => { clearTimeout(t); resolve_(true); });
    });

    if (!(await exited)) {
      try { child.kill('SIGKILL'); } catch {}
    }
    this.current = null;
  }

  dispose(): void {
    if (this.current) {
      try { this.current.kill('SIGTERM'); } catch {}
      this.current = null;
    }
  }
}
