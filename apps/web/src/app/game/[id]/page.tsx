import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import GameClient from './GameClient';
import { RouteIdProvider } from '@/lib/route-id';

export const metadata: Metadata = {
  title: '对局中丨星轨竞技场',
  robots: { index: false, follow: true },
};

export function generateStaticParams() {
  return [{ id: 'room' }];
}

export default function GamePage() {
  return (
    <Suspense fallback={null}>
      <RouteIdProvider segment="game">
        <GameClient />
      </RouteIdProvider>
    </Suspense>
  );
}
