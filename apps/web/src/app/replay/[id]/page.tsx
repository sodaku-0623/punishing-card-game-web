import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import ReplayClient from './ReplayClient';
import { RouteIdProvider } from '@/lib/route-id';

export const metadata: Metadata = {
  title: '对局回放丨星轨竞技场',
  robots: { index: false, follow: true },
};

export function generateStaticParams() {
  return [{ id: 'demo' }];
}

export default function ReplayPage() {
  return (
    <Suspense fallback={null}>
      <RouteIdProvider segment="replay">
        <ReplayClient />
      </RouteIdProvider>
    </Suspense>
  );
}
