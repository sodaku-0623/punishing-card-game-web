import React from 'react';
import { pageMetadata, pages } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { breadcrumbSchema, pageSchema } from '@/lib/structured-data';
import GuidePageClient from './PageClient';

export const metadata = pageMetadata('/guide');

export default function GuidePage() {
  return (
    <>
      <JsonLd data={[
        pageSchema({ name: pages['/guide'][0], description: pages['/guide'][1], path: '/guide' }),
        breadcrumbSchema([{ name: '首页', path: '/' }, { name: '新手指南', path: '/guide' }]),
      ]} />
      <GuidePageClient />
    </>
  );
}
