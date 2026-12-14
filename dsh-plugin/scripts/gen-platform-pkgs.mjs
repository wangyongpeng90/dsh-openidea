#!/usr/bin/env node
/**
 * 生成 / 校验 openidea-server 的 6 个平台 npm 包。
 *
 * 用法：
 *   node scripts/gen-platform-pkgs.mjs                 # 写 manifest，并从 --from 里的 .gz 解出 bin/
 *   node scripts/gen-platform-pkgs.mjs --check         # 只校验：manifest 与主包版本、optionalDependencies 一致性
 *   node scripts/gen-platform-pkgs.mjs --from <dir>    # 指定 CI 产物目录（默认自动探测）
 *
 * 产物命名（与 release / CI 一致）：
 *   openidea-server-<os>-<arch>.gz        解压为 bin/openidea-server[.exe]
 *   openidea-server-<os>-<arch>.gz.sha256 存在时做校验
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const NPM_ROOT = join(PKG_ROOT, 'npm');

const PLATFORMS = [
  { os: 'win32', cpu: 'x64' },
  { os: 'win32', cpu: 'arm64' },
  { os: 'linux', cpu: 'x64' },
  { os: 'linux', cpu: 'arm64' },
  { os: 'darwin', cpu: 'x64' },
  { os: 'darwin', cpu: 'arm64' },
];

const argv = process.argv.slice(2);
const checkOnly = argv.includes('--check');
const fromArg = (() => { const i = argv.indexOf('--from'); return i >= 0 ? argv[i + 1] : null; })();

const mainPkg = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf8'));
const VERSION = mainPkg.version;

const pkgName = (p) => 'dsh-openidea-server-' + p.os + '-' + p.cpu;
const exeName = (p) => (p.os === 'win32' ? 'openidea-server.exe' : 'openidea-server');
const gzName = (p) => 'openidea-server-' + p.os + '-' + p.cpu + '.gz';

function manifest(p) {
  return {
    name: pkgName(p),
    version: VERSION,
    description: 'openidea-server binary for ' + p.os + '-' + p.cpu + ' (OpenIDEA integration for DeepSeek Harness)',
    os: [p.os],
    cpu: [p.cpu],
    files: ['bin'],
    license: mainPkg.license,
    repository: { type: 'git', url: 'git+https://github.com/wangyongpeng90/dsh-openidea.git', directory: 'dsh-plugin/npm/' + pkgName(p) },
    engines: { node: '>=20' },
    publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
  };
}

function detectFromDir() {
  if (fromArg) return resolve(fromArg);
  const guessed = [
    join(PKG_ROOT, '..', 'release-assets'),
    join(PKG_ROOT, '..', '_rust-setup', 'ci-artifacts'),
    join(PKG_ROOT, '..', 'dist-bin'),
  ];
  return guessed.find((d) => existsSync(d)) ?? null;
}

function verifyChecksum(gzPath) {
  const shaPath = gzPath + '.sha256';
  if (!existsSync(shaPath)) return 'no-sha256';
  const expected = readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0].toLowerCase();
  const actual = createHash('sha256').update(readFileSync(gzPath)).digest('hex');
  if (expected !== actual) throw new Error('sha256 mismatch: expected ' + expected + ', got ' + actual);
  return 'sha256-ok';
}

const problems = [];
const optional = mainPkg.optionalDependencies ?? {};

for (const p of PLATFORMS) {
  const name = pkgName(p);
  const dir = join(NPM_ROOT, name);
  const file = join(dir, 'package.json');

  if (!checkOnly) {
    mkdirSync(join(dir, 'bin'), { recursive: true });
    writeFileSync(file, JSON.stringify(manifest(p), null, 2) + '\n');
  }

  if (!existsSync(file)) { problems.push(name + ': manifest 缺失'); continue; }
  const written = JSON.parse(readFileSync(file, 'utf8'));
  if (written.version !== VERSION) problems.push(name + ': version=' + written.version + ' 与主包 ' + VERSION + ' 不一致');
  if (optional[name] !== written.version) problems.push(name + ': 主包 optionalDependencies=' + String(optional[name]) + '，应为该包自身版本 ' + written.version);

  if (checkOnly) { console.log('[check] ' + name + ' v' + written.version + ' os=' + written.os + ' cpu=' + written.cpu); continue; }

  const from = detectFromDir();
  const gz = from ? join(from, gzName(p)) : null;
  if (gz && existsSync(gz)) {
    const sum = verifyChecksum(gz);
    const out = join(dir, 'bin', exeName(p));
    writeFileSync(out, gunzipSync(readFileSync(gz)));
    if (p.os !== 'win32') chmodSync(out, 0o755);
    console.log('[gen] ' + name + ' <- ' + gzName(p) + ' (' + sum + ')');
  } else {
    console.log('[gen] ' + name + ' manifest only（未找到 ' + gzName(p) + '）');
  }
}

const extra = Object.keys(optional).filter((k) => !PLATFORMS.some((p) => pkgName(p) === k));
for (const k of extra) problems.push('主包 optionalDependencies 有意外条目: ' + k);

if (problems.length > 0) {
  console.error('\n发现 ' + problems.length + ' 个问题：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('\n' + (checkOnly ? '校验通过' : '生成完成') + '：6 个平台包，版本 ' + VERSION);