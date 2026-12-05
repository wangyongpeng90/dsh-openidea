#!/usr/bin/env node
/**
 * 扫描 docs/requirements/*.md，更新 INDEX.md
 * 
 * 用法：
 *   node scripts/update-index.mjs
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const reqDir = join(rootDir, 'docs', 'requirements');
const indexPath = join(reqDir, 'INDEX.md');

const files = readdirSync(reqDir)
  .filter(f => f.endsWith('.md') && f !== 'INDEX.md' && f !== 'TEMPLATE.md')
  .sort();

const rows = [];
for (const file of files) {
  const content = readFileSync(join(reqDir, file), 'utf-8');
  const lines = content.split('\n');

  const title = (lines.find(l => l.startsWith('# ')) || '# ?').replace(/^# /, '').trim();
  const idMatch = content.match(/^- \*\*ID\*\*:\s*\`([^\`]+)\`/m);
  const id = idMatch ? idMatch[1] : '-';
  const branchMatch = content.match(/^- \*\*分支\*\*:\s*\`([^\`]+)\`/m);
  const branch = branchMatch ? branchMatch[1] : '-';
  const statusMatch = content.match(/^- \*\*状态\*\*:\s*([^\n]+)/m);
  const status = statusMatch ? statusMatch[1].trim() : '-';
  const dateMatch = content.match(/^- \*\*创建日期\*\*:\s*([^\n]+)/m);
  const date = dateMatch ? dateMatch[1].trim() : '-';

  rows.push(`| [${id}](./${file}) | ${title} | ${status} | \`${branch}\` | ${date} |`);
}

const idx = `# 需求档案索引

> 本文件由 \`scripts/update-index.mjs\` 自动维护，**请勿手动编辑**。
> 新建档案后自动更新（也可手动 \`node scripts/update-index.mjs\`）。

| ID | 标题 | 状态 | 分支 | 创建日期 |
|----|------|------|------|---------|
${rows.length ? rows.join('\n') : '| - | - | - | - | - |'}
`;

writeFileSync(indexPath, idx, 'utf-8');
console.log(`✅ 索引已更新：${rows.length} 个档案`);
