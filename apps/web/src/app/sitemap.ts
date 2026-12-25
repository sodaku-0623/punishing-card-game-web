import type { MetadataRoute } from 'next';
import { pages, site } from '@/lib/site-metadata';
import { ALL_OFFICIAL_CARDS } from '@/lib/cards-data';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...Object.keys(pages).map((path) => ({ url: new URL(path, site).href })),
    ...ALL_OFFICIAL_CARDS.map((card) => ({
      url: new URL(`/cards/${encodeURIComponent(card.cardNumber)}`, site).href,
    })),
  ];
}
