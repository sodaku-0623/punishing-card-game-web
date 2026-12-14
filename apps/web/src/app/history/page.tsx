'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, CalendarDays, ChevronDown, Clock3, Film, LoaderCircle, Play,
  RefreshCw, Search, Swords, Trophy,
} from 'lucide-react';
import { apiUrl } from '@/lib/api';
import { AppShell, Button, Input, Select, Tabs, type TabItem } from '@/components/ui';
import '@/styles/replay.css';

interface GameHistoryItem {
  id: string;
  roomId: string;
  rngSeed?: string;
  winnerUserId?: string | null;
  isDraw: boolean;
  finishReason?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

type StatusFilter = 'ALL' | 'DECIDED' | 'DRAW' | 'ONGOING';
type SortMode = 'NEWEST' | 'OLDEST' | 'DURATION_DESC';

function duration(game: GameHistoryItem): number {
  if (!game.finishedAt) return 0;
  const ms = Date.parse(game.finishedAt) - Date.parse(game.startedAt);
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function RecordRow({ game }: { game: GameHistoryItem }) {
  const start = new Date(game.startedAt);
  const dateLabel = Number.isFinite(start.getTime()) ? start.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }) : '时间未知';
  const winner = game.winnerUserId;
  const finished = Boolean(game.finishedAt);
  return (
    <li className="archive-record">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-body font-bold">
          <span className="truncate" title={game.roomId}>房间 {game.roomId}</span>
        </div>
        <div className="flex items-center gap-1.5 text-caption text-fg-muted mt-1.5">
          <CalendarDays size={13} /><time dateTime={game.startedAt}>{dateLabel}</time>
        </div>
      </div>
      <div className="min-w-0">
        {!finished ? <span className="text-fg-muted">进行中</span>
          : game.isDraw ? <strong className="text-emerald-ink">双方平局</strong>
            : winner ? (
              <div className="flex items-center gap-1.5 text-body-sm font-medium">
                <Trophy aria-hidden="true" size={15} className="text-amber-ink shrink-0" />
                <span className="text-caption text-fg-muted shrink-0">胜者</span>
                <span title={winner} className="truncate">{winner}</span>
              </div>
            ) : <span className="text-fg-secondary">对局结束</span>}
        {game.finishReason && <p className="mt-1 text-caption text-fg-muted truncate" title={game.finishReason}>{game.finishReason}</p>}
      </div>
      <div className="archive-duration flex items-center gap-1.5 text-caption font-num text-fg-secondary" title="对局时长（分:秒）">
        <Clock3 size={14} />{finished ? clock(duration(game)) : '—'}
      </div>
      {finished && (
        <Link href={`/replay/${encodeURIComponent(game.id)}`} aria-label={`观看房间 ${game.roomId} 的回放`}
          className="archive-watch inline-flex items-center justify-center gap-2 text-cobalt-ink bg-cobalt-soft hover:text-fg-on-accent hover:bg-cobalt font-semibold text-body-sm px-4 h-10 rounded-full transition-colors">
          <Play className="fill-current" size={14} /> 观看回放
        </Link>
      )}
      <details className="col-span-full text-caption text-fg-muted group">
        <summary className="w-fit flex items-center cursor-pointer gap-1 hover:text-cobalt-ink">
          <ChevronDown className="group-open:rotate-180" size={14} /> 对局信息
        </summary>
        <div className="mt-2 p-3 rounded-panel bg-sunken select-text break-all space-y-1">
          <p>对局编号　{game.id}</p>
          {finished && game.rngSeed && <p>随机种子　{game.rngSeed}</p>}
          {winner && <p>胜者编号　{winner}</p>}
          {game.finishReason && <p>结算原因　{game.finishReason}</p>}
        </div>
      </details>
    </li>
  );
}

