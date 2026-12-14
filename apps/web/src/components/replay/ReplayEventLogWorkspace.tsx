'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input } from '@/components/ui';
import { formatCombatLogEvent } from '@/lib/combat-log';
import { formatReplayActionHeadline } from '@/lib/replay-analysis';
import type { ReplayEventRecord, ReplayStepEntry } from '@/lib/replay-engine';

interface ReplayEventLogWorkspaceProps {
  isSimulated: boolean;
  steps: ReplayStepEntry[];
  events: ReplayEventRecord[];
  currentStep: number;
  playerNamesMap: Record<string, string>;
  cardNameLookup: (idOrNum: string) => string | undefined;
  onSelectStep: (idx: number) => void;
}

export function ReplayEventLogWorkspace({
  isSimulated, steps, events, currentStep, playerNamesMap, cardNameLookup, onSelectStep,
}: ReplayEventLogWorkspaceProps) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLButtonElement>(null);

  // 只在切换视角或数据变化时重建索引，播放时不重新格式化整局记录。
  const rows = useMemo(() => {
    const ctx = { playerNames: playerNamesMap, cardNameLookup };
    if (!isSimulated) {
      return events.map(({ payload, eventType }, idx) => ({
        idx, heading: formatCombatLogEvent(payload, ctx), action: eventType, turn: '', lines: [] as string[],
      }));
    }
    return steps.map((entry, idx) => ({
      idx, heading: formatReplayActionHeadline(entry, playerNamesMap),
      action: entry.action?.actionType || 'INIT',
      turn: `第 ${entry.rawState.turnNumber} 回合`,
      lines: entry.events.map((event) => formatCombatLogEvent(event, ctx)),
    }));
  }, [isSimulated, steps, events, playerNamesMap, cardNameLookup]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.heading, r.action, r.turn, ...r.lines, String(r.idx + 1)]
      .some((field) => field.toLowerCase().includes(q)));
  }, [rows, query]);

  useEffect(() => {
    const area = list.current;
    const item = focused.current;
    if (!area || !item) return;
    const top = item.offsetTop;
    // 避免 scrollIntoView 一并改变窄屏下整页的滚动位置。
    if (top < area.scrollTop || top + item.offsetHeight > area.scrollTop + area.clientHeight) {
      area.scrollTop = Math.max(0, top - 12);
    }
  }, [currentStep, filtered]);

  return (
    <section className="replay-list" aria-label={isSimulated ? '操作记录 REPLAY TIMELINE' : '事件记录'}>
      <div className="px-3 pt-3 pb-1">
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索步骤、卡牌或动作" aria-label="过滤回放步骤流" leftSlot={<Search size={15} />} />
        {query && <p className="text-caption text-fg-muted mt-2">找到 {filtered.length} 步</p>}
      </div>
      <div ref={list} className="replay-scroll relative">
        {filtered.length === 0 && (
          <p className="py-10 text-center text-body-sm text-fg-muted">{rows.length ? '没有匹配的记录' : '暂无事件记录'}</p>
        )}
        {filtered.map(({ idx, heading, turn, lines }) => {
          const isCurrent = currentStep === idx;
          return (
            <button key={idx} type="button" ref={isCurrent ? focused : undefined}
              aria-current={isCurrent ? 'step' : undefined} onClick={() => onSelectStep(idx)}
              className="replay-entry">
              <span className="replay-num font-num text-caption">{String(idx + 1).padStart(2, '0')}</span>
              <span className="min-w-0">
                {turn && <span className="block text-caption text-fg-muted">{turn}</span>}
                <strong className="block text-body-sm font-semibold">{heading}</strong>
                {isCurrent && lines.map((line, i) => (
                  <span key={i} className="mt-1 block text-caption text-fg-secondary">{line}</span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
