import React from 'react';
import { pageMetadata, pages } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { breadcrumbSchema, pageSchema } from '@/lib/structured-data';
import CardsBrowserPage from './PageClient';

export const metadata = pageMetadata('/cards');

const isStaticExport = process.env.OUTPUT_EXPORT === 'true' || process.env.CF_PAGES === '1';

type SearchParams = Record<string, string | string[] | undefined>;

function toQueryString(params?: SearchParams): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) search.set(key, first);
  }
  return search.toString();
}

export default function CardsPage({ searchParams }: { searchParams?: SearchParams }) {
  // 静态导出没有请求期查询参数，首屏输出完整默认图鉴，挂载后由客户端同步筛选
  const initialQuery = isStaticExport ? '' : toQueryString(searchParams);
  return (
    <>
      <JsonLd data={[
        pageSchema({ type: 'CollectionPage', name: pages['/cards'][0], description: pages['/cards'][1], path: '/cards' }),
        breadcrumbSchema([{ name: '首页', path: '/' }, { name: '卡牌图鉴', path: '/cards' }]),
      ]} />
      <CardsBrowserPage initialQuery={initialQuery} />
    </>
  );
}
