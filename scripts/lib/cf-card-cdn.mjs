import fs from 'node:fs';

/**
 * 去除 TOML 行内处于引号之外的 `#` 注释，并返回修剪后的内容。
 * @param {string} line 原始 TOML 单行文本
 * @returns {string} 去除尾随注释后的文本
 */
function stripTomlInlineComment(line) {
  let quote = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote === '"') {
      escaped = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (quote === ch) quote = null;
      else if (!quote) quote = ch;
      continue;
    }
    if (ch === '#' && !quote) {
      return line.slice(0, i).trim();
    }
  }
  return line.trim();
}

/**
 * 规范化卡图 CDN 基础域名，去除首尾空白与末尾斜杠。
 * @param {string | undefined | null} raw 原始配置值
 * @returns {string} 规范化后的 URL
 */
export function normalizeCardCdn(raw) {
  return (raw || '').trim().replace(/\/+$/, '');
}

/**
 * 从 `wrangler.toml` 文本的顶层 `[vars]` 段落读取卡图 CDN 配置。
 * 依次查找 `NEXT_PUBLIC_CARD_CDN` 与 `CARD_CDN`。
 * @param {string} tomlContent `wrangler.toml` 文件内容
 * @returns {string} 解析并规范化后的 CDN 域名，未配置时返回空字符串
 */
export function parseWranglerCardCdn(tomlContent) {
  let currentSection = '';
  const vars = {};

  for (const rawLine of tomlContent.split(/\r?\n/)) {
    const line = stripTomlInlineComment(rawLine);
    if (!line) continue;

    const sectionMatch = line.match(/^\[\[?([^\]]+?)\]\]?$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      continue;
    }

    if (currentSection !== 'vars') continue;

    const kvMatch = line.match(/^([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)')$/);
    if (!kvMatch) continue;
    const key = kvMatch[1];
    const value = kvMatch[2] ?? kvMatch[3] ?? '';
    vars[key] = value;
  }

  return normalizeCardCdn(vars.NEXT_PUBLIC_CARD_CDN || vars.CARD_CDN);
}

/**
 * 解析 Cloudflare 静态构建使用的卡图 CDN 地址。
 * 优先读取构建环境变量 `NEXT_PUBLIC_CARD_CDN`，若未设置或为空则回退读取 `apps/worker/wrangler.toml` `[vars]`。
 * @param {{ env?: Record<string, string | undefined>; wranglerTomlPath?: string }} options 解析选项
 * @returns {{ cardCdn: string; source: string | null }} 解析结果与来源描述
 */
export function resolveCfCardCdn({ env = process.env, wranglerTomlPath } = {}) {
  const fromEnv = normalizeCardCdn(env.NEXT_PUBLIC_CARD_CDN);
  if (fromEnv) {
    return { cardCdn: fromEnv, source: '环境变量 NEXT_PUBLIC_CARD_CDN' };
  }

  if (wranglerTomlPath && fs.existsSync(wranglerTomlPath)) {
    const tomlContent = fs.readFileSync(wranglerTomlPath, 'utf8');
    const fromToml = parseWranglerCardCdn(tomlContent);
    if (fromToml) {
      return { cardCdn: fromToml, source: 'apps/worker/wrangler.toml [vars]' };
    }
  }

  return { cardCdn: '', source: null };
}
