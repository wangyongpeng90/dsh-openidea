/**
 * 界面语言：把「系统语言」映射成 OpenIDEA 支持的 UI 语言。
 *
 * 背景：OpenIDEA 的 web 服务（openidea-server --web）从不初始化 appearance.locale，
 * 而 AppearanceSettings::default() 写死 locale = "en"。桌面版（src-tauri）会在
 * 首次启动时用 initialize_global_locale 按系统语言写一次 config/settings.toml，
 * web 服务这条路径上没有这一步，所以 dsh 里的 iframe 永远是英文。
 *
 * 本模块在拉起 openidea-server 之前补上这一步：
 *   - 只在用户没有选择过语言时写（用户显式选过的语言永远优先，不覆盖）
 *   - 写的是 <OPENIDEA_SERVER_HOME>/config/settings.toml 的 [appearance] locale
 *   - 写文件不带 BOM（TOML 解析器遇到 BOM 会整层忽略）
 *
 * 支持的 UI 语言与 OpenIDEA 的 src/platform/i18n.ts（LOCALES）及
 * crates/ide-workspace/src/settings.rs（UI_LOCALES）保持一致。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** OpenIDEA 支持的 UI 语言（与上游 LOCALES / UI_LOCALES 一致）。 */
export const UI_LOCALES = ['en', 'zh', 'zh-TW', 'ko', 'fr', 'pl', 'pt', 'es', 'tr', 'ru'] as const;

export type UiLocale = (typeof UI_LOCALES)[number];

/**
 * 把系统语言标签映射成 OpenIDEA 的 UI 语言；不支持的一律英文。
 *
 * 与上游 ide_workspace::settings::ui_locale_for 同规则：
 * zh-Hant-HK / zh_TW / zh-MO → zh-TW，其余中文 → zh，其他按主语言子标签找。
 *
 * @param language - 系统语言标签，如 zh-CN、fr_CA.UTF-8、zh-Hant-HK
 * @returns 受支持的 UI 语言
 */
export function uiLocaleFor(language: string | undefined | null): UiLocale {
  const normalized = (language ?? '').trim().toLowerCase();
  const parts = normalized.split(/[-_.@]/);
  const base = parts[0] ?? '';
  if (base === 'zh') {
    return parts[1] === 'tw' || parts[1] === 'hk' || parts[1] === 'mo' || parts[1] === 'hant' ? 'zh-TW' : 'zh';
  }
  const found = UI_LOCALES.find((locale) => locale === base);
  return found ?? 'en';
}

/**
 * 探测系统界面语言。
 *
 * 优先用 LANG / LC_ALL（Linux、macOS 与容器的权威来源），再退回 Node 的 ICU 区域
 * （Windows 上取用户界面语言）。都拿不到时返回空串，调用方按英文处理。
 *
 * @returns 系统语言标签，可能为空
 */
export function detectSystemLanguage(): string {
  for (const name of ['LC_ALL', 'LC_MESSAGES', 'LANG']) {
    const value = process.env[name]?.trim();
    if (value && value !== 'C' && value !== 'POSIX') return value;
  }
  try {
    const resolved = new Intl.DateTimeFormat().resolvedOptions().locale;
    if (resolved) return resolved;
  } catch {
    // ICU 不可用：交给下面的兜底。
  }
  return process.env.LANGUAGE?.trim() ?? '';
}

/** openidea-server 的数据根目录（与 server_home() 一致）。 */
export function serverHome(): string {
  const override = process.env.OPENIDEA_SERVER_HOME?.trim();
  return override ? override : join(homedir(), '.openidea');
}

/** 全局设置文件路径（SettingsStore 的 global 层）。 */
export function globalSettingsPath(): string {
  return join(serverHome(), 'config', 'settings.toml');
}

