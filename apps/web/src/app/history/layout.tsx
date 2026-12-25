import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: '对局历史丨星轨竞技场',
  description: '查看《战双帕弥什卡牌对战》最近的对局记录，切换双方视角逐步复盘每一步操作。',
  robots: { index: false, follow: true },
};

export default function HistoryLayout({ children }: { children: ReactNode }) {
  return children;
}
