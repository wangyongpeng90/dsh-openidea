#!/usr/bin/env node
/**
 * [261207-6jwc4v] 构建 dsh-cite 插件并同步进 submodule。
 *
 * 一次做完三件事：
 *   1. cargo build --release --target wasm32-wasip2  -> target/.../xxx.wasm
 *   2. 拷到 openidea-plugin/dsh-cite/dist/plugin.wasm（plugin.toml 指向这里）
 *   3. 调 sync-openidea-plugin.mjs 复制进 openidea/plugins/dsh/
 *
 * 用法：node scripts/build-openidea-plugin.mjs
 * 之后仍需重新编译 openidea-server 让新插件生效（见需求档案实施步骤）。
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const pluginDir = join(repo, 'openidea-plugin', 'dsh-cite');
const crateName = 'openidea_plugin_dsh_cite';

if (!existsSync(pluginDir)) {
  console.error('❌ 找不到插件目录：' + pluginDir);
  process.exit(1);
}

console.log('🔨 构建 wasm 插件…');
execFileSync('cargo', ['build', '--release', '--target', 'wasm32-wasip2'], {
  cwd: pluginDir,
  stdio: 'inherit',
});

const built = join(pluginDir, 'target', 'wasm32-wasip2', 'release', crateName + '.wasm');
if (!existsSync(built)) {
  console.error('❌ 构建产物不存在：' + built);
  process.exit(1);
}

const distDir = join(pluginDir, 'dist');
mkdirSync(distDir, { recursive: true });
const target = join(distDir, 'plugin.wasm');
copyFileSync(built, target);
console.log('📦 dist/plugin.wasm  ' + statSync(target).size + ' bytes');

console.log('🔗 同步进 submodule…');
execFileSync(process.execPath, [join(repo, 'scripts', 'sync-openidea-plugin.mjs')], { stdio: 'inherit' });

console.log('');
console.log('下一步：重新编译 openidea-server 让插件生效：');
console.log('  cd openidea && cargo build --release --bin openidea-server');
