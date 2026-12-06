'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Menu,
  X,
  Shield,
  LogIn,
  LogOut,
  Edit3,
  Check,
  User,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { cn } from '@/lib/cn';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Input } from './Input';
import { ThemeToggle } from './ThemeToggle';

interface NavItem {
  href: string;
  label: string;
  en: string;
  code: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', label: '首页', en: 'HOME', code: '00' },
  { href: '/rooms', label: '对战大厅', en: 'LOBBY', code: '01' },
  { href: '/decks', label: '卡组工坊', en: 'DECKS', code: '02' },
  { href: '/cards', label: '全卡档案', en: 'ARCHIVE', code: '03' },
  { href: '/history', label: '战绩', en: 'HISTORY', code: '04' },
  { href: '/guide', label: '规则', en: 'GUIDE', code: '05' },
];

export interface AppShellProps {
  children: React.ReactNode;
  /** 是否使用更宽的工作区容器（如图鉴与卡组构筑台） */
  wide?: boolean;
  /** 兼容参数：采用建筑网格底纹 */
  steelBackdrop?: boolean;
  /** 是否隐藏页脚 */
  hideFooter?: boolean;
  className?: string;
}

/**
 * 巴比伦尼亚白瓷协议 V2.0 全局导航外壳
 * 64px 磨砂陶瓷/碳黑顶栏 + 胶囊主导航 + 显眼双态昼夜切换开关 + 极简页脚
 */
