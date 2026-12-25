import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import React from 'react';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';
import { cardPageMetadata, pageMetadata, pages, site } from '@/lib/site-metadata';
import { breadcrumbSchema, faqSchema, pageSchema, websiteSchema } from '@/lib/structured-data';
import { HOME_FAQS } from '@/lib/home-faqs';
import { ALL_OFFICIAL_CARDS, findCardByNumberOrId } from '@/lib/cards-data';
import { JsonLd } from '@/components/seo/JsonLd';

vi.mock('next/navigation', () => ({
  useParams: () => ({}),
  usePathname: () => '/cards/BP01-001',
}));

describe('SEO 配置', () => {
  it('站点地图包含全部公开页面与 490 张卡牌详情页', () => {
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);
    const staticUrls = Object.keys(pages).map((p) => new URL(p, site).href);
    for (const url of staticUrls) expect(urls).toContain(url);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.length).toBe(Object.keys(pages).length + ALL_OFFICIAL_CARDS.length);
    expect(urls).toContain(`${site}/cards/BP01-001`);
    expect(entries.every((entry) => entry.lastModified instanceof Date)).toBe(true);
  });

  it('robots.txt 允许公开抓取并指向站点地图', () => {
    const result = robots();
    expect(result.sitemap).toBe(`${site}/sitemap.xml`);
    expect(result.rules).toMatchObject({ userAgent: '*', allow: '/' });
  });

  it('公开页面具备独立标题、摘要、canonical 与社交分享图', () => {
    for (const path of Object.keys(pages) as (keyof typeof pages)[]) {
      const metadata = pageMetadata(path);
      expect(metadata.title).toContain('星轨竞技场');
      expect(String(metadata.description).length).toBeGreaterThan(20);
      expect(metadata.alternates?.canonical).toBe(new URL(path, site).href);
      expect(Array.isArray(metadata.openGraph?.images) && metadata.openGraph.images.length).toBeTruthy();
      expect((metadata.twitter as { card?: string } | undefined)?.card).toBe('summary_large_image');
    }
  });

  it('卡牌详情页按卡名与卡号生成独立元数据', () => {
    const card = findCardByNumberOrId('BP01-001');
    expect(card).toBeTruthy();
    const metadata = cardPageMetadata(card!);
    expect(String(metadata.title)).toContain(card!.name);
    expect(String(metadata.title)).toContain('BP01-001');
    expect(String(metadata.description)).toContain(card!.rulesText.slice(0, 8));
    expect(metadata.alternates?.canonical).toBe(`${site}/cards/BP01-001`);
    expect((metadata.openGraph as { type?: string } | undefined)?.type).toBe('article');
  });

  it('结构化数据输出可解析的 JSON-LD 并转义尖括号', () => {
    const data = [
      websiteSchema(),
      pageSchema({ name: '卡牌图鉴', description: '摘要', path: '/cards' }),
      breadcrumbSchema([{ name: '首页', path: '/' }, { name: '卡牌图鉴', path: '/cards' }]),
    ];
    const html = renderToString(React.createElement(JsonLd, { data }));
    const raw = html.match(/<script[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const parsed = JSON.parse(raw.replace(/\\u003c/g, '<'));
    expect(parsed).toHaveLength(3);
    expect(parsed[0]['@type']).toBe('WebSite');
    expect(parsed[2]['@type']).toBe('BreadcrumbList');

    const escaped = renderToString(React.createElement(JsonLd, { data: { text: '</script><script>alert(1)</script>' } }));
    expect(escaped).not.toContain('</script><script>alert(1)');
  });

  it('首页常见问题结构化数据与可见内容一致', () => {
    const schema = faqSchema(HOME_FAQS);
    expect(schema['@type']).toBe('FAQPage');
    expect(schema.mainEntity).toHaveLength(HOME_FAQS.length);
  });

  it('站点提供图标并写入发布者结构化数据', () => {
    expect(websiteSchema().publisher).toMatchObject({ logo: `${site}/icon.svg` });
    expect(fs.existsSync(path.resolve(__dirname, '../src/app/icon.svg'))).toBe(true);
  });

  it('提供面向生成式搜索的 llms.txt', () => {
    const text = fs.readFileSync(path.resolve(__dirname, '../public/llms.txt'), 'utf8');
    expect(text).toContain('# 星轨竞技场');
    expect(text).toContain(`${site}/guide`);
    expect(text).toContain(`${site}/cards`);
    expect(text).toContain(`${site}/sitemap.xml`);
  });
});
