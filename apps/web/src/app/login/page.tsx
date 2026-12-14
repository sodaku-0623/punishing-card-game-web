'use client';

import React, { useState, Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  User, KeyRound, AlertCircle, ArrowRight, ShieldAlert, ArrowLeft, Sparkles, Eye, EyeOff,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Button, Input, ThemeToggle } from '@/components/ui';
import { cn } from '@/lib/cn';
import '@/styles/lobby.css';

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirect = searchParams.get('redirect') || '/';
  const redirectPath = /^\/(?![\/\\])/.test(redirect) && !/[\r\n\t]/.test(redirect) ? redirect : '/';
  const adminOnly = /^\/admin(?:[/?#]|$)/.test(redirectPath);
  const { login, register, user, isLoggedIn } = useAuth();
  const [registering, setRegistering] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [nickname, setNickname] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isLoggedIn || !user) return;
    if (adminOnly && user.role !== 'ADMIN') {
      setErrorMsg('该账号无后台权限，请使用管理员账号登录。');
      return;
    }
    router.replace(redirectPath);
  }, [isLoggedIn, user, adminOnly, redirectPath, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!username.trim() || !password) {
      setErrorMsg('请填写账号与密码。');
      return;
    }
    if (registering && username.trim().length < 3) {
      setErrorMsg('账号至少需要 3 个字符。');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const result = registering
        ? await register(username.trim(), password, nickname.trim() || undefined)
        : await login(username.trim(), password);
      if (!result.success) setErrorMsg(result.error || (registering ? '注册失败' : '登录失败'));
    } catch {
      setErrorMsg('暂时无法连接服务器，请稍后重试。');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="relative max-w-md w-full rounded-dialog border border-hairline-primary bg-surface/95 shadow-float backdrop-blur-md p-6 sm:p-9">
      <div className="text-center">
        <svg aria-hidden="true" viewBox="0 0 96 64" className="mx-auto w-20 mb-3 text-cobalt">
          <g fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="48" cy="32" r="26" opacity=".35" />
            <ellipse cx="48" cy="32" rx="46" ry="12" transform="rotate(-26 48 32)" />
          </g>
          <path fill="currentColor" d="M48 11Q50 29 67 32Q50 35 48 53Q46 35 29 32Q46 29 48 11" />
          <circle cx="75" cy="9" r="4" fill="currentColor" className="text-emerald" />
        </svg>
        <h1 className="text-display-lg font-bold text-fg">{registering ? '创建账号' : '欢迎回来'}</h1>
        <p className="mt-2 text-body-sm text-fg-secondary">
          {registering ? '用自己的昵称加入对局，保存卡组与战绩。' : '登录后可同步卡组、查看战绩与回放。'}
        </p>
      </div>
      <div className="mt-6 grid grid-cols-2 p-1 rounded-panel bg-sunken gap-1" role="group" aria-label="账号操作">
        {['登录', '注册'].map((label, idx) => (
          <button key={label} type="button" disabled={submitting} aria-pressed={Number(registering) === idx}
            className={cn('h-10 rounded-md text-body-md font-semibold transition-colors',
              Number(registering) === idx ? 'text-cobalt-ink bg-surface shadow-xs' : 'text-fg-secondary hover:text-fg')}
            onClick={() => {
              if (Number(registering) === idx) return;
              setRegistering(idx === 1);
              setShowPassword(false);
              setPassword('');
              setErrorMsg('');
            }}>
            {label}
          </button>
        ))}
      </div>
      {adminOnly && (
        <p className="mt-4 text-amber-ink text-body-sm inline-flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />访问后台需要管理员权限。
        </p>
      )}
      <form className="space-y-4 mt-5" onSubmit={handleSubmit}>
        <Input label="账号" name="username" required autoComplete="username"
          minLength={registering ? 3 : undefined} maxLength={registering ? 32 : undefined}
          value={username} onChange={(e) => setUsername(e.target.value)}
          placeholder={registering ? '3 至 32 个字符' : '请输入账号'}
          leftSlot={<User className="w-4 h-4" />} className="h-11" />
        {registering && (
          <Input label="昵称（选填）" name="nickname" autoComplete="nickname"
            value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder="留空时使用账号名"
            leftSlot={<Sparkles className="w-4 h-4" />} className="h-11" />
        )}
        <Input label="密码" type={showPassword ? 'text' : 'password'} name="password" required
          autoComplete={registering ? 'new-password' : 'current-password'}
          minLength={registering ? 6 : undefined} maxLength={128}
          value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder={registering ? '6 至 128 个字符' : '请输入密码'}
          leftSlot={<KeyRound className="w-4 h-4" />} className="h-11 pr-12"
          rightSlot={
            <button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'}
              onClick={() => setShowPassword((v) => !v)}
              className="w-8 h-8 flex items-center justify-center text-fg-muted hover:text-fg">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          } />
        {errorMsg && (
          <p role="alert" className="rounded-md bg-vermilion-soft text-vermilion-ink text-body-sm p-3 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />{errorMsg}
          </p>
        )}
        <div className="pt-1">
          <Button type="submit" variant="primary" size="lg" loading={submitting} className="w-full">
            {registering ? '注册并登录' : '登录'}<ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </form>
      <Link href="/rooms" className="flex justify-center items-center gap-2 mt-5 text-body-sm text-cobalt-ink hover:underline">
        以游客身份进入大厅<ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </section>
  );
}

export default function LoginPage() {
  return (
    <main className="orbit-login min-h-screen text-fg flex flex-col relative isolate overflow-hidden px-4 sm:px-8 py-5">
      <svg aria-hidden="true" viewBox="0 0 1320 600" className="orbit-login-sky">
        <g fill="none" stroke="currentColor" opacity=".25">
          <ellipse cx="660" cy="300" rx="640" ry="200" />
          <ellipse cx="660" cy="300" rx="615" ry="225" strokeDasharray="4 7" />
          <ellipse cx="660" cy="300" rx="565" ry="260" />
        </g>
        <g fill="currentColor">
          <circle cx="266" cy="458" r="5" />
          <circle cx="940" cy="74" r="4" />
          <circle cx="1010" cy="467" r="9" className="text-emerald" />
          <circle cx="379" cy="74" r="7" className="text-emerald" />
        </g>
      </svg>
      <header className="relative flex gap-3 justify-between items-center w-full max-w-shell mx-auto">
        <Link href="/" aria-label="返回首页" className="flex items-center gap-2 text-body-md font-semibold hover:text-cobalt-ink">
          <ArrowLeft className="w-4 h-4" />战双卡牌
        </Link>
        <ThemeToggle />
      </header>
      <div className="flex-1 flex items-center justify-center py-8">
        <Suspense fallback={<p role="status" className="relative text-body-md text-fg-secondary">正在加载登录页面…</p>}>
          <LoginFormContent />
        </Suspense>
      </div>
    </main>
  );
}
