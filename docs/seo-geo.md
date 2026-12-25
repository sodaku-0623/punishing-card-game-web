# SEO 与 GEO 配置说明

本文记录星轨竞技场（`https://zhanshuangtcg.ikemiyasouta.site`）面向 Google、Bing 与生成式搜索（AI 摘要/引用）的技术配置、已完成的优化和仍需人工操作的事项。

## 技术配置现状

| 项目 | 配置位置 | 说明 |
| --- | --- | --- |
| 页面标题 / 摘要 / canonical / Open Graph / Twitter Card | `apps/web/src/lib/site-metadata.ts` | 首页、指南、图鉴、卡组库、对战大厅各用独立摘要；首页标题包含「战双帕弥什卡牌对战」「战双TCG」，子页标题带「战双卡牌 / 战双TCG / 战双帕弥什卡牌图鉴」等搜索词；分享图复用 `public/official-arena-hd.jpg` |
| 首页常见问题 | `apps/web/src/lib/home-faqs.ts`、`apps/web/src/app/PageClient.tsx` | 可见 FAQ 与 `FAQPage` 结构化数据共用同一份问答，覆盖玩法、在线对战、规则、查卡与组卡 |
| 卡牌详情页元数据 | `apps/web/src/lib/site-metadata.ts` `cardPageMetadata` | 490 张卡牌各自生成「卡名（卡号）卡牌效果」标题、规则效果摘要、canonical 与卡面分享图 |
| 站点级元数据 | `apps/web/src/app/layout.tsx` | `metadataBase`、`lang="zh-CN"`、关键词、Google 与必应站长验证标记 |
| 结构化数据 (JSON-LD) | `apps/web/src/lib/structured-data.ts`、`apps/web/src/components/seo/JsonLd.tsx` | 首页 `WebSite` + `WebPage` + `FAQPage`，列表页 `CollectionPage`，全部公开页 `BreadcrumbList`，`Organization` 带图标 |
| 指南站内链接 | `apps/web/src/components/guide/GuideMedia.tsx` | 每张示例卡下方输出「卡名（卡号）卡牌效果」链接，指向卡牌详情页 |
| 站点地图 | `apps/web/src/app/sitemap.ts` | 5 个公开页 + 全部 490 张卡牌详情页，共 495 条 URL，每条带 `lastmod` |
| 站点图标 | `apps/web/src/app/icon.svg` | Next.js 自动输出 `<link rel="icon">`，同时作为 `Organization.logo` |
| 图鉴站内链接 | `apps/web/src/app/cards/PageClient.tsx` | 服务端静态输出「全部卡牌索引」，爬虫无需执行客户端分页即可发现 490 张卡牌详情页 |
| IndexNow 提交 | `scripts/indexnow.mjs` (`npm run seo:indexnow`) | 读取线上 sitemap 并全部提交给 IndexNow（Bing 等），Google 不使用 IndexNow |
| robots.txt | `apps/web/src/app/robots.ts` | 允许抓取全部公开内容、禁止 `/api/`，指向 sitemap |
| 私密/实时页面 | 各页 `metadata.robots` | `/history`、`/login`、`/admin`、`/game/[id]`、`/rooms/[id]`、`/replay/[id]`、`/decks/[id]` 设置 `noindex` |
| 面向 AI 搜索的站点说明 | `apps/web/public/llms.txt` | 站点简介、核心页面、规则要点与卡牌 URL 约定（Google 明确忽略 llms.txt，但对其他 AI 抓取器成本低，保留） |
| 卡牌详情页服务端渲染 | `apps/web/src/app/cards/[id]/page.tsx` | 自建版按需 SSR；Cloudflare 静态导出时 `generateStaticParams` 生成全部 490 页，Worker 直接返回对应静态页，未收录卡号返回 404 |
| 图鉴 / 指南首屏内容 | `apps/web/src/app/cards/PageClient.tsx`、`apps/web/src/components/guide/GuideBook.tsx` | 图鉴首屏 SSR 输出卡牌列表；指南 11 章全部输出到 HTML（未激活章节 `hidden`），不依赖 JS 渲染 |

## 搜索引擎与生成式搜索要点

- **Google**：排名仍取决于常规 SEO（可抓取、可索引、内容质量、外链与站点权威）。结构化数据仅影响富结果展示，不保证排名；`llms.txt` 与专门的「GEO 改写」不被 Google 采用。
- **Bing**：同样以可抓取、原创内容和站点权威为基础，额外重视站点地图、Bing Webmaster Tools 提交与 IndexNow 快速收录；Bingbot 执行 JS 的能力弱于 Google，服务端渲染内容很关键。
- **AI 摘要 / 引用（GEO）**：Google AI 功能沿用同一套 Search 排序与质量系统，页面需要可被抓取、可生成摘要、内容一手且结构清晰；明确给出定义、数字和步骤比堆砌关键词有效。其他引擎/助手可能读取 `llms.txt` 或服务端 HTML。

## 仍需人工操作（代码之外）

1. **Google Search Console**：验证站点（DNS TXT 或 HTML 元标签），提交 `https://zhanshuangtcg.ikemiyasouta.site/sitemap.xml`，用「网址检查」请求首页、指南、图鉴和几篇卡牌页收录。
2. **Bing Webmaster Tools**：确认 `msvalidate.01` 验证成功，提交同一份 sitemap，并可在「URL 提交」中提交核心页面。
3. **IndexNow**：`apps/web/public/` 下的 32 位十六进制文件名对应公开验证值。发布后确认站点根目录的 `/<key>.txt` 返回同名验证值，再执行 `npm run seo:indexnow` 提交 sitemap 中的全部页面。构建时不会自动提交。
4. **内容与外链**：新域名（2026-12 上线）需要时间积累索引与权重。建议在战双社区、贴吧、B 站、NGA 等发布带链接的规则讲解、卡组攻略与卡牌查询入口；排名第一无法由技术配置保证。
5. **部署后复查**：确认两种部署方式都输出新的 meta、JSON-LD、sitemap（495 条）和 `llms.txt`；Cloudflare 版还需确认 `apps/worker/static/cards/*.html` 已生成且 Worker 直接返回卡牌页。

## 本地验证

```bash
npm run build -w @zhanshuang/web
npm test -w @zhanshuang/web
npm test -w @zhanshuang/worker
npm run lint
npm run build:cf-static
```

验证点：

- 构建后 `curl http://127.0.0.1:3000/cards/BP01-001` 返回独立标题、摘要、canonical 与完整卡牌效果 HTML。
- `curl http://127.0.0.1:3000/sitemap.xml | grep -c '<url>'` 应输出 495。
- `/cards` 与 `/guide` 的首屏 HTML 包含卡牌名称 / 全部指南章节文本。
- Cloudflare 部署后 `/cards/<不存在的卡号>` 返回 HTTP 404，而不是占位页面。

## 参考文档

- Google Search Essentials: https://developers.google.com/search/docs/essentials
- Google JavaScript SEO basics: https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics
- Google 结构化数据功能列表: https://developers.google.com/search/docs/appearance/structured-data/search-gallery
- Google AI 功能与 SEO: https://developers.google.com/search/docs/appearance/ai-features
- Bing Webmaster Guidelines: https://www.bing.com/webmasters/help/webmasters-guidelines-30fba23a
- IndexNow 文档: https://www.indexnow.org/documentation
- llms.txt 规范: https://llmstxt.org/
