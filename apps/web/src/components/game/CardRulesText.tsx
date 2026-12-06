'use client';

import React from 'react';

interface CardRulesTextProps {
  text?: string | null;
  emptyText?: string;
  className?: string;
}

const TOKEN_PATTERN =
  /(【(?:充能自|协战条件|协战代价|协战搭档|协战费用|瞬时|升变|协战|充能|速攻|突进|嘲讽|出|起|自|永|[^】]{1,12})】|<[^<>\n]{1,16}>)/g;

function getTimingTagClass(tag: string): string {
  if (tag === '【出】' || tag === '【升变】' || tag === '【协战】') {
    return 'bg-teal-400/15 text-teal-400 border-teal-400/45';
  }
  if (tag === '【起】' || tag === '【瞬时】' || tag === '【协战代价】' || tag === '【协战费用】') {
    return 'bg-gold-300/15 text-gold-300 border-gold-300/45';
  }
  if (tag === '【自】' || tag === '【充能自】') {
    return 'bg-crimson-500/15 text-crimson-400 border-crimson-500/45';
  }
  if (tag === '【永】') {
    return 'bg-success/15 text-success border-success/45';
  }
  return 'bg-ink-850 text-teal-400 border-line-strong';
}

/**
 * 统一规范化卡牌规则文本排版组件：
 * 高亮【出】【起】【自】【永】【瞬时】等时点词条与 <特征> 引用，保持换行语义一致。
 */
export const CardRulesText: React.FC<CardRulesTextProps> = React.memo(
  ({ text, emptyText = '此卡牌无特殊规则文本。', className = '' }) => {
    const normalized = text?.replace(/\\n/g, '\n').trim();
    if (!normalized) {
      return <span className={`text-fg-muted ${className}`}>{emptyText}</span>;
    }

    const lines = normalized.split('\n');

    return (
      <div className={`space-y-1.5 leading-relaxed text-fg-secondary ${className}`}>
        {lines.map((line, lineIdx) => {
          const segments = line.split(TOKEN_PATTERN).filter((s) => s.length > 0);
          return (
            <p key={lineIdx} className="break-words">
              {segments.map((seg, segIdx) => {
                if (seg.startsWith('【') && seg.endsWith('】')) {
                  return (
                    <span
                      key={segIdx}
                      className={`inline-flex items-center px-1 py-px mr-1 text-hud font-sans font-semibold border align-baseline ${getTimingTagClass(
                        seg
                      )}`}
                    >
                      {seg}
                    </span>
                  );
                }
                if (seg.startsWith('<') && seg.endsWith('>')) {
                  return (
                    <span
                      key={segIdx}
                      className="inline-flex items-center px-1 py-px mx-0.5 text-hud font-sans bg-ink-850 text-steel-300 border border-line align-baseline"
                    >
                      {seg}
                    </span>
                  );
                }
                return <React.Fragment key={segIdx}>{seg}</React.Fragment>;
              })}
            </p>
          );
        })}
      </div>
    );
  }
);

CardRulesText.displayName = 'CardRulesText';
