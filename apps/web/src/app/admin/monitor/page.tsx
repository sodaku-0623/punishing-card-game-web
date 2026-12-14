'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { Button } from '@/components/ui';
import { AdminShell, edgeDeployment, formatUptime } from '../AdminShell';

export interface SystemMetrics {
  timestamp: number;
  uptimeSeconds: number;
  activeRooms: number;
  activeGames: number;
  connectedPlayers: number;
  messagesPerSec: number;
  reconnectRate: number;
  errorRate: number;
  avgActionLatencyMs: number;
  p95ActionLatencyMs: number;
  p99ActionLatencyMs: number;
  avgEngineResolutionMs: number;
  p95EngineResolutionMs: number;
  p99EngineResolutionMs: number;
  cpuPercent: number;
  memoryRssMb: number;
  memoryHeapUsedMb: number;
  memoryHeapTotalMb: number;
  eventLoopLagMs: number;
  avgWebSocketMessageSizeBytes: number;
  totalMessagesSent: number;
  recentErrors: { timestamp: number; code: string; message: string; context?: string }[];
}

const intervalMs = edgeDeployment ? 15000 : 1500;

function ProcessMetrics({ data }: { data: SystemMetrics }) {
  const rows = [
    { title: '行动总耗时', values: [data.avgActionLatencyMs, data.p95ActionLatencyMs, data.p99ActionLatencyMs] },
    { title: '规则计算', values: [data.avgEngineResolutionMs, data.p95EngineResolutionMs, data.p99EngineResolutionMs] },
  ];
  const heap = data.memoryHeapTotalMb ? data.memoryHeapUsedMb / data.memoryHeapTotalMb * 100 : 0;
  return (
    <>
      <section className="grid gap-5 lg:grid-cols-5">
        <div className="min-w-0 rounded-panel border border-hairline-primary bg-surface p-4 sm:p-5 lg:col-span-3">
          <h2 className="mb-4 text-title-sm font-semibold text-fg">响应时间 <span className="text-caption text-fg-muted">毫秒</span></h2>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-body-sm">
              <thead className="bg-surface-2 text-fg-secondary">
                <tr><th className="p-2 text-left">指标</th><th className="p-2">平均</th><th className="p-2">P95</th><th className="p-2">P99</th></tr>
              </thead>
              <tbody className="divide-y divide-hairline-subtle">
                {rows.map(({ title, values }) => (
                  <tr key={title}>
                    <th scope="row" className="whitespace-nowrap px-2 py-4 text-left font-medium text-fg">{title}</th>
                    {values.map((value, column) => (
                      <td key={column} className="p-2 font-num text-cobalt-ink">{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-caption text-fg-muted">P95 表示 95% 的记录在该时间内完成，P99 对应 99%。</p>
        </div>
        <div className="space-y-4 rounded-panel border border-hairline-primary bg-surface p-5 lg:col-span-2">
          <h2 className="text-title-sm font-semibold text-fg">进程与内存</h2>
          {[
            { title: 'CPU', value: data.cpuPercent, detail: `${data.cpuPercent}%` },
            { title: '堆内存', value: heap, detail: `${data.memoryHeapUsedMb} / ${data.memoryHeapTotalMb} MB` },
          ].map(({ title, value, detail }) => (
            <div key={title}>
              <div className="mb-2 flex justify-between gap-2 text-body-sm text-fg-secondary">
                <span>{title}</span><span className="font-num">{detail}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                <div className="h-full rounded-full bg-emerald transition-all" style={{ width: `${Math.min(100, value)}%` }} />
              </div>
            </div>
          ))}
          <dl className="space-y-2 text-body-sm text-fg-secondary">
            <div className="flex justify-between"><dt>常驻内存</dt><dd className="font-num">{data.memoryRssMb} MB</dd></div>
            <div className="flex justify-between"><dt>事件循环延迟</dt><dd className="font-num">{data.eventLoopLagMs} ms</dd></div>
            <div className="flex justify-between"><dt>运行时间</dt><dd>{formatUptime(data.uptimeSeconds)}</dd></div>
          </dl>
        </div>
      </section>
      <section className="rounded-panel border border-hairline-primary bg-surface p-5">
        <h2 className="mb-3 text-title-sm font-semibold text-fg">最近异常</h2>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-body-sm text-fg-secondary">
          <span>累计消息 {data.totalMessagesSent} 条</span>
          <span>平均大小 {data.avgWebSocketMessageSizeBytes} B</span>
          <span>重连 {data.reconnectRate} 次</span>
          <span>异常 {data.errorRate} 次</span>
        </div>
        {data.recentErrors.length ? (
          <ul className="mt-4 max-h-64 divide-y divide-hairline-subtle overflow-y-auto rounded-md bg-sunken px-3 text-body-sm">
            {data.recentErrors.map((entry, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 gap-y-1 py-3">
                <time className="font-num text-fg-muted">{new Date(entry.timestamp).toLocaleTimeString()}</time>
                <strong className="break-all text-vermilion-ink">{entry.code}</strong>
                <span className="select-text break-all text-fg-secondary">{entry.message}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-body-sm text-fg-muted">暂无异常记录。</p>}
      </section>
    </>
  );
}

export default function AdminMonitorPage() {
  const { isAdmin, isLoading: authLoading, authFetch } = useAuth();
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (authLoading || !isAdmin || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const response = await authFetch('/api/admin/monitor');
      if (response.status === 401 || response.status === 403) {
        setAutoRefresh(false);
        setMetrics(null);
        setError('管理权限已过期，请重新登录。');
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success || !result.data) throw new Error();
      setMetrics(result.data);
      setError('');
    } catch {
      setError('无法获取最新数据，请稍后刷新。');
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [authLoading, authFetch, isAdmin]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!autoRefresh || authLoading || !isAdmin) return;
    const tick = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [authLoading, autoRefresh, isAdmin, refresh]);

  return (
    <AdminShell path="/admin/monitor" action={<>
      <Button variant={autoRefresh ? 'teal' : 'secondary'} aria-pressed={autoRefresh} onClick={() => setAutoRefresh((value) => !value)}>
        <Activity className="h-4 w-4" /> {autoRefresh ? `自动刷新 · ${intervalMs / 1000} 秒` : '自动刷新已关'}
      </Button>
      <Button variant="secondary" onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4" /> 刷新</Button>
    </>}>
      {error && <p role="alert" className="text-body-sm text-vermilion-ink">{error}</p>}
      {metrics ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-title-sm font-semibold text-fg">对局活动</h2>
            <time className="text-caption text-fg-muted">更新于 {new Date(metrics.timestamp).toLocaleTimeString()}</time>
          </div>
          <dl className={`grid grid-cols-2 gap-3 ${edgeDeployment ? '' : 'md:grid-cols-4'}`}>
            {[
              ['活跃房间', metrics.activeRooms],
              ['进行中对局', metrics.activeGames],
              ...(edgeDeployment ? [] : [['在线连接', metrics.connectedPlayers], ['每秒消息', metrics.messagesPerSec]]),
            ].map(([label, value]) => (
              <div key={label} className="rounded-panel border border-hairline-primary bg-surface p-5">
                <dt className="text-body-sm text-fg-secondary">{label}</dt>
                <dd className="mt-2 font-num text-display-lg text-cobalt-ink">{value}</dd>
              </div>
            ))}
          </dl>
          {edgeDeployment
            ? <p className="text-body-sm text-fg-secondary">Cloudflare 仅汇总活跃房间和进行中对局。进程、延迟与错误记录请在 Cloudflare 控制台查看。</p>
            : <ProcessMetrics data={metrics} />}
        </>
      ) : loading && <p role="status" className="py-12 text-center text-fg-muted">正在获取服务数据…</p>}
    </AdminShell>
  );
}
