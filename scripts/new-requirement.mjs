#!/usr/bin/env node
/**
 * 一键创建需求档案 + 分支
 * 
 * 用法：
 *   node scripts/new-requirement.mjs <slug> [title] [type]
 * 
 * 示例：
 *   node scripts/new-requirement.mjs openidea-launcher "OpenIDEA 启动器" feat
 * 
 * 会做：
 *   1. 生成 <id> = <YYMMDD>-<6位随机>
 *   2. 创建 docs/requirements/<id>-<slug>.md（从 TEMPLATE.md 复制并替换占位符）
 *   3. 创建并切换到分支 <type>/<id>-<slug>
 *   4. 更新 INDEX.md
 */

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const reqDir = join(rootDir, 'docs', 'requirements');

// ---- 参数 ----
const args = process.argv.slice(2);
if (args.length < 1) {
  console.error('❌ 用法: node scripts/new-requirement.mjs <slug> [title] [type]');
  process.exit(1);
}

const slug = args[0];
const title = args[1] || slug;
const type = args[2] || 'feat';

if (!/^[a-z0-9-]+$/.test(slug)) {
  console.error('❌ slug 只能包含小写字母、数字、连字符');
  process.exit(1);
}

// ---- 生成 ID ----
const now = new Date();
const yy = String(now.getFullYear()).slice(2);
const mm = String(now.getMonth() + 1).padStart(2, '0');
const dd = String(now.getDate()).padStart(2, '0');
const rand = Array.from({ length: 6 }, () =>
  'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]
).join('');
const id = `${yy}${mm}${dd}-${rand}`;

// ---- 生成文件名 & 分支名 ----
const filename = `${id}-${slug}.md`;
const filePath = join(reqDir, filename);
const branchName = `${type}/${id}-${slug}`;

// ---- 检查是否已存在 ----
if (existsSync(filePath)) {
  console.error(`❌ 文件已存在: ${filePath}`);
  process.exit(1);
}

// ---- 读取模板并替换 ----
const templatePath = join(reqDir, 'TEMPLATE.md');
const template = readFileSync(templatePath, 'utf-8');
const content = template
  .replace('# [需求标题]', `# ${title}`)
  .replace('<YYMMDD-xxx>', id)
  .replace('<type>/<id>-<slug>', branchName)
  .replace('YYYY-MM-DD', now.toISOString().slice(0, 10));

writeFileSync(filePath, content, 'utf-8');
console.log(`✅ 已创建档案: docs/requirements/${filename}`);

// ---- 创建并切换分支 ----
try {
  execSync(`git checkout -b ${branchName}`, { cwd: rootDir, stdio: 'inherit' });
  console.log(`✅ 已切换到分支: ${branchName}`);
} catch (e) {
  console.warn(`⚠️ 创建分支失败（可能当前不在 git 仓库）: ${e.message}`);
}

// ---- 更新索引 ----
try {
  execSync('node scripts/update-index.mjs', { cwd: rootDir, stdio: 'inherit' });
} catch (e) {
  console.warn(`⚠️ 更新索引失败: ${e.message}`);
}

console.log('');
console.log('📝 下一步：');
console.log(`   1. 编辑 docs/requirements/${filename} 填写需求细节`);
console.log(`   2. 提交：git add . && git commit -m "docs(${slug}): add requirement"`);
console.log(`   3. 推分支：git push -u origin ${branchName}`);
