'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Clock,
  Play,
  RefreshCw,
  Search,
  Swords,
  Trophy,
} from 'lucide-react';
import { apiUrl } from '@/lib/api';
import {
  AppShell,
  Badge,
  Button,
  HudRule,
  Input,
  SectionHeader,
  Select,
  Tabs,
  type TabItem,
} from '@/components/ui';

interface GameHistoryItem {
  id: string;
  roomId: string;
  rngSeed: string;
  winnerUserId?: string | null;
  isDraw: boolean;
  finishReason?: string | null;
  startedAt: string;
  finishedAt?: string | null;
}

type StatusFilter = 'ALL' | 'DECIDED' | 'DRAW' | 'ONGOING';
type SortMode = 'NEWEST' | 'OLDEST' | 'DURATION_DESC';

const STATUS_TABS: TabItem[] = [
  { id: 'ALL', label: '全部档案' },
  { id: 'DECIDED', label: '已分胜负' },
  { id: 'DRAW', label: '平局' },
  { id: 'ONGOING', label: '进行中' },
];

function getDurationSeconds(start: string, end?: string | null): number {
  if (!end) return 0;
  const s = new Date(start).getTime();
  const e = new Date(end).getTime();
  return Number.isFinite(s) && Number.isFinite(e) ? Math.max(0, Math.floor((e - s) / 1000)) : 0;
}

function formatDuration(start: string, end?: string | null): string {
  if (!end) return '进行中';
  const sec = getDurationSeconds(start, end);
  const m = Math.floor(sec / 60);
  const remainSec = sec % 60;
  return `${m}分 ${remainSec}秒`;
}

