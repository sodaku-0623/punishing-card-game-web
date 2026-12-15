'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, CircleUserRound, History, House, Layers3, Library, LogOut, Search, Shield, Swords, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Input } from './Input';
import { ThemeToggle } from './ThemeToggle';

const destinations = [
  ['/', '首页', House],
  ['/rooms', '对战', Swords],
  ['/decks', '卡组', Layers3],
  ['/cards', '图鉴', Library],
  ['/history', '战绩', History],
  ['/guide', '指南', BookOpen],
] as const;

export interface AppShellProps {
  children: React.ReactNode;
  wide?: boolean;
  steelBackdrop?: boolean;
  hideFooter?: boolean;
  className?: string;
}

function OrbitMark() {
  return (
    <svg aria-hidden width="40" height="40" viewBox="0 0 48 48" fill="currentColor" className="text-cobalt-ink">
      <path d="M26 1C26 17 30 20 46 22C30 25 26 30 22 47C22 31 18 27 2 25C18 22 22 18 26 1Z"/>
      <ellipse cx="24" cy="24" rx="25" ry="10" transform="rotate(-38 24 24)" stroke="currentColor" strokeWidth="2" fill="none"/>
      <circle cx="9" cy="11" r="3"/>
    </svg>
  );
}

export function AppShell({ children, wide = false, hideFooter = false, className }: AppShellProps) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { user, isLoggedIn, isAdmin, logout, updateNickname } = useAuth();
  const [profile, setProfile] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') || event.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      }
      if (event.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    try {
      const result = await updateNickname(name.trim());
      if (result.success) setProfile(false);
      else setError(result.error || '修改失败，请稍后重试');
    } catch {
      setError('连接失败，请检查网络后重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="orbit-shell bg-orbital-grid">
      <header className="orbit-bar">
        <Link href="/" className="orbit-wordmark" aria-label="战双卡牌首页">
          <OrbitMark />
          <span>战双卡牌<small>ORBIT TCG</small></span>
        </Link>
        <div className="flex items-center gap-2 md:gap-4">
          <button type="button" aria-label="搜索卡牌" className="flex md:hidden p-2 text-fg-secondary"
            onClick={() => { setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); }}>
            <Search size={19} />
          </button>
          <form className={cn('orbit-search', searchOpen && 'orbit-search-open')} role="search"
            onSubmit={event => {
              event.preventDefault();
              const query = searchRef.current?.value.trim();
              setSearchOpen(false);
              const link = '/cards' + (query ? '?q=' + encodeURIComponent(query) : '');
              if (pathname === '/cards') window.location.assign(link);
              else router.push(link);
            }}>
            <button type="submit" aria-label="提交搜索"><Search size={17} /></button>
            <input ref={searchRef} aria-label="搜索卡名、编号或效果" placeholder="搜索卡牌" type="search" maxLength={80} />
            <kbd className="hidden md:inline">Ctrl K</kbd>
            <button type="button" aria-label="关闭搜索" className="md:hidden" onClick={() => setSearchOpen(false)}><X size={18} /></button>
          </form>
          <ThemeToggle />
          {isAdmin && <Link href="/admin" aria-label="管理后台" title="管理后台" className="text-amber-ink"><Shield size={20} /></Link>}
          {isLoggedIn && user ? (
            <button className="orbit-user" type="button" aria-label="个人设置" title={user.nickname}
              onClick={() => { setName(user.nickname); setError(''); setProfile(true); }}>
              <b>{user.nickname.slice(0, 1)}</b><span>{user.nickname}</span>
            </button>
          ) : <Link href="/login" className="orbit-user"><CircleUserRound size={19} />登录</Link>}
        </div>
      </header>
      <nav className="orbit-nav" aria-label="主导航">
        {destinations.map(([href, label, Icon]) => {
          const current = pathname === href || (href !== '/' && pathname.startsWith(href + '/'));
          return <Link key={href} href={href} aria-current={current ? 'page' : undefined}>
            <Icon size={21} strokeWidth={current ? 2.3 : 1.75} aria-hidden />{label}
          </Link>;
        })}
      </nav>
      <main className={cn('w-full mx-auto min-w-0 flex-1 px-4 md:px-6 lg:px-8 py-5 md:py-7',
        wide ? 'max-w-shell-wide' : 'max-w-shell', className)}>{children}</main>
      {!hideFooter && <footer className="orbit-footer">
        <span>星轨竞技场 · 玩家社区项目</span>
        <span>卡牌插画与商标归库洛游戏所有，仅限非商业交流</span>
      </footer>}
      <Dialog open={profile} onClose={() => setProfile(false)} size="sm" title="个人设置">
        <form onSubmit={save} className="space-y-5">
          <Input label="指挥官昵称" required value={name} onChange={e => setName(e.target.value)} error={error} />
          <div className="flex items-center justify-between gap-3">
            <Button variant="danger-subtle" onClick={() => { setProfile(false); logout(); }}><LogOut size={16} />退出登录</Button>
            <Button variant="primary" type="submit" loading={saving} disabled={!name.trim()}>保存昵称</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
