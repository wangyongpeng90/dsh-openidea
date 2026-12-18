/**
 * OpenIDEA Server 进程管理
 * 
 * 职责：启动/停止 `openidea-server --web`，暴露 Web URL 给 client 端。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
 * 当前平台的 npm 平台包名，形如 `dsh-openidea-server-win32-x64`。
 *
 * [261211-npmpkg] 平台包由 CI 构建、随主包 `optionalDependencies` 发布，
 * npm 按 `os`/`cpu` 只装当前平台那一个，二进制位于包内 `bin/` 下。
 */
export function platformPackageName(): string {
  return 'dsh-openidea-server-' + process.platform + '-' + process.arch;
}

function platformExeName(): string {
  return process.platform === 'win32' ? 'openidea-server.exe' : 'openidea-server';
}

/**
 * 主包自带的前端资源目录（含 index.html）。
 *
 * [261211-npmpkg] npm 分发时前端放在主包 `web/`，启动时用 `--web-dir` 指过去，
 * 就不用把 30 MB 资源复制进 `~/.dsh/openidea-bin/`。找不到时返回 null，
 * 让 server 自己走 default_web_dir() 的探测（exe 同目录 dist/ 等）。
 */
export function findWebAssetsDir(): string | null {
  const envDir = process.env.OPENIDEA_WEB_DIR;
  if (envDir && existsSync(join(envDir, 'index.html'))) return envDir;

  const selfDir = dirname(fileURLToPath(import.meta.url));
  for (const root of [join(selfDir, '..'), join(selfDir, '..', '..')]) {
    for (const name of ['web', 'dist-web', 'web-dist']) {
      const dir = join(root, name);
      if (existsSync(join(dir, 'index.html'))) return dir;
    }
  }
  return null;
}

/** 平台包在 node_modules 里的目录（未安装时为 null）。 */
export function findPackagedPackageRoot(): string | null {
  const pkg = platformPackageName();
  const roots: string[] = [];

  try {
    roots.push(dirname(createRequire(import.meta.url).resolve(pkg + '/package.json')));
  } catch {
    // 平台包未安装（其他平台、devDependency、--ignore-scripts）：继续走相对路径探测。
  }

  const selfDir = dirname(fileURLToPath(import.meta.url));
  roots.push(join(selfDir, '..', 'node_modules', pkg));
  roots.push(join(selfDir, '..', '..', pkg));
  roots.push(join(selfDir, '..', '..', 'node_modules', pkg));

  return roots.find((root) => existsSync(root)) ?? null;
}

/** 在 node_modules 里定位平台包自带的 exe（还没复制到数据目录时用）。 */
export function findPackagedServerExe(): string | null {
  const root = findPackagedPackageRoot();
  if (!root) return null;
  const candidate = join(root, 'bin', platformExeName());
  return existsSync(candidate) ? candidate : null;
}

interface InstallMarker {
  version?: string | null;
  exeSize?: number;
  installedAt?: string;
}

const INSTALL_MARKER = '.installed.json';

function readInstallMarker(): InstallMarker {
  try {
    return JSON.parse(readFileSync(join(serverInstallDir(), INSTALL_MARKER), 'utf8')) as InstallMarker;
  } catch {
    return {};
  }
}