export default function HistoryPage() {
  const [historyList, setHistoryList] = useState<GameHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('NEWEST');

  const fetchHistory = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(apiUrl('/api/history?limit=50'));
      if (!res.ok) {
        setFetchError(`获取战局归档失败 (HTTP ${res.status})`);
        setHistoryList([]);
        return;
      }
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setHistoryList(json.data);
      } else {
        setFetchError(json.error || '返回的对局历史格式无效');
        setHistoryList([]);
      }
    } catch {
      setFetchError('无法连接到服务端战局档案库，请检查网络后重试。');
      setHistoryList([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  const kpi = useMemo(() => {
    const total = historyList.length;
    const decided = historyList.filter((g) => !g.isDraw && Boolean(g.winnerUserId)).length;
    const draws = historyList.filter((g) => g.isDraw).length;
    const finishedItems = historyList.filter((g) => Boolean(g.finishedAt));
    const avgSec =
      finishedItems.length > 0
        ? Math.round(
            finishedItems.reduce(
              (sum, g) => sum + getDurationSeconds(g.startedAt, g.finishedAt),
              0
            ) / finishedItems.length
          )
        : 0;
    const avgMinutes = `${Math.floor(avgSec / 60)}分${avgSec % 60}秒`;
    return { total, decided, draws, avgMinutes };
  }, [historyList]);

  const filteredList = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const list = historyList.filter((g) => {
      if (statusFilter === 'DECIDED' && (g.isDraw || !g.winnerUserId)) return false;
      if (statusFilter === 'DRAW' && !g.isDraw) return false;
      if (statusFilter === 'ONGOING' && (g.isDraw || Boolean(g.winnerUserId))) return false;
      if (!q) return true;
      return (
        g.id.toLowerCase().includes(q) ||
        g.roomId.toLowerCase().includes(q) ||
        (g.winnerUserId && g.winnerUserId.toLowerCase().includes(q)) ||
        (g.finishReason && g.finishReason.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'OLDEST') {
        return new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime();
      }
      if (sortMode === 'DURATION_DESC') {
        return (
          getDurationSeconds(b.startedAt, b.finishedAt) -
          getDurationSeconds(a.startedAt, a.finishedAt)
        );
      }
      return new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime();
    });
  }, [historyList, searchQuery, statusFilter, sortMode]);

  return (
    <AppShell className="space-y-6">
      <SectionHeader
        code="SECTOR 04"
        pageLabel={`${String(historyList.length).padStart(2, '0')} LOGS`}
        title="对局历史与回放归档"
        subtitle="BATTLE ARCHIVE & REPLAYS"
        action={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={fetchHistory}
              disabled={loading}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新记录</span>
            </Button>
            <Link href="/rooms">
              <Button variant="cobalt" size="md">
                <Swords className="w-4 h-4" />
                <span>进入对战大厅</span>
              </Button>
            </Link>
          </>
        }
      />

      {/* 战局档案一体式瓷白 KPI 摘要条 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-panel border border-hairline-primary bg-surface shadow-ceramic divide-y lg:divide-y-0 lg:divide-x divide-hairline-subtle overflow-hidden pgr-enter">
        <div className="px-5 py-4 flex flex-col">
          <span className="text-micro font-display uppercase tracking-widest text-fg-muted">TOTAL MATCHES</span>
          <span className="text-stat font-num font-bold text-fg tabular-nums mt-1">
            {kpi.total}
          </span>
          <span className="text-caption text-fg-muted mt-0.5">总归档战局</span>
        </div>
        <div className="px-5 py-4 flex flex-col">
          <span className="text-micro font-display uppercase tracking-widest text-amber-ink">DECIDED</span>
          <span className="text-stat font-num font-bold text-amber-ink tabular-nums mt-1">
            {kpi.decided}
          </span>
          <span className="text-caption text-fg-muted mt-0.5">已分胜负</span>
        </div>
        <div className="px-5 py-4 flex flex-col">
          <span className="text-micro font-display uppercase tracking-widest text-cobalt-ink">AVG DURATION</span>
          <span className="text-title font-num font-bold text-cobalt-ink tabular-nums mt-1">
            {kpi.avgMinutes}
          </span>
          <span className="text-caption text-fg-muted mt-0.5">平均对局时长</span>
        </div>
        <div className="px-5 py-4 flex flex-col">
          <span className="text-micro font-display uppercase tracking-widest text-vermilion-ink">DRAWS</span>
          <span className="text-stat font-num font-bold text-fg-secondary tabular-nums mt-1">
            {kpi.draws}
          </span>
          <span className="text-caption text-fg-muted mt-0.5">平局归档</span>
        </div>
      </div>

      {/* 筛选、搜索与排序 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pgr-enter">
        <Tabs
          variant="segmented"
          items={STATUS_TABS}
          value={statusFilter}
          onChange={(id) => setStatusFilter(id as StatusFilter)}
        />

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:justify-end">
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索对局 ID、房间编号、胜者或结语..."
            aria-label="搜索战局记录"
            leftSlot={<Search className="w-4 h-4" />}
            containerClassName="sm:max-w-xs"
          />

          <Select
            aria-label="战局排序方式"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
          >
            <option value="NEWEST">最新优先</option>
            <option value="OLDEST">最早优先</option>
            <option value="DURATION_DESC">时长最长</option>
          </Select>

          <div className="flex items-center text-caption text-fg-muted shrink-0 px-1">
            <span>
              显示{' '}
              <strong className="font-num tabular-nums text-fg">
                {filteredList.length}
              </strong>{' '}
              / <span className="font-num tabular-nums">{historyList.length}</span>
            </span>
          </div>
        </div>
      </div>

      <HudRule code="ARCHIVED BATTLE LOGS" />

      {fetchError ? (
        <div className="rounded-panel border border-vermilion-border bg-vermilion-soft py-12 px-6 flex flex-col items-center text-center shadow-ceramic">
          <AlertTriangle className="w-8 h-8 text-vermilion-ink mb-3" />
          <h2 className="text-title-sm font-semibold text-fg mb-1">读取战局记录失败</h2>
          <p className="text-body-sm text-fg-secondary max-w-md mb-5">{fetchError}</p>
          <Button variant="secondary" size="md" onClick={fetchHistory}>
            <RefreshCw className="w-4 h-4" />
            <span>重试加载</span>
          </Button>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="rounded-panel border border-dashed border-hairline-strong bg-surface/80 py-16 px-6 flex flex-col items-center text-center shadow-ceramic">
          <div className="h-12 w-12 rounded-panel border border-hairline-primary bg-surface-2 flex items-center justify-center text-fg-muted mb-4">
            <Swords className="w-6 h-6" />
          </div>
          <h2 className="text-title-sm font-semibold text-fg mb-1.5">
            暂无符合条件的战局归档记录
          </h2>
          <p className="text-body-sm text-fg-secondary max-w-md mb-6">
            尚未检索到已结算或进行中的对战数据。前往大厅开启一场实战对决即可自动归档。
          </p>
          <Link href="/rooms">
            <Button variant="cobalt" size="md">
              前往大厅作战
            </Button>
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3 pgr-enter pgr-delay-1">
          {filteredList.map((game) => (
            <div
              key={game.id}
              className="group relative rounded-panel border border-hairline-primary bg-surface hover:bg-surface-2 hover:border-cobalt-border shadow-ceramic px-5 py-4 pl-6 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all duration-fast overflow-hidden"
            >
              {/* 左侧 4px 语义状态条 */}
              <span
                aria-hidden="true"
                className={`absolute left-0 top-0 bottom-0 w-1 ${
                  game.isDraw
                    ? 'bg-hairline-strong'
                    : game.winnerUserId
                      ? 'bg-amber'
                      : 'bg-cobalt'
                }`}
              />

              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-caption">
                  <span className="font-num tabular-nums px-2 py-0.5 rounded-xs border border-hairline-primary bg-sunken text-fg font-semibold">
                    {game.id}
                  </span>
                  <span className="text-fg-muted">
                    房间 <strong className="font-num text-fg-secondary">{game.roomId}</strong>
                  </span>
                  <span className="text-fg-disabled">·</span>
                  <span className="text-fg-muted">
                    SEED <span className="font-num text-fg-secondary">{game.rngSeed}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {game.isDraw ? (
                    <Badge variant="neutral">平局 DRAW</Badge>
                  ) : game.winnerUserId ? (
                    <Badge variant="amber">
                      <Trophy className="w-3 h-3" />
                      <span>胜者：{game.winnerUserId}</span>
                    </Badge>
                  ) : (
                    <Badge variant="cobalt">推演进行中</Badge>
                  )}

                  {game.finishReason && (
                    <span className="text-body-sm text-fg-secondary truncate">
                      {game.finishReason}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-caption text-fg-muted font-num tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {new Date(game.startedAt).toLocaleString()}
                  </span>
                  <span>时长 {formatDuration(game.startedAt, game.finishedAt)}</span>
                </div>
              </div>

              <div className="shrink-0 self-end md:self-center">
                <Link href={`/replay/${encodeURIComponent(game.id)}`}>
                  <Button variant="cobalt" size="md">
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>进入复盘工作室</span>
                  </Button>
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
