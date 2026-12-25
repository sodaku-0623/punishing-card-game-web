import React from 'react';
import { pageMetadata, pages } from '@/lib/site-metadata';
import { JsonLd } from '@/components/seo/JsonLd';
import { pageSchema, websiteSchema } from '@/lib/structured-data';
import HomeClient from './PageClient';

export const metadata = pageMetadata('/');

export default function HomePage() {
  return (
    <>
      <JsonLd data={[
        websiteSchema(),
        pageSchema({ name: pages['/'][0], description: pages['/'][1], path: '/' }),
      ]} />
      <HomeClient />
    </>
  );
}
