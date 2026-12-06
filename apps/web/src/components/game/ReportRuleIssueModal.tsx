'use client';

import React, { useMemo, useState } from 'react';
import { CardInstance, PublicGameState } from '@zhanshuang/shared';
import { Bug, Check, Copy } from 'lucide-react';
import { Button, Dialog } from '@/components/ui';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { copyText } from '@/lib/clipboard';

export const RULE_ISSUE_CATEGORIES = [
  '效果结算偏差',
  '时机/优先权异常',
  '持续效果/数值计算',
  '弹窗/界面交互阻塞',
  '其他规则问题',
] as const;

export type RuleIssueCategory = (typeof RULE_ISSUE_CATEGORIES)[number];

export interface RuleIssueDiagnosticParams {
  gameState: PublicGameState;
  category: string;
  userNotes: string;
  inspectedCard?: CardInstance | null;
  combatLogs?: string[];
}

function isHiddenOpponentRedactedCard(card: CardInstance): boolean {
  return (
    card.cardNumber === 'HIDDEN_COST' ||
    card.cardNumber === 'HIDDEN_ORB' ||
    card.cardNumber === 'HIDDEN_CARD' ||
    card.instanceId.startsWith('hidden-cost:') ||
    card.instanceId.startsWith('hidden-orb:')
  );
}

/**
 * 基于已脱敏的公开对局状态生成可复制的简体中文规则问题诊断摘要。
 * 严格排除对手隐藏区内容及本地路径，仅输出公开字段。
 */
export function buildRuleIssueSummary({
  gameState,
  category,
  userNotes,
  inspectedCard,
  combatLogs = [],
}: RuleIssueDiagnosticParams): string {
  const lines: string[] = [
    '=== 《战双帕弥什 卡牌对战》规则问题报告 ===',
    `问题分类：${category}`,
    `对局 ID：${gameState.gameId}`,
    `当前回合：第 ${gameState.turnNumber} 回合`,
    `当前阶段：${gameState.phase}`,
    `当前行动玩家：${gameState.activePlayerId}`,
  ];

  if (gameState.timingWindow) {
    lines.push(
      `瞬时窗口：${gameState.timingWindow.kind} · 优先权=${gameState.timingWindow.priorityPlayerId} · 连续放弃=${gameState.timingWindow.consecutivePasses}`
    );
  }

  if (gameState.currentPendingChoice) {
    const ch = gameState.currentPendingChoice;
    lines.push(
      `当前待决策：${ch.effectType} (${ch.choiceType}) · 玩家=${ch.playerId} · 提示="${ch.prompt}"`
    );
  } else if (gameState.opponentPendingChoice) {
    const och = gameState.opponentPendingChoice;
    lines.push(`对手待决策：${och.effectType} · 玩家=${och.playerId}`);
  }

  if (inspectedCard && !isHiddenOpponentRedactedCard(inspectedCard)) {
    const def = findCardByNumberOrId(inspectedCard.cardNumber || inspectedCard.cardId);
    lines.push(
      `当前检视卡牌：${inspectedCard.cardNumber}《${def?.name || inspectedCard.cardNumber}》（区域：${inspectedCard.zone}）`
    );
  }

  const trimmedNotes = userNotes.trim();
  lines.push(`问题描述：${trimmedNotes || '（未填写补充说明）'}`);

  const recentLogs = combatLogs.slice(-20);
  lines.push(`最近战局事件（共 ${recentLogs.length} 条）：`);
  if (recentLogs.length === 0) {
    lines.push('  （暂无日志记录）');
  } else {
    recentLogs.forEach((log, idx) => {
      lines.push(`  ${idx + 1}. ${log}`);
    });
  }

  return lines.join('\n');
}

interface ReportRuleIssueModalProps {
  isOpen: boolean;
  onClose: () => void;
  gameState: PublicGameState;
  inspectedCard?: CardInstance | null;
  combatLogs: string[];
}

export const ReportRuleIssueModal: React.FC<ReportRuleIssueModalProps> = ({
  isOpen,
  onClose,
  gameState,
  inspectedCard,
  combatLogs,
}) => {
  const [category, setCategory] = useState<RuleIssueCategory>('效果结算偏差');
  const [notes, setNotes] = useState('');
  const [copied, setCopied] = useState(false);

  const summary = useMemo(
    () =>
      buildRuleIssueSummary({
        gameState,
        category,
        userNotes: notes,
        inspectedCard,
        combatLogs,
      }),
    [gameState, category, notes, inspectedCard, combatLogs]
  );

  const handleCopy = async () => {
    const ok = await copyText(summary);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="报告规则问题"
      subtitle="RULE DIAGNOSTIC EXPORT"
      size="lg"
      blurBackdrop
      footer={
        <div className="w-full flex items-center justify-between gap-3 flex-wrap">
          <span className="text-hud text-fg-muted">
            仅导出已脱敏公开战局信息，绝不包含对手手牌与暗区数据
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="secondary" size="sm" onClick={onClose}>
              关闭
            </Button>
            <Button variant="cobalt" size="sm" onClick={handleCopy}>
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '已复制到剪贴板' : '复制诊断信息'}</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="space-y-1.5">
          <div className="text-caption text-fg-secondary font-semibold flex items-center gap-1.5">
            <Bug className="w-3.5 h-3.5 text-amber-ink" />
            <span>问题类型</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {RULE_ISSUE_CATEGORIES.map((item) => {
              const active = category === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(item)}
                  className={`px-2.5 py-1 rounded-sm border text-caption transition-colors cursor-pointer ${
                    active
                      ? 'border-vermilion bg-vermilion-soft text-vermilion-ink font-semibold'
                      : 'border-hairline-primary bg-surface-2 text-fg-secondary hover:border-hairline-strong hover:text-fg'
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-caption text-fg-secondary font-semibold">
            情况说明（可选：请简述触发步骤与预期规则结算）
          </span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="例如：发动某卡牌【起】动能力后，预期应能选择墓地角色但列表未显示…"
            className="w-full px-3 py-2 rounded-sm bg-surface border border-hairline-primary text-body-sm text-fg placeholder:text-fg-disabled focus:border-cobalt focus:outline-none"
          />
        </label>

        <div className="space-y-1.5">
          <div className="text-caption text-fg-secondary font-semibold">
            自动生成的诊断报告预览
          </div>
          <pre className="max-h-56 overflow-y-auto p-3 rounded-panel bg-sunken border border-hairline-subtle text-caption font-num text-fg-secondary whitespace-pre-wrap break-all select-text">
            {summary}
          </pre>
        </div>
      </div>
    </Dialog>
  );
};
