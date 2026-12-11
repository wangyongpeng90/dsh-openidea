#!/usr/bin/env node
/**
 * [261207-6jwc4v] 把 openidea submodule 里的改动导出成 patch。
 *
 * 背景：openidea/ 是 submodule，我们的改动不能提交进去（否则升级时冲突，
 * 而且 submodule 永远是脏的）。规矩是改动以 patches/*.patch 入库，
 * 构建前用 apply-patches 打回去。
 *
 * 用法：
 *   node scripts/export-patch.mjs            导出全部改动
 *   node scripts/export-patch.mjs --dry-run  只看会导出什么
 *   node scripts/export-patch.mjs --list     列出改动文件
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const submodule = join(repo, 'openidea');
const patchesDir = join(repo, 'patches');

const arg = process.argv[2] ?? '';
const dryRun = arg === '--dry-run';
const listOnly = arg === '--list';

if (!existsSync(submodule)) {
  console.error('❌ 找不到 submodule：' + submodule);
  process.exit(1);
}

/** submodule 里所有改动过的文件（不含未跟踪）。 */
function changedFiles() {
  const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {
    cwd: submodule,
    encoding: 'utf8',
  });
  // porcelain 每行：两个状态字符 + 空格 + 路径（前导空格会被 trim 吃掉，
  // 所以用正则从行首匹配"状态 + 空格"，比按固定列切更稳）。
  return out
    .split('\n')
    .map((line) => /^[ MADRCU?!]{1,2}\s+(.+)$/u.exec(line))
    .filter((m) => m !== null)
    .map((m) => m[1].trim())
    .filter((path) => path !== '');
}

/** 一个文件的 diff。 */
function diffOf(path) {
  return execFileSync('git', ['diff', '--', path], { cwd: submodule, encoding: 'utf8' });
}

const files = changedFiles();

if (files.length === 0) {
  console.log('✅ submodule 是干净的，没有要导出的改动');
  process.exit(0);
}

if (listOnly) {
  console.log('改动文件：');
  for (const f of files) console.log('  ' + f);
  process.exit(0);
}

// 每个文件一个 patch，文件名取自路径，便于 review 与上游升级时逐项对齐。
const exported = [];
for (const path of files) {
  const base = path
    .replace(/^crates\/ide-host\/src\//, '')
    .replace(/[/\\]/g, '-')
    .replace(/\.rs$/, '');
  const name = '261207-6jwc4v-' + base + '.patch';
  const diff = diffOf(path);
  if (diff.trim() === '') continue;

  if (!dryRun) {
    const header = [
      '# [261207-6jwc4v] 自动导出，勿手改。',
      '# 来源：openidea/ 的本地改动，由 scripts/export-patch.mjs 生成。',
      '# 应用：node scripts/apply-patches.mjs（或在 openidea/ 下 git apply）',
      '# 档案：docs/requirements/261207-6jwc4v-openidea-cite-to-dsh.md',
      '',
    ].join('\n');
    writeFileSync(join(patchesDir, name), header + diff, 'utf8');
  }
  exported.push([path, name]);
}

for (const [path, name] of exported) {
  console.log((dryRun ? 'would export ' : 'exported ') + path + ' -> patches/' + name);
}

if (!dryRun) {
  console.log('');
  console.log('现在 submodule 仍是改动状态。要还原并验证可重现：');
  console.log('  git -C openidea checkout -- .');
  console.log('  node scripts/apply-patches.mjs');
}
