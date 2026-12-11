#!/usr/bin/env node
/**
 * [261207-6jwc4v] 把 patches/*.patch 应用到 openidea submodule。
 *
 * 背景：openidea/ 是 submodule，我们对上游的改动不提交进去，
 * 而是以 patches/*.patch 的形式入库（由 scripts/export-patch.mjs 生成）。
 * 每次 clone、或升级上游之后，用本脚本把改动打回去。
 *
 * 用法：
 *   node scripts/apply-patches.mjs            应用全部
 *   node scripts/apply-patches.mjs --check    只检查能否干净应用，不改工作区
 *   node scripts/apply-patches.mjs --revert   反向撤销（等价于 git checkout -- .）
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const submodule = join(repo, 'openidea');
const patchesDir = join(repo, 'patches');

const arg = process.argv[2] ?? '';
const checkOnly = arg === '--check';
const revert = arg === '--revert';

if (!existsSync(submodule)) {
  console.error('❌ 找不到 submodule：' + submodule);
  process.exit(1);
}

if (revert) {
  execFileSync('git', ['checkout', '--', '.'], { cwd: submodule, stdio: 'inherit' });
  console.log('✅ 已还原 openidea/ 到上游状态');
  process.exit(0);
}

const patches = existsSync(patchesDir)
  ? readdirSync(patchesDir).filter((n) => n.endsWith('.patch')).sort()
  : [];

if (patches.length === 0) {
  console.log('没有 patch 需要应用');
  process.exit(0);
}

let failed = 0;
for (const name of patches) {
  const file = join(patchesDir, name);
  const args = ['apply'];
  if (checkOnly) args.push('--check');
  args.push(file);
  try {
    execFileSync('git', args, { cwd: submodule, stdio: 'pipe' });
    console.log('✅ ' + name);
  } catch (e) {
    failed += 1;
    const detail = (e.stderr?.toString() || e.message || '').trim().split('\n')[0];
    console.error('❌ ' + name + '  ' + detail);
  }
}

console.log('');
if (failed > 0) {
  console.error(failed + ' 个 patch 应用失败');
  process.exit(1);
}
console.log(checkOnly ? '全部可干净应用（未改动工作区）' : '全部 patch 已应用');
