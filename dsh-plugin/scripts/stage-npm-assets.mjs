#!/usr/bin/env node
/**
 * 把构建产物收进主包，供 npm 分发使用。
 *
 *   web/              OpenIDEA 前端（源自 ../openidea/dist，剔除 sourcemap）
 *   openidea-plugin/  WASM 插件（源自 ../openidea-plugin/dsh-cite/dist）
 *
 * 用法：
 *   node scripts/stage-npm-assets.mjs            # 复制
 *   node scripts/stage-npm-assets.mjs --check    # 只校验是否已就位
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(HERE, '..');
const REPO_ROOT = resolve(PKG_ROOT, '..');

const SOURCES = [
  { from: join(REPO_ROOT, 'openidea', 'dist'), to: join(PKG_ROOT, 'web'), label: 'web' },
  { from: join(REPO_ROOT, 'openidea-plugin', 'dsh-cite', 'dist'), to: join(PKG_ROOT, 'openidea-plugin', 'dsh-cite'), label: 'openidea-plugin' },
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

function mb(bytes) { return (bytes / 1024 / 1024).toFixed(1); }

const problems = [];

for (const item of SOURCES) {
  if (!existsSync(item.from)) {
    problems.push(item.label + ': 源目录不存在 ' + item.from);
    continue;
  }
  if (!checkOnly) {
    rmSync(item.to, { recursive: true, force: true });
    mkdirSync(item.to, { recursive: true });
    cpSync(item.from, item.to, { recursive: true, filter: (src) => !SKIP.test(src) });
  }
  const size = dirSize(item.to);
  console.log((checkOnly ? '[check] ' : '[stage] ') + item.label + ' = ' + mb(size) + ' MB');
  if (size === 0) problems.push(item.label + ': 目标为空，先跑 stage');
}

const webIndex = join(PKG_ROOT, 'web', 'index.html');
if (!existsSync(webIndex)) problems.push('web/index.html 缺失（server 的 --web-dir 会指到这里）');
const wasm = join(PKG_ROOT, 'openidea-plugin', 'dsh-cite', 'plugin.wasm');
if (!existsSync(wasm)) problems.push('openidea-plugin/dsh-cite/plugin.wasm 缺失');

const total = dirSize(join(PKG_ROOT, 'web')) + dirSize(join(PKG_ROOT, 'openidea-plugin'));
console.log('total staged = ' + mb(total) + ' MB（npm 单包压缩后上限约 100 MB）');
if (total / 1024 / 1024 > LIMIT_MB) problems.push('staged 资源 ' + mb(total) + ' MB 超过 ' + LIMIT_MB + ' MB 预算');

if (problems.length > 0) {
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(checkOnly ? '校验通过' : '收取完成');
