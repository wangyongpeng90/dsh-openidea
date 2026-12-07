/**
 * locale.ts 的单元测试：语言映射、设置文本编辑、种子写入。
 *
 * 运行：node --test dsh-plugin/tests/locale.test.mjs
 * （先 pnpm build 让 dist/locale.js 是新的）
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  applySystemLocale,
  readConfiguredLocale,
  uiLocaleFor,
  withLocale,
} from '../dist/locale.js';

test('uiLocaleFor 与上游 ui_locale_for 同规则', () => {
  const cases = [
    ['zh-CN', 'zh'],
    ['zh-Hans-CN', 'zh'],
    ['zh', 'zh'],
    ['zh-TW', 'zh-TW'],
    ['zh-Hant-HK', 'zh-TW'],
    ['zh_TW', 'zh-TW'],
    ['zh-MO', 'zh-TW'],
    ['en-US', 'en'],
    ['fr-CA', 'fr'],
    ['fr_CA.UTF-8', 'fr'],
    ['pt-BR', 'pt'],
    ['es-MX', 'es'],
    ['tr-TR', 'tr'],
    ['ru-RU', 'ru'],
    ['ko-KR', 'ko'],
    ['pl-PL', 'pl'],
    // 不支持的语言一律英文
    ['ja-JP', 'en'],
    ['de-DE', 'en'],
    ['xx', 'en'],
    ['', 'en'],
    [null, 'en'],
    [undefined, 'en'],
    ['C', 'en'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(uiLocaleFor(input), expected, String(input));
  }
});

test('readConfiguredLocale 只认 [appearance] 表里的 locale', () => {
  assert.equal(readConfiguredLocale(''), '');
  assert.equal(readConfiguredLocale('[editor]\nfontSize = 14\n'), '');
  assert.equal(readConfiguredLocale('[appearance]\nlocale = "zh"\n'), 'zh');
  assert.equal(readConfiguredLocale("[appearance]\nlocale = 'zh-TW'\n"), 'zh-TW');
  // 其他表里的 locale 不算
  assert.equal(readConfiguredLocale('[editor]\nlocale = "zh"\n'), '');
  // 只取 appearance 表，后面表里的 locale 不算
  assert.equal(readConfiguredLocale('[appearance]\ntheme = "dark"\n[other]\nlocale = "zh"\n'), '');
});

test('withLocale 在空内容上建 [appearance] 表', () => {
  assert.equal(withLocale('', 'zh'), '[appearance]\nlocale = "zh"\n');
});

test('withLocale 保留其他内容与注释', () => {
  const before = '# 我自己的注释\n[editor]\nfontSize = 14\n';
  const after = withLocale(before, 'zh');
  assert.ok(after.startsWith('# 我自己的注释\n[editor]\nfontSize = 14\n'));
  assert.equal(readConfiguredLocale(after), 'zh');
  // 再写一次不会重复建表
  const twice = withLocale(after, 'zh');
  assert.equal(twice, after);
});

test('withLocale 覆盖已有 locale 但不重复', () => {
  const after = withLocale('[appearance]\nlocale = "en"\ntheme = "dark"\n', 'zh');
  assert.equal(after, '[appearance]\nlocale = "zh"\ntheme = "dark"\n');
});

test('withLocale 插进已有 [appearance] 表', () => {
  const after = withLocale('[appearance]\ntheme = "dark"\n', 'zh');
  assert.equal(after, '[appearance]\ntheme = "dark"\nlocale = "zh"\n');
});

test('applySystemLocale 在文件不存在时按系统语言播种', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openidea-locale-'));
  const path = join(dir, 'config', 'settings.toml');
  const result = applySystemLocale({ settingsPath: path, systemLanguage: 'zh-CN' });
  assert.equal(result.state, 'seeded');
  assert.equal(result.locale, 'zh');
  assert.ok(existsSync(path));
  const bytes = readFileSync(path);
  assert.notEqual(bytes[0], 0xef, '写出的文件不能带 UTF-8 BOM');
  assert.equal(readConfiguredLocale(readFileSync(path, 'utf8')), 'zh');
});

test('applySystemLocale 不覆盖用户已选的语言', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openidea-locale-'));
  const path = join(dir, 'settings.toml');
  writeFileSync(path, '[appearance]\nlocale = "ko"\n', 'utf8');
  const result = applySystemLocale({ settingsPath: path, systemLanguage: 'zh-CN' });
  assert.equal(result.state, 'already-set');
  assert.equal(result.locale, 'ko');
  assert.equal(readConfiguredLocale(readFileSync(path, 'utf8')), 'ko');
});

test('applySystemLocale 遵从 OPENIDEA_SERVER_HOME 之类的覆盖路径', () => {
  const dir = mkdtempSync(join(tmpdir(), 'openidea-locale-'));
  const path = join(dir, 'settings.toml');
  const result = applySystemLocale({ settingsPath: path, systemLanguage: 'ja-JP' });
  assert.equal(result.state, 'seeded');
  assert.equal(result.locale, 'en', '不支持的语言回退英文');
});
