import React from 'react';
import { pageMetadata, pages } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { breadcrumbSchema, pageSchema } from '@/lib/structured-data';
import DecksPageClient from './PageClient';

export const metadata = pageMetadata('/decks');

export default function DecksPage() {
  return (
    <>
      <JsonLd data={[
        pageSchema({ type: 'CollectionPage', name: pages['/decks'][0], description: pages['/decks'][1], path: '/decks' }),
        breadcrumbSchema([{ name: '首页', path: '/' }, { name: '卡组库', path: '/decks' }]),
      ]} />
      <DecksPageClient />
    </>
  );
}
