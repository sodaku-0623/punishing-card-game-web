import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import RoomClient from './RoomClient';
import { RouteIdProvider } from '@/lib/route-id';

export const metadata: Metadata = {
  title: '等待室丨星轨竞技场',
  robots: { index: false, follow: true },
};

export function generateStaticParams() {
  return [{ id: 'lobby' }];
}

export default function RoomPage() {
  return (
    <Suspense fallback={null}>
      <RouteIdProvider segment="rooms">
        <RoomClient />
      </RouteIdProvider>
    </Suspense>
  );
}
