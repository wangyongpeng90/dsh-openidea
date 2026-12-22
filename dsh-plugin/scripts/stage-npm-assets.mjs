#!/usr/bin/env node
/**
 * 把构建产物收进主包，供 npm 分发使用。
 *
 *   web/                                OpenIDEA 前端（源自 ../openidea/dist，剔除 sourcemap）
 *   openidea-plugin/dsh-cite/plugin.toml  插件清单
 *   openidea-plugin/dsh-cite/dist/plugin.wasm  插件本体（清单里 wasm = "dist/plugin.wasm"）
 *
 * 用法：node scripts/stage-npm-assets.mjs [--check]
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(PKG_ROOT, '..');
const PLUGIN_SRC = join(REPO_ROOT, 'openidea-plugin', 'dsh-cite');
const PLUGIN_OUT = join(PKG_ROOT, 'openidea-plugin', 'dsh-cite');

const SOURCES = [
  { from: join(REPO_ROOT, 'openidea', 'dist'), to: join(PKG_ROOT, 'web'), label: 'web' },
  { from: join(PLUGIN_SRC, 'plugin.toml'), to: join(PLUGIN_OUT, 'plugin.toml'), label: 'plugin.toml' },
  { from: join(PLUGIN_SRC, 'dist'), to: join(PLUGIN_OUT, 'dist'), label: 'plugin.wasm' },
  { from: join(REPO_ROOT, 'docs', 'assets'), to: join(PKG_ROOT, 'docs', 'assets'), label: 'docs/assets' },
];

const SKIP = /\.map$|\.DS_Store$|\.d\.ts$/;
const LIMIT_MB = 90;
const checkOnly = process.argv.includes('--check');

function dirSize(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(p) : statSync(p).size;
  }
  return total;
}

function sizeOf(p) {
  if (!existsSync(p)) return 0;
  return statSync(p).isDirectory() ? dirSize(p) : statSync(p).size;
}

const mb = (b) => (b / 1024 / 1024).toFixed(1);
const problems = [];

for (const item of SOURCES) {
  if (!existsSync(item.from)) { problems.push(item.label + ': 源缺失 ' + item.from); continue; }
  if (!checkOnly) {
    rmSync(item.to, { recursive: true, force: true });
    mkdirSync(dirname(item.to), { recursive: true });
    cpSync(item.from, item.to, { recursive: true, filter: (src) => !SKIP.test(src) });
  }
  const size = sizeOf(item.to);
  console.log((checkOnly ? '[check] ' : '[stage] ') + item.label + ' = ' + mb(size) + ' MB');
  if (size === 0) problems.push(item.label + ': 目标为空');
}

if (!existsSync(join(PKG_ROOT, 'web', 'index.html'))) problems.push('web/index.html 缺失');
if (!existsSync(join(PLUGIN_OUT, 'plugin.toml'))) problems.push('openidea-plugin/dsh-cite/plugin.toml 缺失（server 会装不上插件）');
if (!existsSync(join(PLUGIN_OUT, 'dist', 'plugin.wasm'))) problems.push('openidea-plugin/dsh-cite/dist/plugin.wasm 缺失');

const total = sizeOf(join(PKG_ROOT, 'web')) + sizeOf(join(PKG_ROOT, 'openidea-plugin'));
console.log('total staged = ' + mb(total) + ' MB');
if (total / 1024 / 1024 > LIMIT_MB) problems.push('staged 资源超过 ' + LIMIT_MB + ' MB 预算');

if (problems.length > 0) { for (const p of problems) console.error('  - ' + p); process.exit(1); }
console.log(checkOnly ? '校验通过' : '收取完成');
