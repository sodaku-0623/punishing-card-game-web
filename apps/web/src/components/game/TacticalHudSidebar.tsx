'use client';

import React, { useState } from 'react';
import { CardInstance, GamePhase, PublicPendingTrigger } from '@zhanshuang/shared';
import {
  Bug,
  Coins,
  PanelLeftClose,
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
  { id: 'turn', label: '流程' },
];

/** 桌面左侧检视器，窄屏下以临时抽屉显示。 */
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
    const [activeTab, setActiveTab] = useState<'detail' | 'log' | 'turn'>('detail');

    if (!isOpen) return null;

    return (
      <div className="orbit-inspector fixed inset-0 z-40 xl:static xl:z-30 flex shrink-0">
        <button type="button" aria-label="收起战场面板" onClick={onClose}
          className="absolute inset-0 bg-scrim/50 backdrop-blur-sm xl:hidden" />
        <aside aria-label="战场检视器"
          className="relative flex flex-col min-w-0 h-full w-full gap-3 p-3 rounded-panel border border-hairline-primary bg-surface shadow-ceramic animate-in slide-in-from-left duration-fast">
          <header className="flex items-center justify-between shrink-0">
            <div>
              <p className="font-bold text-body-sm text-fg">战场检视器</p>
              <div className="text-micro font-display text-fg-muted tracking-widest">COMMAND HUD</div>
            </div>
            <div className="flex items-center gap-1">
              {activeTab === 'detail' && inspectedCard && (
                <button type="button" onClick={onOpenDetailModal}
                  aria-label="放大卡牌" title="放大卡牌 (F)" className="orbit-tool">
                  <ZoomIn />
                </button>
              )}
              <button type="button" onClick={onClose} aria-label="收起终端"
                title="收起终端 (Tab)" className="orbit-tool"><PanelLeftClose /></button>
            </div>
          </header>
          <Tabs variant="pill" className="orbit-hud-tabs shrink-0" items={HUD_TABS} value={activeTab}
            onChange={(id) => setActiveTab(id as typeof activeTab)} />
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto" key={activeTab}>
            {activeTab === 'detail' ? (
              <>
                {!inspectedCard && (
                  <div className="orbit-instructions text-caption text-fg-secondary">
                    <p className="font-semibold text-body-sm text-fg">第 {turnNumber} 回合 · {isMyTurn ? '我方回合' : '对手回合'}</p>
                    <p>{timing?.hasInstantPriority
                        ? '可选择高亮的瞬时牌响应，也可放弃本次优先权。'
                        : timing?.canDeclareBlock
                          ? '可点击场上能阻挡的角色进行阻挡。'
                          : timing?.waitingHint || '悬停预览卡牌，点击选中，右键可查看可用操作。'}</p>
                  </div>
                )}
                <CardDetailPanel
                  card={inspectedCard}
                  publicCards={publicCards}
                  effectiveCost={inspectedEffectiveCost}
                  onOpenModal={onOpenDetailModal}
                  customAction={inspectedCustomAction}
                />
              </>
            ) : activeTab === 'log' ? (
              <CombatLogPanel combatLogs={combatLogs} />
            ) : (
              <TurnFlowView currentPhase={phase} isMyTurn={isMyTurn} canPassTiming={!!timing?.canPass}
                passLabel={timing?.passLabel} waitingHint={timing?.waitingHint} pendingTriggers={pendingTriggers}
                onPassTiming={onPassTiming} />
            )}
          </div>
          <footer className="flex justify-between items-center gap-1 border-t border-hairline-primary pt-2 shrink-0 text-hud">
            <button type="button" onClick={onToggleManualCostSelection} aria-pressed={manualCostSelection}
              className="orbit-tool"><Coins />{manualCostSelection ? '手选费用已开启' : '自动支付'}</button>
            <button type="button" onClick={onOpenReportIssueModal} className="orbit-tool">
              <Bug />报告问题
            </button>
          </footer>
        </aside>
      </div>
    );
  }
);

TacticalHudSidebar.displayName = 'TacticalHudSidebar';
