'use client';

import React, { useState } from 'react';
import { CardInstance, GamePhase, PublicPendingTrigger } from '@zhanshuang/shared';
import {
  Bug,
  Coins,
  PanelRightClose,
  ZoomIn,
} from 'lucide-react';
import { Tabs, type TabItem } from '@/components/ui';
import { TurnFlowView } from './TurnFlowView';
import { CardDetailPanel } from './CardDetailPanel';
import { CombatLogPanel } from './CombatLogPanel';
import type { TimingStatus } from '@/lib/timing';

interface TacticalHudSidebarProps {
  isOpen: boolean;
  turnNumber: number;
  phase: GamePhase;
  isMyTurn: boolean;
  timing: TimingStatus | null;
  pendingTriggers?: PublicPendingTrigger[];
  inspectedCard: CardInstance | null;
  publicCards?: Record<string, CardInstance>;
  inspectedEffectiveCost?: number;
  inspectedCustomAction?: React.ReactNode;
  combatLogs: string[];
  manualCostSelection: boolean;
  onClose: () => void;
  onOpenDetailModal: () => void;
  onPassTiming: () => void;
  onToggleManualCostSelection: () => void;
  onOpenReportIssueModal: () => void;
}

const HUD_TABS: TabItem[] = [
  { id: 'detail', label: '卡牌详情' },
  { id: 'log', label: '战斗日志' },
];

/**
 * 右侧可折叠战术终端侧边栏：整合阶段推进、实时卡牌战术详情与可过滤战斗日志。
 */
export const TacticalHudSidebar: React.FC<TacticalHudSidebarProps> = React.memo(
  ({
    isOpen,
    turnNumber,
    phase,
    isMyTurn,
    timing,
    pendingTriggers,
    inspectedCard,
    publicCards,
    inspectedEffectiveCost,
    inspectedCustomAction,
    combatLogs,
    manualCostSelection,
    onClose,
    onOpenDetailModal,
    onPassTiming,
    onToggleManualCostSelection,
    onOpenReportIssueModal,
  }) => {
    const [activeTab, setActiveTab] = useState<'detail' | 'log'>('detail');

    if (!isOpen) return null;

    return (
      <div className="fixed inset-0 z-50 xl:static xl:z-30 flex justify-end">
        <div
          className="fixed inset-0 bg-scrim/40 dark:bg-scrim/70 backdrop-blur-sm xl:hidden"
          onClick={onClose}
        />
        <aside className="relative z-10 w-80 max-w-full h-full border-l border-hairline-primary bg-glass/95 shadow-float flex flex-col justify-between p-3 backdrop-blur-md overflow-hidden flex-shrink-0 animate-in slide-in-from-right duration-fast">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-cobalt" />

          {/* 顶部标题 */}
          <div className="flex justify-between items-center border-b border-hairline-primary pb-2 shrink-0">
            <div>
              <div className="text-micro font-display text-fg-muted uppercase tracking-widest">
                COMMAND HUD
              </div>
              <div className="text-body-sm font-bold text-fg flex items-center gap-2 font-num tabular-nums mt-0.5">
                <span>回合 {turnNumber}</span>
                <span
                  className={`text-hud px-2 py-px rounded-full font-sans font-semibold border ${
                    isMyTurn
                      ? 'bg-cobalt-soft text-cobalt-ink border-cobalt-border'
                      : 'bg-surface-2 text-fg-muted border-hairline-primary'
                  }`}
                >
                  {isMyTurn ? '我方行动' : '对手行动'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="收起终端"
              className="p-1.5 rounded-sm border border-hairline-primary bg-surface text-fg-muted hover:text-cobalt-ink hover:border-cobalt-border transition-colors cursor-pointer"
              title="收起终端 (Tab)"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          </div>

          {/* 阶段追踪器与待机自动能力 */}
          <div className="py-2 shrink-0">
            <TurnFlowView
              currentPhase={phase}
              isMyTurn={isMyTurn}
              canPassTiming={!!timing?.canPass}
              passLabel={timing?.passLabel}
              waitingHint={timing?.waitingHint}
              pendingTriggers={pendingTriggers}
              onPassTiming={onPassTiming}
            />
          </div>

          {/* 分页内容区：卡牌详情 / 战斗日志 */}
          <div className="flex flex-col gap-2 flex-1 min-h-0">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <Tabs
                variant="pill"
                items={HUD_TABS}
                value={activeTab}
                onChange={(id) => setActiveTab(id as 'detail' | 'log')}
              />
              {activeTab === 'detail' && inspectedCard && (
                <button
                  type="button"
                  onClick={onOpenDetailModal}
                  className="text-hud text-cobalt-ink hover:underline font-medium flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ZoomIn className="w-3 h-3" />
                  <span>大图 [F]</span>
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 flex flex-col">
              {activeTab === 'detail' ? (
                <CardDetailPanel
                  card={inspectedCard}
                  publicCards={publicCards}
                  effectiveCost={inspectedEffectiveCost}
                  onOpenModal={onOpenDetailModal}
                  customAction={inspectedCustomAction}
                />
              ) : (
                <CombatLogPanel combatLogs={combatLogs} />
              )}
            </div>
          </div>

          {/* 底部快捷控制栏 */}
          <div className="grid grid-cols-2 gap-2 pt-2.5 mt-2 border-t border-hairline-primary shrink-0">
            <button
              type="button"
              onClick={onToggleManualCostSelection}
              aria-pressed={manualCostSelection}
              className={`py-1.5 px-2 rounded-sm border text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                manualCostSelection
                  ? 'border-amber-border bg-amber-soft text-amber-ink font-semibold'
                  : 'border-hairline-primary bg-surface text-fg-secondary hover:border-amber-border hover:text-fg'
              }`}
            >
              <Coins className="w-3.5 h-3.5" />
              <span>{manualCostSelection ? '手选费用：开' : '手选费用：关'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenReportIssueModal}
              aria-label="在终端中打开报告规则问题"
              className="py-1.5 px-2 rounded-sm border border-hairline-primary bg-surface text-fg-secondary hover:border-vermilion-border hover:text-vermilion-ink text-hud flex items-center justify-center gap-1 cursor-pointer transition-colors"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>报告规则问题</span>
            </button>
          </div>
        </aside>
      </div>
    );
  }
);

TacticalHudSidebar.displayName = 'TacticalHudSidebar';
