'use client';

import React from 'react';
import { GamePhase, PublicPendingTrigger } from '@zhanshuang/shared';
import { Clock, Swords, ChevronRight, RefreshCw, Zap } from 'lucide-react';
import { Button, Badge } from '@/components/ui';

interface TurnFlowViewProps {
  currentPhase: GamePhase;
  isMyTurn: boolean;
  orientation?: 'vertical' | 'horizontal';
  onPassTiming?: () => void;
  canPassTiming?: boolean;
  passLabel?: string;
  waitingHint?: string;
  pendingTriggers?: PublicPendingTrigger[];
}

export const TurnFlowView: React.FC<TurnFlowViewProps> = React.memo(({
  currentPhase,
  isMyTurn,
  orientation = 'vertical',
  onPassTiming,
  canPassTiming,
  passLabel,
  waitingHint,
  pendingTriggers,
}) => {
  const PHASES = [
    { id: 'STAND_PHASE', title: '竖直阶段', short: '竖直', subtitle: '竖直战场与费用区卡牌', code: '6.2' },
    { id: 'DRAW_CHARGE_PHASE', title: '抽牌填充', short: '抽充', subtitle: '抽牌并填充 1 张明费', code: '6.3' },
    { id: 'MAIN_PHASE', title: '主要阶段', short: '主要', subtitle: '出场、起动、战术、攻击', code: '6.4' },
    { id: 'END_PHASE', title: '结束阶段', short: '结束', subtitle: '手牌上限与暗费结算', code: '6.5' },
  ];

  const COMBAT_STEPS = [
    { id: 'COMBAT_ATTACK_DECLARATION', label: '攻击宣言 7.2' },
    { id: 'COMBAT_FREE_TIMING', label: '自由时点 7.3' },
    { id: 'COMBAT_CHARGE', label: '充能步骤 7.4' },
    { id: 'COMBAT_DAMAGE', label: '伤害步骤 7.5' },
    { id: 'COMBAT_BATTLE', label: '战斗步骤 7.6' },
  ];

  const isCombat = currentPhase.startsWith('COMBAT_');

  if (orientation === 'horizontal') {
    const activeCombat = COMBAT_STEPS.find((s) => s.id === currentPhase);
    return (
      <div className="flex items-center gap-1 select-none shrink-0">
        {currentPhase === 'MULLIGAN_PHASE' ? (
          <span className="px-2.5 py-0.5 rounded-full border border-cobalt-border bg-cobalt-soft text-cobalt-ink text-hud font-semibold whitespace-nowrap shrink-0">
            开局调度 5.2
          </span>
        ) : (
          <div className="hidden xl:flex items-center gap-1 p-0.5 rounded-full bg-sunken/80 border border-hairline-subtle shrink-0">
            {PHASES.map((p) => {
              const isActive = currentPhase === p.id || (p.id === 'MAIN_PHASE' && isCombat);
              return (
                <span
                  key={p.id}
                  title={`${p.title} (${p.code})`}
                  className={`px-2 py-0.5 rounded-full border text-hud font-sans whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? isCombat
                        ? 'border-vermilion-border bg-vermilion-soft text-vermilion-ink font-semibold'
                        : isMyTurn
                          ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-semibold'
                          : 'border-hairline-strong bg-surface text-fg font-semibold shadow-ceramic'
                      : 'border-transparent bg-transparent text-fg-muted'
                  }`}
                >
                  {p.short}
                </span>
              );
            })}
            {activeCombat && (
              <span className="px-2 py-0.5 rounded-full border border-vermilion-border bg-vermilion-soft text-vermilion-ink text-hud font-semibold flex items-center gap-1 whitespace-nowrap shrink-0">
                <Swords className="w-3 h-3" />
                <span>{activeCombat.label}</span>
              </span>
            )}
          </div>
        )}
        {pendingTriggers && pendingTriggers.length > 0 && (
          <span
            className="px-2 py-0.5 rounded-full border border-amber-border bg-amber-soft text-amber-ink text-hud font-num font-bold flex items-center gap-0.5 whitespace-nowrap shrink-0"
            title={`待机自动能力：${pendingTriggers.length} 项`}
          >
            <Zap className="w-2.5 h-2.5 fill-current" />
            <span>{pendingTriggers.length}</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col p-3 rounded-panel border border-hairline-primary bg-surface shadow-ceramic select-none w-full">
      <div className="flex items-center justify-between pb-2 border-b border-hairline-primary mb-2.5">
        <div className="flex items-center gap-1.5 text-caption font-semibold text-fg">
          <Clock className="w-3.5 h-3.5 text-fg-muted" />
          <span>回合流程</span>
        </div>
        <Badge variant={isMyTurn ? 'cobalt' : 'neutral'}>
          {isMyTurn ? '我方行动' : '对手行动'}
        </Badge>
      </div>

      {currentPhase === 'MULLIGAN_PHASE' && (
        <div className="mb-2.5 px-2.5 py-2 rounded-sm border border-cobalt-border bg-cobalt-soft text-cobalt-ink text-caption flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            开局手牌调度
          </span>
          <span className="font-num text-hud">5.2.1.e</span>
        </div>
      )}

      <div className="flex flex-col gap-1">
        {PHASES.map((p) => {
          const isActive = currentPhase === p.id || (p.id === 'MAIN_PHASE' && isCombat);
          return (
            <div
              key={p.id}
              className={`px-2.5 py-1.5 rounded-sm border border-l-2 transition-colors duration-fast ${
                isActive
                  ? isMyTurn
                    ? 'border-cobalt-border border-l-cobalt bg-cobalt-soft text-fg'
                    : 'border-vermilion-border border-l-vermilion bg-vermilion-soft text-fg'
                  : 'border-hairline-subtle border-l-transparent bg-surface-2/60 text-fg-muted'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`text-caption font-semibold ${isActive ? 'text-fg' : 'text-fg-secondary'}`}>
                  {p.title}
                </span>
                <span className="font-num text-hud text-fg-disabled">{p.code}</span>
              </div>
              <p className="text-hud text-fg-muted mt-0.5 leading-tight">{p.subtitle}</p>
            </div>
          );
        })}
      </div>

      {isCombat && (
        <div className="mt-2.5 pt-2 border-t border-hairline-primary">
          <div className="text-hud font-display uppercase text-vermilion-ink font-semibold mb-1.5 flex items-center gap-1">
            <Swords className="w-3 h-3" />
            <span>COMBAT STEPS</span>
          </div>
          <div className="grid grid-cols-2 gap-1 text-hud font-num">
            {COMBAT_STEPS.map((s) => {
              const isStepActive = currentPhase === s.id;
              return (
                <div
                  key={s.id}
                  className={`py-1 px-1.5 rounded-xs border text-center transition-colors ${
                    isStepActive
                      ? 'border-vermilion bg-vermilion-soft text-vermilion-ink font-semibold'
                      : 'border-hairline-subtle bg-surface-2 text-fg-disabled'
                  }`}
                >
                  {s.label}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {pendingTriggers && pendingTriggers.length > 0 && (
        <div className="mt-2.5 pt-2 border-t border-hairline-primary">
          <div className="text-hud font-display uppercase text-cobalt-ink font-semibold mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Zap className="w-3 h-3 fill-current" />
              <span>待机自动能力</span>
            </span>
            <span className="font-num">{pendingTriggers.length}</span>
          </div>
          <div className="flex flex-col gap-1">
            {pendingTriggers.slice(0, 4).map((t) => (
              <div
                key={t.id}
                className="px-2 py-1 rounded-xs border border-cobalt-border bg-cobalt-soft text-hud text-fg-secondary truncate"
                title={t.label}
              >
                {t.label}
              </div>
            ))}
          </div>
        </div>
      )}

      {waitingHint && (
        <div className="mt-2.5 py-2 px-2.5 rounded-sm border border-amber-border bg-amber-soft text-amber-ink text-caption flex items-center justify-center gap-2">
          <Clock className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span className="truncate">{waitingHint}</span>
        </div>
      )}

      {canPassTiming && (
        <Button
          variant="cobalt"
          size="md"
          onClick={onPassTiming}
          className="mt-3 w-full"
          title="按下空格键 (Space) 或回车键 (Enter) 亦可快速触发"
        >
          <span className="truncate">{passLabel ?? '时点让渡 / 推进阶段'} [Space]</span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        </Button>
      )}
    </div>
  );
});

TurnFlowView.displayName = 'TurnFlowView';