export function AppShell({
  children,
  wide = false,
  steelBackdrop = false,
  hideFooter = false,
  className,
}: AppShellProps) {
  const pathname = usePathname() || '/';
  const { user, isLoggedIn, isAdmin, logout, updateNickname } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editNameOpen, setEditNameOpen] = useState(false);
  const [newNickname, setNewNickname] = useState('');
  const [updatingName, setUpdatingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const isNavActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

  const handleOpenEditName = () => {
    if (!user) return;
    setNewNickname(user.nickname);
    setNameError(null);
    setEditNameOpen(true);
    setMobileMenuOpen(false);
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newNickname.trim();
    if (!trimmed) {
      setNameError('指挥官名称不能为空');
      return;
    }
    setUpdatingName(true);
    setNameError(null);
    try {
      const res = await updateNickname(trimmed);
      if (res.success) {
        setEditNameOpen(false);
      } else {
        setNameError(res.error || '更新失败');
      }
    } finally {
      setUpdatingName(false);
    }
  };

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col text-fg',
        steelBackdrop ? 'bg-orbital-grid' : 'bg-orbital-grid',
      )}
    >
      {/* 64px 磨砂白瓷 / 碳黑建筑顶栏 */}
      <header className="sticky top-0 z-sticky h-16 bg-glass/88 border-b border-hairline-primary shadow-xs backdrop-blur-md">
        <div
          className={cn(
            'mx-auto h-full px-4 md:px-6 lg:px-8 flex items-center justify-between gap-3',
            wide ? 'max-w-shell-wide' : 'max-w-shell',
          )}
        >
          {/* 左侧：巴比伦尼亚双环几何徽标 + 简洁字标 */}
          <Link
            href="/"
            className="group flex items-center gap-2.5 shrink-0 focus-visible:outline-offset-4"
          >
            <span
              aria-hidden="true"
              className="relative flex h-8 w-8 items-center justify-center rounded-sm bg-fg text-fg-inverse shadow-ceramic transition-transform duration-fast group-hover:scale-105"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
              >
                <circle cx="9" cy="9" r="6.2" stroke="currentColor" strokeWidth="1.4" />
                <circle cx="9" cy="9" r="2.2" fill="currentColor" />
                <path d="M9 1.2V4M9 14V16.8M1.2 9H4M14 9H16.8" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            </span>
            <div className="flex items-center gap-2">
              <span className="font-display text-title-sm font-bold tracking-tight text-fg whitespace-nowrap">
                战双卡牌
              </span>
              <span
                aria-hidden="true"
                className="hidden xl:inline-block h-3.5 w-px bg-hairline-primary"
              />
              <span className="hidden xl:inline font-mono text-eyebrow uppercase text-fg-muted whitespace-nowrap">
                BABYLONIA TCG
              </span>
            </div>
          </Link>

          {/* 中部：精工胶囊导航组 */}
          <nav
            aria-label="主导航"
            className="hidden lg:inline-flex items-center gap-0.5 rounded-full bg-sunken border border-hairline-subtle shadow-inset-well p-1"
          >
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full h-8 px-3.5 text-label-sm whitespace-nowrap transition-all duration-fast ease-enter',
                    active
                      ? 'bg-surface text-fg font-semibold border border-hairline-subtle shadow-ceramic'
                      : 'text-fg-secondary hover:text-fg font-medium',
                  )}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-cobalt shrink-0"
                    />
                  )}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* 右侧：显眼昼夜双态切换开关 + 指挥官身份胶囊 */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle className="hidden sm:inline-grid" />
            <ThemeToggle compact className="inline-grid sm:hidden" />

            {isAdmin && (
              <Link
                href="/admin"
                className={cn(
                  'hidden md:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-sm border text-label-sm font-medium transition-colors duration-fast whitespace-nowrap',
                  isNavActive('/admin')
                    ? 'border-amber-border bg-amber-soft text-amber-ink'
                    : 'border-hairline-primary bg-surface text-fg-secondary hover:text-fg hover:border-hairline-strong',
                )}
              >
                <Shield className="w-3.5 h-3.5 text-amber-ink" />
                <span>管理</span>
              </Link>
            )}

            {isLoggedIn && user ? (
              <div className="hidden sm:flex items-center gap-1.5 pl-2 border-l border-hairline-subtle">
                <button
                  type="button"
                  onClick={handleOpenEditName}
                  title="点击修改指挥官名称"
                  className="group inline-flex items-center gap-2 h-8 px-2.5 rounded-full border border-hairline-primary bg-surface hover:border-cobalt-border shadow-xs transition-colors duration-fast cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-5 w-5 rounded-full inline-flex items-center justify-center text-micro font-mono font-bold shrink-0',
                      user.role === 'ADMIN'
                        ? 'bg-amber-soft text-amber-ink'
                        : 'bg-cobalt-soft text-cobalt-ink',
                    )}
                  >
                    {user.role === 'ADMIN' ? '管' : user.nickname.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-label-sm font-medium text-fg max-w-28 truncate">
                    {user.nickname}
                  </span>
                  <Edit3 className="w-3 h-3 text-fg-muted group-hover:text-cobalt-ink shrink-0" />
                </button>

                <Button
                  variant="icon"
                  size="sm"
                  onClick={logout}
                  aria-label="退出登录"
                  title="退出当前账号"
                  className="rounded-full hover:border-vermilion-border hover:text-vermilion-ink"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : (
              <Link href="/login" className="hidden sm:inline-flex">
                <Button variant="secondary" size="sm" className="rounded-full px-3.5">
                  <LogIn className="w-3.5 h-3.5 text-cobalt-ink" />
                  <span>登录</span>
                </Button>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? '关闭导航菜单' : '打开导航菜单'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden h-8 w-8 rounded-full inline-flex items-center justify-center border border-hairline-primary bg-surface text-fg-secondary hover:text-fg hover:border-hairline-strong shadow-xs transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* 移动端滑出菜单 */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-hairline-primary bg-surface shadow-float animate-in fade-in slide-in-from-top-2 duration-fast">
            <nav aria-label="移动端导航" className="px-4 py-4 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const active = isNavActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      'flex items-center justify-between px-3.5 py-2.5 rounded-sm border transition-colors duration-fast',
                      active
                        ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-semibold'
                        : 'border-transparent text-fg-secondary hover:bg-surface-2 hover:text-fg',
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-eyebrow text-fg-muted">{item.code}</span>
                      <span className="text-body-md font-medium">{item.label}</span>
                    </div>
                    <span className="font-mono text-eyebrow uppercase text-fg-muted">
                      {item.en}
                    </span>
                  </Link>
                );
              })}

              {isAdmin && (
                <Link
                  href="/admin"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-sm border border-amber-border bg-amber-soft text-amber-ink"
                >
                  <span className="text-body-md font-medium flex items-center gap-2">
                    <Shield className="w-4 h-4" />
                    管理控制台
                  </span>
                  <span className="font-mono text-eyebrow uppercase">ADMIN</span>
                </Link>
              )}

              <div className="pt-3 mt-2 border-t border-hairline-subtle flex items-center justify-between gap-2">
                {isLoggedIn && user ? (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenEditName}
                      className="flex items-center gap-2 text-body-sm text-fg hover:text-cobalt-ink cursor-pointer"
                    >
                      <User className="w-4 h-4 text-cobalt-ink" />
                      <span>{user.nickname}</span>
                      <Edit3 className="w-3.5 h-3.5 text-fg-muted" />
                    </button>
                    <Button
                      variant="danger-subtle"
                      size="sm"
                      onClick={() => {
                        logout();
                        setMobileMenuOpen(false);
                      }}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>退出</span>
                    </Button>
                  </>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="w-full"
                  >
                    <Button variant="primary" size="md" className="w-full">
                      <LogIn className="w-4 h-4" />
                      <span>指挥官登录 / 注册</span>
                    </Button>
                  </Link>
                )}
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* 主内容区域 */}
      <main
        className={cn(
          'flex-1 w-full mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8',
          wide ? 'max-w-shell-wide' : 'max-w-shell',
          className,
        )}
      >
        {children}
      </main>

      {/* 极简两栏建筑页脚 */}
      {!hideFooter && (
        <footer className="border-t border-hairline-primary bg-surface/90 mt-auto">
          <div
            className={cn(
              'mx-auto px-4 md:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-label-sm text-fg-muted',
              wide ? 'max-w-shell-wide' : 'max-w-shell',
            )}
          >
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cobalt" />
              <span className="font-mono text-eyebrow uppercase">BABYLONIA ARCHIVE</span>
              <span className="text-hairline-strong">·</span>
              <span>官方《综合规则》V1.4 · 490 张卡牌权威引擎</span>
            </div>
            <div>卡牌插画与商标权利归库洛游戏所有，仅限非商业交流</div>
          </div>
        </footer>
      )}

      {/* 快捷修改指挥官名称弹窗 */}
      <Dialog
        open={editNameOpen}
        onClose={() => setEditNameOpen(false)}
        title="修改指挥官作战名称"
        subtitle="COMMANDER IDENTITY"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditNameOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={updatingName}
              onClick={handleSaveNickname}
            >
              <Check className="w-3.5 h-3.5" />
              <span>确认修改</span>
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveNickname} className="space-y-4">
          <Input
            label="新作战代号 / 指挥官名称"
            required
            value={newNickname}
            onChange={(e) => setNewNickname(e.target.value)}
            placeholder="例如：露西亚·鸦羽 / 灰鸦指挥官"
            error={nameError}
            hint="更改后将立即在对战房间、对局记录与战报广播中生效。"
          />
        </form>
      </Dialog>
    </div>
  );
}
