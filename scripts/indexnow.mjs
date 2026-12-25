/**
 * 把线上 sitemap 中的全部 URL 提交给 IndexNow（Bing、Yandex 等；Google 不使用 IndexNow）。
 *
 * 用法（仓库根目录，站点已部署后执行）：
 *   npm run seo:indexnow
 *   npm run seo:indexnow -- --site https://其它域名
 *
 * 验证密钥取自 apps/web/public/<32 位十六进制>.txt 的文件名，该文件需已部署到站点根目录。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(repoRoot, 'apps/web/public');
const siteIndex = process.argv.indexOf('--site');
const site = (siteIndex > -1 ? process.argv[siteIndex + 1] : 'https://zhanshuangtcg.ikemiyasouta.site').replace(/\/$/, '');

const keyFile = fs.readdirSync(publicDir).find((name) => /^[0-9a-f]{32}\.txt$/.test(name));
if (!keyFile) throw new Error('找不到 IndexNow 验证文件 apps/web/public/<32位十六进制>.txt');
const key = fs.readFileSync(path.join(publicDir, keyFile), 'utf8').trim();

const sitemapResponse = await fetch(`${site}/sitemap.xml`);
if (!sitemapResponse.ok) throw new Error(`读取 sitemap 失败：HTTP ${sitemapResponse.status}`);
const sitemapXml = await sitemapResponse.text();

const host = new URL(site).host;
const urlList = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)]
  .map((match) => match[1].trim())
  .filter((url) => {
    try {
      return new URL(url).host === host;
    } catch {
      return false;
    }
  });
if (urlList.length === 0) throw new Error(`sitemap 中没有来自 ${host} 的 URL`);

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key, keyLocation: `${site}/${keyFile}`, urlList }),
});
if (!response.ok) throw new Error(`IndexNow 提交失败：HTTP ${response.status} ${await response.text()}`);
console.log(`已向 IndexNow 提交 ${urlList.length} 个 URL（${host}），HTTP ${response.status}`);
