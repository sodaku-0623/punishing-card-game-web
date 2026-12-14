'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Download, RefreshCw, Upload } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { OFFICIAL_STARTER_DECKS } from '@/lib/starter-decks';
import { Button, Dialog } from '@/components/ui';
import { AdminShell, edgeDeployment, formatUptime } from './AdminShell';

interface AdminStats {
  totalCards: number;
  activeCards: number;
  inactiveCards: number;
  activeRooms: number;
  activeGames: number;
  uptimeSeconds: number;
  memoryRssMb: number;
  rulesEngineVersion: string;
  serverTimestamp: number;
}

export default function AdminDashboardPage() {
  const { isAdmin, authFetch } = useAuth();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [input, setInput] = useState('');
  const [importError, setImportError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const closeImport = useCallback(() => { if (!busy) setShowImport(false); }, [busy]);

  const refresh = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const response = await authFetch('/api/admin/stats');
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) throw new Error();
      setStats(result.data);
      setError('');
    } catch {
      setError('无法获取最新数据，请稍后刷新。');
    } finally {
      setLoading(false);
    }
  }, [authFetch, isAdmin]);

  useEffect(() => { void refresh(); }, [refresh]);

  const exportCards = async () => {
    setBusy(true);
    setNotice('');
    try {
      const response = await authFetch('/api/admin/cards?take=1000');
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error();
      if (result.total > result.data.length) {
        setNotice('卡牌数超过接口单次读取上限，已停止导出以免遗漏。');
        return;
      }
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `zhanshuang-cards-${Date.now()}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setNotice('卡表下载失败，请检查网络和登录状态。');
    } finally {
      setBusy(false);
    }
  };

  const importCards = async () => {
    let cards;
    try {
      const parsed = JSON.parse(input);
      cards = Array.isArray(parsed) ? parsed : parsed?.cards;
      if (!Array.isArray(cards) || !cards.length || cards.length > 1000) throw new Error();
    } catch {
      setImportError('请检查 JSON 格式，单次需提供 1 到 1000 张卡牌。');
      return;
    }
    setBusy(true);
    setImportError('');
    try {
      const response = await authFetch('/api/admin/cards/batch', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cards }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setImportError(result.error || '导入失败，请核对字段。');
        return;
      }
      setNotice(`已导入 ${result.data.importedCount} 张新卡，更新 ${result.data.updatedCount} 张卡牌。`);
      setShowImport(false);
      setInput('');
      void refresh();
    } catch {
      setImportError('未收到导入结果，请先刷新卡表核对。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminShell path="/admin" action={
      <Button variant="secondary" onClick={refresh} disabled={loading}>
        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> 刷新概览
      </Button>
    }>
      {error && <p role="alert" className="text-body-md text-vermilion-ink">{error}</p>}
      <div className="grid gap-5 lg:grid-cols-3">
        <section className="overflow-hidden rounded-dialog border border-hairline-primary bg-surface shadow-ceramic lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
            <h2 className="text-title-md font-semibold text-fg">服务状态</h2>
            <span className="text-caption text-fg-muted">
              {stats && `更新于 ${new Date(stats.serverTimestamp).toLocaleTimeString()}`}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
            {[
              ['活跃房间', stats?.activeRooms], ['进行中对局', stats?.activeGames],
              ['已启用卡牌', stats?.activeCards], ['已下架', stats?.inactiveCards],
            ].map(([label, value]) => (
              <div key={label} className="rounded-panel bg-surface-2 px-4 py-5">
                <dt className="text-body-sm text-fg-secondary">{label}</dt>
                <dd className="mt-1 font-num text-display-lg text-cobalt-ink">{value ?? '—'}</dd>
              </div>
            ))}
          </dl>
          <dl className="space-y-3 px-5 pb-5 text-body-sm text-fg-secondary">
            <div className="flex flex-wrap justify-between gap-2"><dt>规则版本</dt><dd className="text-fg">{stats?.rulesEngineVersion ?? '—'}</dd></div>
            {!edgeDeployment && (
              <>
                <div className="flex flex-wrap justify-between gap-2"><dt>运行时间</dt><dd className="text-fg">{stats ? formatUptime(stats.uptimeSeconds) : '—'}</dd></div>
                <div className="flex flex-wrap justify-between gap-2"><dt>常驻内存</dt><dd className="text-fg">{stats ? `${stats.memoryRssMb} MB` : '—'}</dd></div>
              </>
            )}
          </dl>
          <div className="flex flex-wrap gap-5 border-t border-hairline-subtle p-5 text-body-sm font-medium text-cobalt-ink">
            <Link href="/admin/monitor" className="inline-flex items-center gap-1">查看运行监控 <ArrowUpRight className="h-4 w-4" /></Link>
            <Link href="/rooms" className="inline-flex items-center gap-1">前往大厅 <ArrowUpRight className="h-4 w-4" /></Link>
          </div>
        </section>
        <section className="flex flex-col gap-4 rounded-dialog border border-cobalt-border bg-cobalt-soft/60 p-5">
          <h2 className="text-title-md font-semibold text-fg">卡牌数据</h2>
          <p className="text-body-md text-fg-secondary">
            {stats && `共 ${stats.totalCards} 张卡牌。`}
            {edgeDeployment ? '当前卡表随 Cloudflare 版本发布，在线仅可查阅或导出。' : '导入同编号卡牌会更新原记录，建议先导出当前卡表。'}
          </p>
          <Link href="/admin/cards" className="mt-auto rounded-md bg-cobalt px-4 py-3 text-center text-body-sm font-semibold text-fg-on-accent hover:bg-cobalt-hover">
            {edgeDeployment ? '查阅卡表' : '编辑卡表与查看版本'}
          </Link>
          <div className="flex flex-wrap gap-2">
            <Button className="flex-1" variant="secondary" onClick={exportCards} disabled={busy}>
              <Download className="h-4 w-4" /> 导出卡表
            </Button>
            {!edgeDeployment && <Button className="flex-1" variant="secondary" disabled={busy} onClick={() => { setShowImport(true); setImportError(''); }}>
              <Upload className="h-4 w-4" /> 批量导入
            </Button>}
          </div>
          {notice && <p role="status" className="text-body-sm text-fg">{notice}</p>}
        </section>
      </div>
      <section className="rounded-dialog border border-hairline-primary bg-surface p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-title-sm font-semibold text-fg">官方预组</h2>
          <Link href="/decks" className="text-body-sm text-cobalt-ink hover:underline">查看全部卡组</Link>
        </div>
        <ul className="grid gap-3 md:grid-cols-3">
          {OFFICIAL_STARTER_DECKS.map((deck) => (
            <li key={deck.id} className="rounded-panel bg-surface-2 p-4 text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-fg">{deck.name}</strong>
                <span className="shrink-0 font-num text-emerald-ink">{deck.cards.reduce((n, c) => n + c.count, 0)} 张</span>
              </div>
              <p className="mt-2 text-fg-secondary">{deck.description}</p>
            </li>
          ))}
        </ul>
      </section>
      <Dialog open={showImport} onClose={closeImport} title="批量导入卡牌" size="lg"
        footer={<>
          <Button variant="secondary" disabled={busy} onClick={() => setShowImport(false)}>取消</Button>
          <Button loading={busy} disabled={!input.trim() || busy} onClick={importCards}>确认导入</Button>
        </>}>
        <p className="mb-3 text-body-sm text-fg-secondary">粘贴 JSON 数组或包含 cards 数组的对象。相同卡号会更新原记录，一次最多导入 1000 张。</p>
        <textarea aria-label="卡牌 JSON" value={input} onChange={(event) => setInput(event.target.value)}
          className="h-56 w-full rounded-md border border-hairline-primary bg-sunken p-3 font-mono text-body-sm text-fg" />
        {importError && <p role="alert" className="mt-2 text-body-sm text-vermilion-ink">{importError}</p>}
      </Dialog>
    </AdminShell>
  );
}
