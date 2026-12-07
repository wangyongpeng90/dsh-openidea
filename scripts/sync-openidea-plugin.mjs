#!/usr/bin/env node
/**
 * [261207-6jwc4v] 把我们的 OpenIDEA 插件同步进 submodule 的插件目录。
 *
 * 为什么需要这一步：openidea/ 是 git submodule，我们的插件不能提交进去
 * （否则 submodule 永远是脏的，升级时也会冲突）。但插件又必须出现在
 * openidea/plugins/ 下才能被 IDE 加载。
 *
 * 于是：插件源码放在我们仓库的 openidea-plugin/，构建前复制进来。
 * 这是「源码归属干净」与「开箱即用」之间的折中，详见
 * docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md。
 *
 * 用法：
 *   node scripts/sync-openidea-plugin.mjs           # 复制
 *   node scripts/sync-openidea-plugin.mjs --check   # 只检查是否已同步（CI 用）
 *   node scripts/sync-openidea-plugin.mjs --clean   # 移除已同步的副本
 */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');

/** 我们的插件源码目录（不随 submodule 走）。 */
const SOURCE = join(repo, 'openidea-plugin', 'dsh-cite');
/** 落进 submodule 的位置：与内置插件平级，但单独一个 dsh/ 分组。 */
const TARGET = join(repo, 'openidea', 'plugins', 'dsh', 'dsh-cite');

/**
 * 不该复制的东西：依赖、本地状态、中间产物。
 *
 * [261207-6jwc4v] 注意：**dist/ 必须复制**——plugin.toml 里写着
 * `wasm = "dist/plugin.wasm"`，那才是插件的本体。把 dist 排除掉会让
 * 同步出一个没有 wasm 的空壳插件。
 */
const SKIP = new Set(['node_modules', 'target', '.git']);

/** 递归收集 <相对路径, mtime+size> 快照，用于判断是否需要重新复制。 */
function snapshot(dir, base = dir, out = new Map()) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) snapshot(full, base, out);
    else out.set(full.slice(base.length + 1), stat.size + ':' + stat.mtimeMs);
  }
  return out;
}

/** 两个快照是否等价。 */
function same(a, b) {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

const mode = process.argv[2] ?? '';

if (!existsSync(SOURCE)) {
  console.error('❌ 找不到插件源码：' + SOURCE);
  process.exit(1);
}

if (mode === '--clean') {
  if (existsSync(TARGET)) {
    rmSync(TARGET, { recursive: true, force: true });
    console.log('🧹 已移除 ' + TARGET);
  } else {
    console.log('已经是干净的');
  }
  process.exit(0);
}

const source = snapshot(SOURCE);
const target = existsSync(TARGET) ? snapshot(TARGET) : new Map();
const upToDate = same(source, target);

if (mode === '--check') {
  if (upToDate) {
    console.log('✅ 插件已同步');
    process.exit(0);
  }
  console.error('❌ 插件未同步，请运行 node scripts/sync-openidea-plugin.mjs');
  process.exit(1);
}

if (upToDate) {
  console.log('✅ 插件已是最新，跳过复制');
  process.exit(0);
}

mkdirSync(dirname(TARGET), { recursive: true });
rmSync(TARGET, { recursive: true, force: true });
cpSync(SOURCE, TARGET, {
  recursive: true,
  filter: (src) => !SKIP.has(basename(src)),
});

// 提示：submodule 会因此变脏，但 plugins/dsh/ 已加入 ignore，git status 不会报。
console.log('📦 已同步插件到 openidea/plugins/dsh/dsh-cite');
console.log('   构建：cd openidea && cargo build -p ide-host --bin openidea-server --release');
console.log('   注意：改完插件源码要重新跑本脚本，再重新编译 openidea-server。');