/** 取 [appearance] 表体的起止位置，没有该表时返回 undefined。 */
function appearanceBody(text: string): { start: number; end: number } | undefined {
  const table = /^[ \t]*\[appearance\][ \t]*$/imu.exec(text);
  if (!table) return undefined;
  const start = table.index + table[0].length;
  const rest = text.slice(start);
  const stop = /^[ \t]*\[/mu.exec(rest);
  return { start, end: stop ? start + stop.index : text.length };
}

/**
 * 从设置文本里读出 [appearance] locale（没有则空串）。
 *
 * 只做最小解析：本模块只关心一个键，正则足以应付 TOML 的单/双引号写法，
 * 也避免为了一个键引入 TOML 依赖。
 *
 * @param text - settings.toml 的内容
 * @returns 已配置的语言，未配置为空串
 */
export function readConfiguredLocale(text: string): string {
  const span = appearanceBody(text);
  if (span === undefined) return '';
  const body = text.slice(span.start, span.end);
  const key = /^[ \t]*locale[ \t]*=[ \t]*["']([^"']*)["']/imu.exec(body);
  return key?.[1]?.trim() ?? '';
}

/**
 * 把 locale 写进设置文本，保留其余内容和用户注释。
 *
 * @param text - 现有内容（可为空串）
 * @param locale - 要写入的 UI 语言
 * @returns 新内容（以换行结尾）
 */
export function withLocale(text: string, locale: UiLocale): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const line = 'locale = "' + locale + '"';
  const span = appearanceBody(text);

  if (span === undefined) {
    const head = text.replace(/\s+$/u, '');
    return (head ? head + eol + eol : '') + '[appearance]' + eol + line + eol;
  }

  const body = text.slice(span.start, span.end);
  const key = /^([ \t]*)locale[ \t]*=.*$/imu.exec(body);

  if (key !== null) {
    const updated = body.slice(0, key.index) + key[1] + line + body.slice(key.index + key[0].length);
    return text.slice(0, span.start) + updated + text.slice(span.end);
  }

  const trimmed = body.replace(/\s+$/u, '');
  const inserted = (trimmed === '' || trimmed.startsWith(eol) ? trimmed : eol + trimmed) + eol + line + eol;
  return text.slice(0, span.start) + inserted + text.slice(span.end);
}

export interface ApplyLocaleOptions {
  /** 系统语言；省略时自行探测 */
  systemLanguage?: string;
  /** 设置文件路径；省略时用 globalSettingsPath() */
  settingsPath?: string;
}

export type ApplyLocaleResult =
  | { state: 'already-set'; locale: string }
  | { state: 'seeded'; locale: UiLocale; path: string }
  | { state: 'failed'; error: string };

/**
 * 让 OpenIDEA 的全局设置带上系统语言。
 *
 * 用户已经选过语言（[appearance] locale 存在且非空）时绝不覆盖；
 * 只有文件不存在、或存在但没有 locale 时才按系统语言补上。
 *
 * @param options - 系统语言与设置路径的覆盖项
 * @returns 这次做了什么
 */
export function applySystemLocale(options: ApplyLocaleOptions = {}): ApplyLocaleResult {
  const path = options.settingsPath ?? globalSettingsPath();
  const locale = uiLocaleFor(options.systemLanguage ?? detectSystemLanguage());

  try {
    if (existsSync(path)) {
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch (e) {
        return { state: 'failed', error: 'cannot read ' + path + ': ' + (e as Error).message };
      }
      const cleaned = text.replace(/^\uFEFF/u, '');
      const configured = readConfiguredLocale(cleaned);
      if (configured !== '') return { state: 'already-set', locale: configured };
      writeFileSync(path, withLocale(cleaned, locale), { encoding: 'utf8' });
      return { state: 'seeded', locale, path };
    }

    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, withLocale('', locale), { encoding: 'utf8' });
    return { state: 'seeded', locale, path };
  } catch (e) {
    return { state: 'failed', error: (e as Error).message };
  }
}
