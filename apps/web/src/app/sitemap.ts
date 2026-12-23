import type { MetadataRoute } from 'next';
import { pages, site } from '@/lib/site-metadata';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return Object.keys(pages).map(path => ({ url: new URL(path, site).href }));
}
