import React from 'react';
import { pageMetadata, pages } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { breadcrumbSchema, pageSchema } from '@/lib/structured-data';
import RoomsPageClient from './PageClient';

export const metadata = pageMetadata('/rooms');

export default function RoomsPage() {
  return (
    <>
      <JsonLd data={[
        pageSchema({ name: pages['/rooms'][0], description: pages['/rooms'][1], path: '/rooms' }),
        breadcrumbSchema([{ name: '首页', path: '/' }, { name: '对战大厅', path: '/rooms' }]),
      ]} />
      <RoomsPageClient />
    </>
  );
}
