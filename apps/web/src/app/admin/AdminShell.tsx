'use client';

import React from 'react';
import Link from 'next/link';
import { Activity, BookOpen, LayoutDashboard, LockKeyhole } from 'lucide-react';
import { AppShell } from '@/components/ui';
import { useAuth } from '@/lib/auth-context';

export const edgeDeployment = process.env.NEXT_PUBLIC_WS_TRANSPORT === 'native';

const pages = [
  { href: '/admin', title: '概览', icon: LayoutDashboard },
  { href: '/admin/cards', title: '卡牌管理', icon: BookOpen },
  { href: '/admin/monitor', title: '运行监控', icon: Activity },
];

export function formatUptime(seconds: number) {
  return `${Math.floor(seconds / 3600)} 时 ${Math.floor(seconds / 60) % 60} 分 ${seconds % 60} 秒`;
}

export function AdminShell({ path, action, children }: {
  path: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { isLoading, isAdmin, isLoggedIn, user } = useAuth();
  if (isLoading) return <AppShell><p role="status" className="py-24 text-center text-fg-muted">正在检查管理权限…</p></AppShell>;

  if (!isLoggedIn || !isAdmin) {
    return (
      <AppShell>
        <section className="mx-auto my-12 max-w-md rounded-dialog border border-hairline-primary bg-surface p-6 shadow-ceramic sm:p-8">
          <span className="mb-5 inline-flex h-12 w-12 items-center justify-center rounded-full bg-cobalt-soft text-cobalt-ink">
            <LockKeyhole className="h-5 w-5" />
          </span>
          <h1 className="text-title-md font-semibold text-fg">需要管理员权限</h1>
          <p className="mt-2 break-words text-body-md text-fg-secondary">
            {isLoggedIn ? `当前账号「${user?.nickname}」没有管理权限。请切换到管理员账号。` : '请先登录管理员账号，再访问这个页面。'}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4 text-body-sm font-medium">
            <Link href={`/login?redirect=${path}`} className="rounded-md bg-cobalt px-4 py-3 text-fg-on-accent hover:bg-cobalt-hover">
              使用管理员账号登录
            </Link>
            <Link href="/" className="text-fg-secondary hover:text-cobalt-ink">返回首页</Link>
          </div>
        </section>
      </AppShell>
    );
  }
  return (
    <AppShell wide className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-display-lg font-bold text-fg">管理中心</h1>
          <span className="rounded-full bg-cobalt-soft px-3 py-1 font-mono text-label-sm text-cobalt-ink">
            {edgeDeployment ? 'Cloudflare' : 'Node.js'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">{action}</div>
      </header>
      <nav className="flex gap-1 border-b border-hairline-primary sm:gap-4" aria-label="管理页面">
        {pages.map(({ href, title, icon: Icon }) => (
          <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}
            className={`inline-flex items-center gap-1.5 border-b-2 px-2 py-3 text-body-sm sm:px-4 ${
              path === href ? 'border-cobalt font-semibold text-cobalt-ink' : 'border-transparent text-fg-secondary hover:text-fg'
            }`}>
            <Icon className="hidden h-4 w-4 sm:block" />{title}
          </Link>
        ))}
      </nav>
      {children}
    </AppShell>
  );
}