export default function HistoryPage() {
  const [records, setRecords] = useState<GameHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [sort, setSort] = useState<SortMode>('NEWEST');
  const refresh = () => setRevision((n) => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function loadHistory() {
      setLoading(true);
      setFetchError('');
      try {
        const response = await fetch(apiUrl('/api/history?limit=50'), { signal, cache: 'no-store' });
        if (!response.ok) {
          if (!signal.aborted) setFetchError(`读取对局记录失败（HTTP ${response.status}）。`);
          return;
        }
        const json = await response.json();
        if (signal.aborted) return;
        if (json.success && Array.isArray(json.data)) setRecords(json.data);
        else setFetchError('记录格式有误，请稍后再试。');
      } catch {
        if (!signal.aborted) setFetchError('暂时无法连接服务器，请检查网络后重试。');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    loadHistory();
    return () => controller.abort();
  }, [revision]);

  const finished = records.filter((r) => r.finishedAt);
  const decided = finished.filter((r) => !r.isDraw && r.winnerUserId).length;
  const draws = finished.filter((r) => r.isDraw).length;
  const average = finished.length
    ? clock(Math.round(finished.reduce((sum, g) => sum + duration(g), 0) / finished.length)) : '—';
  const filters: TabItem<StatusFilter>[] = [
    { id: 'ALL', label: '全部', count: records.length },
    { id: 'DECIDED', label: '已分胜负', count: decided },
    { id: 'DRAW', label: '平局', count: draws },
  ];
  // 两种后端目前只返回已结束对局，有进行中记录时才显示对应筛选。
  if (finished.length < records.length || status === 'ONGOING') {
    filters.push({ id: 'ONGOING', label: '进行中', count: records.length - finished.length });
  }

  const matches = useMemo(() => {
    const key = query.trim().toLowerCase();
    return records.filter((g) => {
      if (status === 'DECIDED' && (!g.finishedAt || g.isDraw || !g.winnerUserId)) return false;
      if (status === 'DRAW' && (!g.finishedAt || !g.isDraw)) return false;
      if (status === 'ONGOING' && g.finishedAt) return false;
      return !key || [g.id, g.roomId, g.winnerUserId, g.finishReason]
        .some((value) => value?.toLowerCase().includes(key));
    }).sort((a, b) => {
      if (sort === 'DURATION_DESC') return duration(b) - duration(a);
      return (Date.parse(a.startedAt) - Date.parse(b.startedAt)) * (sort === 'NEWEST' ? -1 : 1);
    });
  }, [records, query, status, sort]);

  return (
    <AppShell className="space-y-5">
      <header className="archive-hero">
        <div className="relative">
          <p className="inline-flex items-center gap-2 text-cobalt-ink text-caption font-semibold">
            <Film size={16} /> 战绩中心
          </p>
          <h1 className="mt-2 mb-2 text-title sm:text-display-lg font-bold">对局历史与回放归档</h1>
          <p className="text-body-sm text-fg-secondary">查看最近 50 场对局，切换双方视角复盘每一步。</p>
        </div>
        <div className="archive-summary">
          <svg className="archive-orbits" aria-hidden="true" viewBox="0 0 300 180" fill="none">
            <g stroke="currentColor" transform="rotate(-22 150 90)">
              <ellipse cx="150" cy="90" rx="143" ry="48" />
              <ellipse cx="150" cy="90" rx="122" ry="40" strokeDasharray="3 7" />
              <circle cx="7" cy="90" r="5" fill="currentColor" />
              <circle cx="265" cy="119" r="3" fill="currentColor" />
            </g>
          </svg>
          <div className="relative">
            <div className="text-stat sm:text-display font-num font-semibold text-cobalt-ink">{loading && !records.length ? '—' : records.length}</div>
            <p className="text-caption text-fg-secondary">对局记录</p>
          </div>
          <div className="relative">
            <div className="text-stat sm:text-display font-num font-semibold text-emerald-ink">{average}</div>
            <p className="text-caption text-fg-secondary">平均时长（分:秒）</p>
          </div>
        </div>
      </header>

      <section className="bg-surface rounded-dialog shadow-ceramic border border-hairline-subtle overflow-hidden" aria-label="回放列表">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 border-b border-hairline-subtle">
          <Tabs variant="segmented" items={filters} value={status} onChange={setStatus} />
          <div className="flex gap-2 lg:flex-1 sm:justify-end min-w-0 flex-wrap sm:flex-nowrap">
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索房间、对局编号、胜者或结算原因" aria-label="搜索对局"
              leftSlot={<Search size={16} />} containerClassName="lg:max-w-xs" />
            <Select aria-label="对局排序" value={sort} onChange={(e) => setSort(e.target.value as SortMode)}
              containerClassName="w-auto shrink-0">
              <option value="NEWEST">最新优先</option>
              <option value="OLDEST">最早优先</option>
              <option value="DURATION_DESC">时长最长</option>
            </Select>
            <Button variant="secondary" onClick={refresh} disabled={loading} aria-label="刷新记录" title="刷新记录">
              <RefreshCw className={loading ? 'animate-spin' : ''} size={15} />
            </Button>
          </div>
        </div>

        {fetchError && (
          <div className="flex items-center justify-center gap-3 bg-vermilion-soft text-vermilion-ink text-body-sm p-4" role="alert">
            <AlertTriangle size={18} />{fetchError}
            <button type="button" className="underline shrink-0" onClick={refresh}>重试</button>
          </div>
        )}
        {loading && !records.length ? (
          <div role="status" className="flex items-center justify-center gap-2 py-20 text-body-sm text-fg-muted">
            <LoaderCircle className="animate-spin" size={20} /> 正在读取对局记录…
          </div>
        ) : matches.length ? (
          <>
            <ul className="divide-y divide-hairline-subtle">{matches.map((game) => <RecordRow key={game.id} game={game} />)}</ul>
            <p className="px-5 py-3 text-caption text-fg-muted bg-surface-2">共显示 {matches.length} / {records.length} 场</p>
          </>
        ) : !fetchError && (
          <div className="flex flex-col items-center gap-3 py-16 px-4 text-center">
            <span className="w-14 h-14 inline-grid place-items-center rounded-full bg-cobalt-soft text-cobalt-ink">
              {records.length ? <Search size={24} /> : <Swords size={24} />}
            </span>
            <h2 className="text-title-sm font-semibold">{records.length ? '未找到匹配的对局' : '暂无回放记录'}</h2>
            <p className="text-body-sm text-fg-muted">{records.length ? '试试更短的关键词，或切换对局结果。' : '完成一场对局后，即可在这里回看。'}</p>
            {records.length ? (
              <Button variant="secondary" onClick={() => { setQuery(''); setStatus('ALL'); }}>清除筛选</Button>
            ) : (
              <Link className="inline-flex items-center gap-2 h-10 px-5 bg-cobalt hover:bg-cobalt-hover text-fg-on-accent rounded-full font-semibold text-body-sm" href="/rooms">
                <Swords size={15} />前往对战大厅
              </Link>
            )}
          </div>
        )}
      </section>
      {records.length > 0 && <Link href="/rooms" className="inline-flex gap-1.5 items-center text-body-sm text-cobalt-ink hover:underline"><Swords size={16} />前往对战大厅</Link>}
    </AppShell>
  );
}
