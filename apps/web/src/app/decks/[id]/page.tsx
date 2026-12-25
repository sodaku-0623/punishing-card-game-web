import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import DeckDetailClient from './DeckDetailClient';
import { RouteIdProvider } from '@/lib/route-id';

export const metadata: Metadata = {
  title: '卡组编辑丨星轨竞技场',
  robots: { index: false, follow: true },
};

export function generateStaticParams() {
  return [{ id: 'default' }];
}

export default function DeckDetailPage() {
  return (
    <Suspense fallback={null}>
      <RouteIdProvider segment="decks">
        <DeckDetailClient />
      </RouteIdProvider>
    </Suspense>
  );
}