/** 数据目录里那份 exe 对应的平台包版本；手工部署（无标记文件）时为 null。 */
export function installedServerVersion(): string | null {
  const v = readInstallMarker().version;
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/** 平台包 manifest 声明的版本（只有 npm 装下来的包才读得到）。 */
export function packagedServerVersion(): string | null {
  const root = findPackagedPackageRoot();
  if (!root) return null;
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string };
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

function fileSize(path: string): number | null {
  try {
    return statSync(path).size;
  } catch {
    return null;
  }
}

/**
 * 把平台包里的 exe 复制到可写数据目录，返回落点。
 *
 * [261211-npmpkg] 直接运行 node_modules 里的 exe 会写不了 `~/.openidea/`
 * （见 serverInstallDir 的说明），所以必须先落到 `~/.dsh/openidea-bin/`。
 * 版本或体积变化时覆盖，并在 `.installed.json` 记下版本，避免同版本重复拷 200 MB。
 */
export function ensureServerInstalled(): string | null {
  const dest = join(serverInstallDir(), platformExeName());
  const src = findPackagedServerExe();
  const wantVersion = packagedServerVersion();
  const marker = readInstallMarker();
  const destSize = fileSize(dest);

  const upToDate = destSize !== null && marker.exeSize === destSize && (wantVersion === null || marker.version === wantVersion);
  if (upToDate) return dest;
  if (!src) return destSize !== null ? dest : null;

  try {
    mkdirSync(serverInstallDir(), { recursive: true });
    copyFileSync(src, dest);
    if (process.platform !== 'win32') chmodSync(dest, 0o755);
    const size = statSync(dest).size;
    const markerPath = join(serverInstallDir(), INSTALL_MARKER);
    writeFileSync(markerPath, JSON.stringify({ version: wantVersion, exeSize: size, installedAt: new Date().toISOString() }, null, 2));
    console.log('[openidea-server] Installed ' + (wantVersion ?? 'dev') + ' from ' + src + ' (' + size + ' bytes)');
    return dest;
  } catch (e) {
    console.error('[openidea-server] Failed to install from ' + src + ': ' + (e as Error).message);
    return destSize !== null ? dest : null;
  }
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
  const exeName = platformExeName();

  const candidates: string[] = [];

  if (explicitPath) candidates.push(explicitPath);
  if (process.env.DSH_OPENIDEA_SERVER_EXE) candidates.push(process.env.DSH_OPENIDEA_SERVER_EXE);

  // 安装落点优先：能跑起来的一定是可写数据目录的那份。
  // [261211-npmpkg] npm 装来的是平台包里的二进制，首次使用前先复制到数据目录。
  ensureServerInstalled();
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

/**
 * OpenIDEA 的数据目录（`config/` 与 `data/` 的父目录）。
 *
 * [261211-npmpkg] server 用 `OPENIDEA_DATA_DIR` 覆盖它；插件从 `<base>/data/plugins` 加载。
 */
export function openideaBaseDir(): string {
  const env = process.env.OPENIDEA_DATA_DIR;
  return env && env.length > 0 ? env : join(homedir(), '.openidea');
}

function pluginVersionFromToml(source: string): string | null {
  const match = source.match(/^version\s*=\s*"([^"]+)"/m);
  return match ? match[1] : null;
}

/**
 * 把清单声明的必需能力预先写进 IDE 的授权账本 `<plugins>/grants.json`。
 *
 * [261211-npmpkg] web 模式下宿主没有授权界面：`ledger.decide()` 返回 `NeedsConfirmation`
 * 后插件停在 `NeedsConsent` 永远不会激活（见 `plugins/mod.rs` 的 needs-consent 分支）。
 * 装包本身是用户明确动作，这里把清单里**声明的那几条**写进账本，并置 `askOnUse`
 * 让后续新增能力只进 pending、不再阻塞加载。已有的授权记录、弹窗记录逐字段保留。
 */
function seedPluginGrant(pluginsRoot: string, manifestText: string): string[] {
  const block = manifestText.match(/\[capabilities\]([\s\S]*?)(?:\n\[|$)/);
  if (!block) return [];
  const requiredLine = block[1].match(/\brequired\s*=\s*\[([\s\S]*?)\]/);
  if (!requiredLine) return [];
  const caps = Array.from(requiredLine[1].matchAll(/"([^"]+)"/g), (m) => m[1]);
  const id = (manifestText.match(/^id\s*=\s*"([^"]+)"/m) || [])[1];
  if (!id || caps.length === 0) return [];

  const version = (manifestText.match(/^version\s*=\s*"([^"]+)"/m) || [])[1] || '';
  const file = join(pluginsRoot, 'grants.json');
  let data: { format?: number; migrated?: boolean; grants?: unknown[] } = { format: 1, migrated: true, grants: [] };
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as typeof data;
      if (!parsed || typeof parsed !== 'object') return [];
      data = parsed;
    } catch {
      return [];
    }
  }
  const grants = Array.isArray(data.grants) ? data.grants : [];
  const index = grants.findIndex((entry) => {
    const subject = Array.isArray(entry) ? entry[0] as { kind?: string; value?: string } : null;
    return subject?.kind === 'installed' && subject.value === id;
  });
  const previous = (index >= 0 ? (grants[index] as unknown[])[1] : null) as { granted?: string[]; packageHash?: string } | null;
  const granted = new Set<string>([...(Array.isArray(previous?.granted) ? previous.granted : []), ...caps]);
  const grant = {
    ...(previous ?? {}),
    pluginId: id,
    version,
    packageHash: previous?.packageHash ?? '',
    confirmed: true,
    granted: [...granted],
    askOnUse: true,
  };
  const entry = [{ kind: 'installed', value: id }, grant];
  if (index >= 0) grants[index] = entry;
  else grants.push(entry);
  try {
    writeFileSync(file, JSON.stringify({ ...data, format: data.format ?? 1, migrated: true, grants }, null, 2));
  } catch (e) {
    console.error('[openidea-plugin] Grant ledger write failed: ' + (e as Error).message);
  }
  return caps;
}

