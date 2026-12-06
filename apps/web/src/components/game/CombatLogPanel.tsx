'use client';

import React, { useMemo, useState } from 'react';
import { Tabs, type TabItem } from '@/components/ui';
import {
  type CombatLogCategory,
  parseCombatLogLine,
} from '@/lib/combat-log';

interface CombatLogPanelProps {
  combatLogs: string[];
  className?: string;
}

const LOG_FILTER_TABS: TabItem[] = [
  { id: 'ALL', label: '全部' },
  { id: 'COMBAT', label: '战斗' },
  { id: 'PLAY', label: '出牌' },
  { id: 'EFFECT', label: '效果' },
  { id: 'ORB', label: '信号球' },
];

const CATEGORY_BORDER_CLASSES: Record<Exclude<CombatLogCategory, 'ALL'>, string> = {
  COMBAT: 'border-l-vermilion text-fg',
  PLAY: 'border-l-cobalt text-fg',
  EFFECT: 'border-l-amber text-fg-secondary',
  ORB: 'border-l-orb-blue text-fg-secondary',
  SYSTEM: 'border-l-hairline-ink text-fg-muted',
};

const CATEGORY_TAG_CLASSES: Record<Exclude<CombatLogCategory, 'ALL'>, string> = {
  COMBAT: 'bg-vermilion-soft text-vermilion-ink border-vermilion-border',
  PLAY: 'bg-cobalt-soft text-cobalt-ink border-cobalt-border',
  EFFECT: 'bg-amber-soft text-amber-ink border-amber-border',
  ORB: 'bg-orbTint-blue-soft text-orbTint-blue-ink border-orbTint-blue-border',
  SYSTEM: 'bg-surface-2 text-fg-muted border-hairline-primary',
};

/**
 * 可按类别过滤、带阵营与事件语义着色条的实时对局日志面板。
 */
export const CombatLogPanel: React.FC<CombatLogPanelProps> = React.memo(
  ({ combatLogs, className = '' }) => {
    const [activeCategory, setActiveCategory] = useState<CombatLogCategory>('ALL');

    const parsedEntries = useMemo(
      () => combatLogs.map((line, index) => ({ ...parseCombatLogLine(line), index })),
      [combatLogs]
    );

    const filteredEntries = useMemo(() => {
      if (activeCategory === 'ALL') return parsedEntries;
      return parsedEntries.filter((entry) => entry.category === activeCategory);
    }, [parsedEntries, activeCategory]);

    return (
      <div className={`flex flex-col gap-2 min-h-0 flex-1 select-none ${className}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-micro font-display uppercase tracking-widest text-fg-muted">
            COMBAT LOG · 战局事件流
          </span>
          <span className="text-hud font-num text-fg-muted tabular-nums">
            {filteredEntries.length} / {combatLogs.length}
          </span>
        </div>

        <Tabs
          variant="pill"
          items={LOG_FILTER_TABS}
          value={activeCategory}
          onChange={(v) => setActiveCategory(v as CombatLogCategory)}
        />

        <div className="flex-1 min-h-40 overflow-y-auto rounded-panel bg-sunken p-2 border border-hairline-primary flex flex-col gap-1.5">
          {filteredEntries.length === 0 ? (
            <div className="py-8 text-center text-hud text-fg-disabled">
              {combatLogs.length === 0 ? '等待战术行动记录...' : '当前筛选分类暂无记录'}
            </div>
          ) : (
            filteredEntries.map((entry) => (
              <div
                key={entry.index}
                className={`px-2.5 py-1.5 rounded-sm bg-surface border border-hairline-subtle border-l-2 text-hud leading-relaxed flex flex-col gap-1 shadow-xs ${
                  CATEGORY_BORDER_CLASSES[entry.category]
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-1.5 py-px rounded-xs border font-sans font-semibold text-hud ${
                      CATEGORY_TAG_CLASSES[entry.category]
                    }`}
                  >
                    {entry.tag}
                  </span>
                  <span className="font-num text-fg-disabled tabular-nums">
                    No.{entry.index + 1}
                  </span>
                </div>
                <p className="font-sans break-words text-fg-secondary">{entry.body}</p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }
);

CombatLogPanel.displayName = 'CombatLogPanel';
