'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { Users, CheckCircle2, Zap } from 'lucide-react';
import { Button, Dialog } from '@/components/ui';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  AssistPartnerOption,
  doesAssistSupportOrbCost,
} from '@/lib/battle-actions';
import { resolveOrbDisplayInfo } from '@/lib/signal-orbs';

interface AssistModalProps {
  isOpen: boolean;
  hostRole: CardInstance | null;
  candidates: AssistPartnerOption[];
  myOrbs: CardInstance[];
  onConfirm: (hostRoleCardId: string, partnerCardId: string, orbCardInstanceIds?: string[]) => void;
  onClose: () => void;
}

export const AssistModal: React.FC<AssistModalProps> = ({
  isOpen,
  hostRole,
  candidates,
  myOrbs,
  onConfirm,
  onClose,
}) => {
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [selectedOrbIds, setSelectedOrbIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedPartnerId(null);
    setSelectedOrbIds([]);
  }, [hostRole?.instanceId, isOpen]);

  const hostDef = hostRole ? findCardByNumberOrId(hostRole.cardNumber || hostRole.cardId) : null;
  const showOrbSelector = useMemo(
    () => (hostRole ? doesAssistSupportOrbCost(hostRole) : false),
    [hostRole]
  );

  const orbInfos = useMemo(
    () => myOrbs.map((orb, idx) => resolveOrbDisplayInfo(orb, idx)),
    [myOrbs]
  );

  const toggleOrb = (id: string) => {
    setSelectedOrbIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  if (!hostRole) return null;

  const costLine =
    hostDef?.rulesText?.match(/【(?:协战代价|协战费用)】[：:\s]*([^\n]+)/)?.[1] || '详见卡牌文本';
  const partnerLine =
    hostDef?.rulesText?.match(/【协战搭档】[：:\s]*([^\n]+)/)?.[1] || '指定角色';

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title={`发动【协战】· ${hostDef?.name || hostRole.cardNumber}`}
      subtitle="协战 · 选择搭档与支付方式"
      size="lg"
      blurBackdrop
      allowPeekBoard
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <span className="text-hud text-fg-muted truncate">
            搭档：{partnerLine}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="secondary" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="cobalt"
              size="sm"
              disabled={!selectedPartnerId}
              onClick={() => {
                if (!selectedPartnerId) return;
                onConfirm(
                  hostRole.instanceId,
                  selectedPartnerId,
                  selectedOrbIds.length > 0 ? selectedOrbIds : undefined
                );
                onClose();
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>确认协战</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3 select-none">
        <div className="p-3 rounded-panel bg-cobalt-soft text-caption text-fg-secondary flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-cobalt-ink font-semibold">
            <Users className="w-3.5 h-3.5" />
            <span>协战搭档要求：{partnerLine}</span>
          </div>
          <div className="text-hud text-fg-muted">协战代价：{costLine}</div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {candidates.length === 0 ? (
            <div className="sm:col-span-2 py-8 rounded-panel text-center text-caption text-fg-muted border border-hairline-subtle bg-sunken">
              当前手牌/战场/墓地暂无可作为协战搭档的角色卡
            </div>
          ) : (
            candidates.map((opt) => {
              const isSelected = selectedPartnerId === opt.card.instanceId;
              return (
                <button
                  key={opt.card.instanceId}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPartnerId(opt.card.instanceId)}
                  onDoubleClick={() => {
                    onConfirm(
                      hostRole.instanceId,
                      opt.card.instanceId,
                      selectedOrbIds.length > 0 ? selectedOrbIds : undefined
                    );
                    onClose();
                  }}
                  className={`w-full px-3 py-2 rounded-panel border text-left flex items-center justify-between gap-2 text-caption transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-cobalt bg-cobalt-soft text-fg shadow-ceramic'
                      : opt.matchesFilter
                      ? 'border-hairline-primary bg-surface-2 text-fg-secondary hover:border-cobalt-border hover:bg-surface'
                      : 'border-hairline-subtle bg-sunken text-fg-muted opacity-65 hover:opacity-90'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-1.5 py-px rounded-xs bg-surface border border-hairline-primary text-hud font-num text-cobalt-ink shrink-0">
                      {opt.zoneLabel}
                    </span>
                    <span className="font-semibold break-words">{opt.name}</span>
                    <span className="text-hud font-num text-fg-muted shrink-0">
                      {opt.cardNumber}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.matchesFilter ? (
                      <span className="text-hud text-emerald-ink bg-emerald-soft rounded-full px-2 py-1 font-medium">
                        {isSelected ? '已选搭档' : '符合条件'}
                      </span>
                    ) : (
                      <span className="text-hud text-fg-muted border border-hairline-primary rounded-full px-2 py-px">
                        待校验
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {showOrbSelector && orbInfos.length > 0 && (
          <div className="px-3 py-2 rounded-panel border border-hairline-subtle bg-sunken flex flex-col gap-2">
            <div className="flex items-center justify-between text-hud text-fg-secondary">
              <span className="flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-ink" />
                <span>可选：指定用于支付协战代价的相邻信号球（不选则自动支付费用/默认球）</span>
              </span>
              {selectedOrbIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedOrbIds([])}
                  className="text-cobalt-ink hover:underline cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {orbInfos.map((orb) => {
                const picked = selectedOrbIds.includes(orb.instanceId);
                return (
                  <button
                    key={orb.instanceId}
                    type="button"
                    aria-pressed={picked}
                    disabled={!orb.isEliminatable}
                    onClick={() => toggleOrb(orb.instanceId)}
                    className={`px-3 py-2 rounded-full text-caption font-sans font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      picked
                        ? 'border-amber-border bg-amber text-fg-on-amber shadow-ceramic'
                        : 'border-hairline-primary bg-surface text-fg-secondary hover:border-cobalt-border'
                    }`}
                  >
                    #{orb.index + 1} {orb.label}
                    {orb.orbValue > 1 ? `×${orb.orbValue}` : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