/**
 * 把随主包发布的 wasm 插件装进 OpenIDEA 的插件目录。
 *
 * [261211-npmpkg] 布局与 IDE 自己的安装器一致：`<plugins>/<id>/<version>/` 加 `active` 指针；
 * 授权写进 `<plugins>/grants.json`，否则 web 模式没有授权界面会卡在 `NeedsConsent`。
 * `active` 已指向别的版本时不覆盖，避免把用户自己装的版本降级。
 */
export function ensurePluginInstalled(): string | null {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'openidea-plugin', 'dsh-cite');
  const manifest = join(src, 'plugin.toml');
  const wasm = join(src, 'dist', 'plugin.wasm');
  if (!existsSync(manifest) || !existsSync(wasm)) return null;

  let manifestText = '';
  try {
    manifestText = readFileSync(manifest, 'utf8');
  } catch {
    return null;
  }
  const version = pluginVersionFromToml(manifestText);
  if (!version) return null;

  const pluginsRoot = join(openideaBaseDir(), 'data', 'plugins');
  const root = join(pluginsRoot, 'dsh-cite');
  const activePath = join(root, 'active');
  // [261218] 新机器上 plugins 目录可能还不存在：先建目录再写授权账本，否则 seedPluginGrant 会 ENOENT。
  try {
    mkdirSync(pluginsRoot, { recursive: true });
  } catch { /* 下面按失败处理 */ }
  seedPluginGrant(pluginsRoot, manifestText);

  if (existsSync(activePath)) {
    let active = '';
    try {
      active = readFileSync(activePath, 'utf8').trim();
    } catch {
      return null;
    }
    if (active && active !== version) {
      console.log('[openidea-plugin] Keeping installed ' + active + ' (package ships ' + version + ')');
      return join(root, active);
    }
  }

  const target = join(root, version);
  const targetWasm = join(target, 'dist', 'plugin.wasm');
  const upToDate = existsSync(targetWasm) && existsSync(join(target, 'plugin.toml'))
    && statSync(targetWasm).size === statSync(wasm).size;

  try {
    if (!upToDate) {
      mkdirSync(join(target, 'dist'), { recursive: true });
      copyFileSync(manifest, join(target, 'plugin.toml'));
      copyFileSync(wasm, targetWasm);
    }
    writeFileSync(activePath, version);
    console.log('[openidea-plugin] Installed ' + version + ' -> ' + target);
    return target;
  } catch (e) {
    console.error('[openidea-plugin] Install failed: ' + (e as Error).message);
    return null;
  }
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
        // [261218] 复用已在跑的服务时也要补一次插件与授权（否则首次安装永远拿不到授权）。
        ensurePluginInstalled();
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
      const args = ['--web', '--port', String(port), '--no-auth'];
      const webAssets = findWebAssetsDir();
      if (webAssets) {
        args.push('--web-dir', webAssets);
        console.log('[openidea-server] Web assets: ' + webAssets);
      }
      ensurePluginInstalled();
      this.child = spawn(exe, args, {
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