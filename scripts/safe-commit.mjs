#!/usr/bin/env node
/**
 * 安全提交脚本：自动检查暂存区里没有 node_modules 等敏感文件
 * 
 * 用法：
 *   node scripts/safe-commit.mjs "commit message"
 *   node scripts/safe-commit.mjs "commit message" "line1\nline2"
 */

import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('用法: node scripts/safe-commit.mjs "commit message" [multi-line-body]');
  process.exit(1);
}

const message = args[0];
const body = args[1] || '';

// 检查暂存区
const staged = execSync('git diff --cached --name-only', { encoding: 'utf-8' }).trim();

if (!staged) {
  console.error('❌ 暂存区为空，先 git add');
  process.exit(1);
}

const lines = staged.split('\n');
const forbidden = lines.filter(f => 
  f.includes('node_modules/') || 
  f.includes('.pnpm/') ||
  f.endsWith('.log') ||
  f.includes('/dist/')
);

if (forbidden.length > 0) {
  console.error('❌ 暂存区包含禁止提交的文件:');
  forbidden.slice(0, 10).forEach(f => console.error('   -', f));
  if (forbidden.length > 10) console.error(`   ... 还有 ${forbidden.length - 10} 个`);
  console.error('');
  console.error('建议先修复 .gitignore 并 git reset');
  process.exit(1);
}

console.log(`✅ 暂存区干净（${lines.length} 个文件）`);
console.log('   ' + lines.slice(0, 20).join('\n   '));
if (lines.length > 20) console.log(`   ... 还有 ${lines.length - 20} 个`);

// 执行提交
try {
  const cmd = body 
    ? `git commit -m "${message}" -m "${body}"`
    : `git commit -m "${message}"`;
  const out = execSync(cmd, { encoding: 'utf-8' });
  console.log(out);
  console.log('✅ 提交成功');
} catch (e) {
  console.error('❌ 提交失败:', e.message);
  process.exit(1);
}
