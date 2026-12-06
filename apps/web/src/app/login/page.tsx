'use client';

import React, { useState, Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  User,
  KeyRound,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  ShieldAlert,
  ArrowLeft,
  Sparkles,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import {
  Button,
  Input,
  Tabs,
  Badge,
  ThemeToggle,
} from '@/components/ui';

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectPath = searchParams.get('redirect') || '/';

  const { login, register, user, isLoggedIn } = useAuth();

  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nickname, setNickname] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isLoggedIn && user) {
      if (redirectPath === '/admin' && user.role !== 'ADMIN') {
        setErrorMsg('当前登录账号无管理员权限，如需进入后台请使用管理员账号登录');
      } else {
        router.push(redirectPath);
      }
    }
  }, [isLoggedIn, user, redirectPath, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!username.trim() || !password) {
      setErrorMsg('请填写完整的账号与密码');
      return;
    }

    setSubmitting(true);
    try {
      if (activeTab === 'login') {
        const result = await login(username.trim(), password);
        if (result.success) {
          setSuccessMsg('接入成功，正在同步巴比伦尼亚终端...');
          setTimeout(() => {
            router.push(redirectPath);
          }, 500);
        } else {
          setErrorMsg(result.error || '登录失败');
        }
      } else {
        if (password.length < 6) {
          setErrorMsg('密码长度不能少于 6 个字符');
          setSubmitting(false);
          return;
        }
        const result = await register(username.trim(), password, nickname.trim() || undefined);
        if (result.success) {
          setSuccessMsg('指挥官档案建立成功，正在接入终端网络...');
          setTimeout(() => {
            router.push(redirectPath);
          }, 700);
        } else {
          setErrorMsg(result.error || '注册失败');
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-4xl rounded-dialog border border-hairline-primary bg-surface shadow-float overflow-hidden pgr-enter">
      <div className="h-1 w-full bg-cobalt" aria-hidden="true" />
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* 左侧 5 列：巴比伦尼亚建筑档案识别台 */}
        <div className="hidden lg:flex lg:col-span-5 flex-col justify-between p-8 border-r border-hairline-subtle bg-vitrine-grid">
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-9 w-9 rounded-sm bg-fg text-fg-inverse inline-flex items-center justify-center shadow-ceramic"
              >
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                  <circle cx="9" cy="9" r="6.2" stroke="currentColor" strokeWidth="1.4" />
                  <circle cx="9" cy="9" r="2.2" fill="currentColor" />
                  <path d="M9 1.2V4M9 14V16.8M1.2 9H4M14 9H16.8" stroke="currentColor" strokeWidth="1.3" />
                </svg>
              </span>
              <div>
                <div className="font-display text-body-md font-bold text-fg">
                  战双帕弥什 卡牌对战
                </div>
                <div className="font-mono text-eyebrow uppercase text-fg-muted">
                  BABYLONIA ARCHIVE
                </div>
              </div>
            </div>

            <div className="h-px bg-hairline-primary" />

            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 font-mono text-eyebrow uppercase text-cobalt-ink">
                <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />
                <span>IDENTITY PROTOCOL</span>
              </div>
              <h1 className="font-display text-display-lg font-bold text-fg leading-snug">
                指挥官身份
                <br />
                安全接入协议
              </h1>
              <p className="text-body-sm text-fg-secondary leading-relaxed">
                登录后可云端同步 50 张自定构筑、保留完整战绩与回放档案，并以专属代号随时接入实时对战席位。
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-6 border-t border-hairline-primary">
            <div className="rounded-sm bg-surface border border-hairline-subtle p-3.5 shadow-xs space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-micro uppercase text-cobalt-ink">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>SECURITY LEVEL · VERIFIED</span>
              </div>
              <div className="text-label-sm text-fg-secondary">
                随机盐口令散列 · 会话签名隔离 · 访客身份大厅可用
              </div>
            </div>
          </div>
        </div>

        {/* 右侧 7 列：白瓷 / 碳黑登录与注册面板 */}
        <div className="lg:col-span-7 p-6 sm:p-8 md:p-10 flex flex-col justify-between bg-surface">
          <div>
            {/* 移动端紧凑标头 */}
            <div className="flex lg:hidden items-center justify-between pb-4 mb-5 border-b border-hairline-subtle">
              <div>
                <div className="font-display text-body-md font-bold text-fg">
                  战双帕弥什 卡牌对战
                </div>
                <div className="font-mono text-micro uppercase text-fg-muted">
                  BABYLONIA TCG TERMINAL
                </div>
              </div>
              <Badge variant="cobalt">AUTH</Badge>
            </div>

            {redirectPath.startsWith('/admin') && (
              <div
                role="alert"
                className="mb-6 p-3.5 rounded-sm border border-vermilion-border bg-vermilion-soft text-label-sm text-vermilion-ink flex items-center gap-2.5"
              >
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>后台管理系统受管理员权限限制，请使用管理员账号登录。</span>
              </div>
            )}

            <div className="flex items-center justify-between mb-5">
              <div>
                <p className="font-mono text-eyebrow uppercase text-fg-muted">
                  COMMANDER ACCESS
                </p>
                <h2 className="font-display text-title-md font-bold text-fg mt-0.5">
                  {activeTab === 'login' ? '指挥官登录' : '建立新指挥官档案'}
                </h2>
              </div>
              <Badge variant="neutral">AUTH-V2</Badge>
            </div>

            <Tabs
              variant="underline"
              items={[
                { id: 'login', label: '指挥官登录' },
                { id: 'register', label: '新指挥官注册' },
              ]}
              value={activeTab}
              onChange={(val) => {
                setActiveTab(val);
                setErrorMsg(null);
                setSuccessMsg(null);
              }}
              className="mb-6"
            />

            {errorMsg && (
              <div
                role="alert"
                className="mb-5 p-3 rounded-sm border border-vermilion-border bg-vermilion-soft text-label-sm text-vermilion-ink flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="mb-5 p-3 rounded-sm border border-emerald-border bg-emerald-soft text-label-sm text-emerald-ink flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="账号 / 用户名"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="请输入账号代号（至少 3 位）"
                leftSlot={<User className="w-4 h-4" />}
                className="font-mono"
              />

              <Input
                label="身份验证密码"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete={activeTab === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={activeTab === 'login' ? '请输入登录密码' : '请设置密码（至少 6 位）'}
                leftSlot={<KeyRound className="w-4 h-4" />}
                rightSlot={
                  <button
                    type="button"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="text-fg-muted hover:text-fg transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
                className="font-mono"
              />

              {activeTab === 'register' && (
                <Input
                  label="指挥官显示昵称（选填）"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="例如：露西亚·鸦羽 / 灰鸦队长"
                  leftSlot={<Sparkles className="w-4 h-4" />}
                  hint="留空将默认使用账号名，随时可在顶部身份栏修改。"
                />
              )}

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  className="w-full"
                >
                  <span>{activeTab === 'login' ? '接入对战终端' : '建立档案并接入'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </form>
          </div>

          <div className="mt-8 pt-4 border-t border-hairline-subtle flex flex-wrap items-center justify-between gap-2 text-label-sm">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-fg-secondary hover:text-cobalt-ink transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回首页</span>
            </Link>
            <Link href="/rooms" className="text-cobalt-ink hover:underline font-medium">
              以游客身份直接前往大厅 →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-orbital-grid text-fg flex flex-col items-center justify-center p-4 sm:p-6 relative">
      <div className="w-full max-w-4xl flex items-center justify-end mb-4">
        <ThemeToggle />
      </div>
      <Suspense
        fallback={
          <div className="rounded-panel border border-hairline-primary bg-surface px-6 py-4 text-body-sm text-fg-secondary shadow-ceramic flex items-center gap-3">
            <span
              aria-hidden="true"
              className="h-4 w-4 border-2 border-cobalt border-t-transparent rounded-full animate-spin"
            />
            <span>正在建立安全信道...</span>
          </div>
        }
      >
        <LoginFormContent />
      </Suspense>
    </main>
  );
}
