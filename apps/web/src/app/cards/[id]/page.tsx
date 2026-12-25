import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CardDetailClient from './CardDetailClient';
import { RouteIdProvider } from '@/lib/route-id';
import { ALL_OFFICIAL_CARDS, findCardByNumberOrId } from '@/lib/cards-data';
import { cardPageMetadata, siteName } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { breadcrumbSchema, pageSchema } from '@/lib/structured-data';

const isStaticExport = process.env.OUTPUT_EXPORT === 'true' || process.env.CF_PAGES === '1';

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** 静态导出 (Cloudflare) 生成全部卡牌页面；自建部署保留动态 SSR，其余卡号按需渲染 */
export function generateStaticParams() {
  return isStaticExport
    ? ALL_OFFICIAL_CARDS.map((card) => ({ id: card.cardNumber }))
    : [{ id: 'BP01-001' }];
}

export function generateMetadata({ params }: { params: { id: string } }): Metadata {
  const card = findCardByNumberOrId(safeDecode(params.id));
  if (!card) return { title: '卡牌档案未检出丨' + siteName, robots: { index: false, follow: true } };
  return cardPageMetadata(card);
}

type SearchParams = Record<string, string | string[] | undefined>;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function CardDetailPage({
  params, searchParams,
}: { params: { id: string }; searchParams?: SearchParams }) {
  const card = findCardByNumberOrId(safeDecode(params.id));
  if (!card) notFound();
  // 静态导出页面不读取请求期查询参数，由客户端挂载后从地址栏补读
  const initialVariantKey = isStaticExport ? undefined : firstParam(searchParams?.variant);
  const initialFromQuery = isStaticExport ? undefined : firstParam(searchParams?.from);

  const metadata = cardPageMetadata(card);
  const description = typeof metadata.description === 'string' ? metadata.description : '';
  const path = `/cards/${encodeURIComponent(card.cardNumber)}`;

  return (
    <>
      <JsonLd data={[
        pageSchema({ name: `${card.name}（${card.cardNumber}）`, description, path }),
        breadcrumbSchema([
          { name: '首页', path: '/' },
          { name: '卡牌图鉴', path: '/cards' },
          { name: card.name, path },
        ]),
      ]} />
      <RouteIdProvider segment="cards" initialId={card.cardNumber}>
        <CardDetailClient initialVariantKey={initialVariantKey} initialFromQuery={initialFromQuery} />
      </RouteIdProvider>
    </>
  );
}
