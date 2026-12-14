'use client';

import React, { useMemo } from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { Layers, Zap, Lock } from 'lucide-react';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  OrbColorType,
  OrbDisplayInfo,
  resolveOrbDisplayInfo,
  validateOrbElimination,
  findAvailableOrbTriple,
} from '@/lib/signal-orbs';
import type { ActivatedAbilityOption } from '@/lib/battle-actions';

export type { OrbColorType, OrbDisplayInfo };

interface SignalOrbQueueViewProps {
  orbs: CardInstance[];
  selectedOrbIds: string[];
  onToggleSelectOrb?: (orbId: string) => void;
  onEliminate?: (orbIds: string[]) => void;
  isOpponent?: boolean;
  compact?: boolean;
  abilityOptionsByCardId?: Record<string, ActivatedAbilityOption[]>;
  onActivateAbility?: (card: CardInstance, abilityIndex: number) => void;
  onInspectCard?: (card: CardInstance) => void;
  onContextMenu?: (card: CardInstance, e: React.MouseEvent) => void;
}

const ORB_HOTKEYS = ['Q', 'W', 'E', 'R', 'T', 'Y'] as const;

export type OrbClickDecision =
  | { kind: 'TOGGLE_SELECT'; orbId: string }
  | { kind: 'INSPECT'; card: CardInstance }
  | { kind: 'NONE' };

/**
 * 决定信号球点击行为：
 * 对战己方且提供 `onToggleSelectOrb` 且可消除时切换选球；其余只读/不可消除场景若正面且存在实卡则回退检视详情。
 */
export function resolveOrbClickDecision(
  orb: Pick<OrbDisplayInfo, 'instanceId' | 'isEliminatable' | 'isFaceUp'>,
  rawOrb: CardInstance | undefined,
  options: { isOpponent: boolean; canToggleSelect: boolean }
): OrbClickDecision {
  if (!options.isOpponent && orb.isEliminatable && options.canToggleSelect) {
    return { kind: 'TOGGLE_SELECT', orbId: orb.instanceId };
  }
  if (orb.isFaceUp && rawOrb) {
    return { kind: 'INSPECT', card: rawOrb };
  }
  return { kind: 'NONE' };
}

export const SignalOrbQueueView: React.FC<SignalOrbQueueViewProps> = React.memo(({
  orbs,
  selectedOrbIds,
  onToggleSelectOrb,
  onEliminate,
  isOpponent = false,
  compact = false,
  abilityOptionsByCardId,
  onActivateAbility,
  onInspectCard,
  onContextMenu,
}) => {
  // 解析信号球颜色、等效球数、禁止状态与正背面信息
  const orbList: OrbDisplayInfo[] = useMemo(() => {
    return orbs.map((orb, index) => resolveOrbDisplayInfo(orb, index));
  }, [orbs]);

  // 各颜色有效正面信号球统计（按等效球数累加，支持多色「视为」与单卡 3 球）
  const counts = useMemo(() => {
    let red = 0;
    let blue = 0;
    let yellow = 0;
    for (const item of orbList) {
      if (!item.isFaceUp || item.orbValue <= 0) continue;
      if (item.colors.includes('RED')) red += item.orbValue;
      if (item.colors.includes('BLUE')) blue += item.orbValue;
      if (item.colors.includes('YELLOW')) yellow += item.orbValue;
    }
    return { red, blue, yellow };
  }, [orbList]);

  // 检测物理相邻且可消除的一键三消组合 (4.16.2 + Q&A·1)
  const availableTriple = useMemo(() => findAvailableOrbTriple(orbs), [orbs]);

  // 严格校验当前已选信号球是否满足 4.16.2 物理相邻 + 等效 3 球 + 可消除
  const selectionCheck = useMemo(
    () => validateOrbElimination(orbs, selectedOrbIds),
    [orbs, selectedOrbIds]
  );

  // 己方正面信号球卡的【起】动能力列表（如 BP04-061）
  const orbAbilityEntries = useMemo(() => {
    if (isOpponent || !abilityOptionsByCardId) return [];
    const list: Array<{ card: CardInstance; option: ActivatedAbilityOption; name: string }> = [];
    for (const orb of orbs) {
      if (!orb.isFaceUp) continue;
      const opts = abilityOptionsByCardId[orb.instanceId];
      if (!opts?.length) continue;
      const def = findCardByNumberOrId(orb.cardNumber || orb.cardId);
      const name = def?.name || orb.cardNumber;
      for (const option of opts) {
        list.push({ card: orb, option, name });
      }
    }
    return list;
  }, [isOpponent, abilityOptionsByCardId, orbs]);

  const canEliminateSelected = Boolean(onEliminate && selectionCheck.valid);
  const sortedSelectedIds = selectionCheck.valid ? selectionCheck.sortedIds : null;

  function getOrbStyle(orb: OrbDisplayInfo) {
    if (!orb.isFaceUp) {
      return 'bg-surface-2 border-hairline-strong text-fg-secondary border-dashed';
    }
    if (orb.cannotEliminate) {
      return 'bg-sunken border-hairline-strong text-fg-muted opacity-65';
    }
    switch (orb.color) {
      case 'RED':
        return 'bg-orb-red border-vermilion-border text-fg-on-accent shadow-ceramic';
      case 'BLUE':
        return 'bg-orb-blue border-cobalt-border text-fg-on-accent shadow-ceramic';
      case 'YELLOW':
        return 'bg-orb-yellow border-amber-border text-fg-on-amber shadow-ceramic';
      default:
        return 'bg-surface-2 border-hairline-strong text-fg shadow-ceramic';
    }
  }

  function buildOrbTitle(orb: OrbDisplayInfo): string {
    if (!orb.isFaceUp) {
      return `第 ${orb.index + 1} 位: 背面信号球（不可消除）`;
    }
    const parts = [`第 ${orb.index + 1} 球: ${orb.name}`];
    if (orb.orbValue > 1) parts.push(`视为 ${orb.orbValue} 球`);
    if (orb.cannotEliminate) parts.push('当前不能被消除');
    else if (!orb.isEliminatable) parts.push('无信号球标记，不可消除');
    if (!isOpponent && orb.isEliminatable && orb.index < ORB_HOTKEYS.length) {
      parts.push(`快捷键: ${ORB_HOTKEYS[orb.index]}`);
    }
    return parts.join(' · ');
  }

  function handleOrbClick(orb: OrbDisplayInfo) {
    const decision = resolveOrbClickDecision(orb, orbs[orb.index], {
      isOpponent,
      canToggleSelect: Boolean(onToggleSelectOrb),
    });
    if (decision.kind === 'TOGGLE_SELECT') {
      onToggleSelectOrb?.(decision.orbId);
    } else if (decision.kind === 'INSPECT') {
      onInspectCard?.(decision.card);
    }
  }

  if (compact) {
    return (
      <div className="orbit-orbs flex items-center justify-between px-3 py-1 rounded-panel border border-hairline-primary bg-surface/95 select-none w-full gap-2 text-caption h-11">
        {/* 左侧：标签与三色计数 */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-fg-secondary font-semibold flex items-center gap-1 text-hud">
            <Zap className="w-3.5 h-3.5 text-cobalt-ink" />
            <span>{isOpponent ? '对手信号球' : '我方信号球'}</span>
          </span>
          <div className="orbit-orb-totals flex items-center gap-1.5 text-hud font-num tabular-nums">
            <span
              aria-label={`红球 ${counts.red} 个`}
              title={`红球 (R)：${counts.red}`}
              className={`px-1.5 py-px rounded-full flex items-center gap-1 border ${
                counts.red >= 3
                  ? 'border-orbTint-red-border bg-orbTint-red-soft text-orbTint-red-ink font-bold'
                  : 'border-hairline-subtle bg-surface-2 text-fg-muted'
              }`}
            >
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-orb-red shrink-0" />
              <span aria-hidden="true" className="font-display font-bold text-orbTint-red-ink">R</span>
              <span>{counts.red}</span>
            </span>
            <span
              aria-label={`蓝球 ${counts.blue} 个`}
              title={`蓝球 (B)：${counts.blue}`}
              className={`px-1.5 py-px rounded-full flex items-center gap-1 border ${
                counts.blue >= 3
                  ? 'border-orbTint-blue-border bg-orbTint-blue-soft text-orbTint-blue-ink font-bold'
                  : 'border-hairline-subtle bg-surface-2 text-fg-muted'
              }`}
            >
              <span aria-hidden="true" className="w-1.5 h-1.5 bg-orb-blue shrink-0" />
              <span aria-hidden="true" className="font-display font-bold text-orbTint-blue-ink">B</span>
              <span>{counts.blue}</span>
            </span>
            <span
              aria-label={`黄球 ${counts.yellow} 个`}
              title={`黄球 (Y)：${counts.yellow}`}
              className={`px-1.5 py-px rounded-full flex items-center gap-1 border ${
                counts.yellow >= 3
                  ? 'border-orbTint-yellow-border bg-orbTint-yellow-soft text-orbTint-yellow-ink font-bold'
                  : 'border-hairline-subtle bg-surface-2 text-fg-muted'
              }`}
            >
              <span aria-hidden="true" className="w-1.5 h-1.5 rotate-45 bg-orb-yellow shrink-0" />
              <span aria-hidden="true" className="font-display font-bold text-orbTint-yellow-ink">Y</span>
              <span>{counts.yellow}</span>
            </span>
          </div>
        </div>

        {/* 中间：横向球槽队列 */}
        <div className="orbit-orb-track flex items-center gap-2 overflow-x-auto py-1 px-1 flex-1 min-w-0">
          {orbList.length === 0 ? (
            <span className="text-hud text-fg-muted whitespace-nowrap truncate">暂无信号球</span>
          ) : (
            orbList.map((orb) => {
              const rawOrb = orbs[orb.index];
              const isSelected = selectedOrbIds.includes(orb.instanceId);
              const isPartOfAvailableTriple =
                availableTriple?.orbIds.includes(orb.instanceId);
              const buttonDisabled =
                (!onInspectCard || !orb.isFaceUp) &&
                (isOpponent || !orb.isEliminatable || !onToggleSelectOrb);

              return (
                <div
                  key={orb.instanceId}
                  onContextMenu={(e) => {
                    if (orb.isFaceUp && rawOrb && onContextMenu) {
                      e.preventDefault();
                      onContextMenu(rawOrb, e);
                    }
                  }}
                  className="inline-flex shrink-0"
                >
                  <button
                    type="button"
                    disabled={buttonDisabled}
                    onClick={() => handleOrbClick(orb)}
                    aria-pressed={!isOpponent && !!onToggleSelectOrb && orb.isEliminatable ? isSelected : undefined}
                    className={`relative w-7 h-7 rounded-full border transition-all duration-fast flex items-center justify-center font-bold text-hud font-sans select-none shrink-0 cursor-pointer disabled:cursor-not-allowed ${getOrbStyle(
                      orb
                    )} ${
                      isSelected
                        ? 'ring-2 ring-cobalt scale-110 z-10 shadow-float'
                        : isPartOfAvailableTriple
                        ? 'ring-2 ring-amber scale-105'
                        : orb.isEliminatable
                        ? 'opacity-95 hover:opacity-100 hover:scale-105'
                        : ''
                    }`}
                    title={buildOrbTitle(orb)}
                  >
                    <span className="leading-none">{orb.label}</span>
                    {!isOpponent && orb.isEliminatable && orb.index < ORB_HOTKEYS.length && (
                      <span className="absolute -bottom-1 -left-1 px-0.5 rounded-xs bg-elevated border border-cobalt-border text-hud text-cobalt-ink font-num font-bold leading-none pointer-events-none scale-75 origin-bottom-left shadow-ceramic">
                        {ORB_HOTKEYS[orb.index]}
                      </span>
                    )}
                    {orb.orbValue > 1 && orb.isFaceUp && (
                      <span className="absolute -top-1 -right-1 px-1 rounded-xs bg-elevated border border-amber-border text-amber-ink font-num text-hud font-bold leading-none pointer-events-none scale-75 origin-top-right shadow-ceramic">
                        x{orb.orbValue}
                      </span>
                    )}
                    {orb.isFaceUp && orb.cannotEliminate && (
                      <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-elevated border border-vermilion-border flex items-center justify-center pointer-events-none shadow-ceramic">
                        <Lock className="w-2 h-2 text-vermilion-ink" />
                      </span>
                    )}
                    {isPartOfAvailableTriple && !isSelected && orb.orbValue <= 1 && (
                      <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-bright border border-elevated" />
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* 右侧：紧凑三消按钮 & 信号球【起】触发按钮 */}
        {!isOpponent && (onEliminate || (onActivateAbility && orbAbilityEntries.length > 0)) && (
          <div className="orbit-orb-actions flex items-center gap-1.5 shrink-0">
            {onActivateAbility &&
              orbAbilityEntries.map(({ card, option, name }) => (
                <button
                  key={`orb-act-compact-${card.instanceId}-${option.abilityIndex}`}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => onActivateAbility(card, option.abilityIndex)}
                  title={option.disabled ? option.reason : `${name}：${option.label}`}
                  className="px-2.5 py-1 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud font-sans flex items-center gap-1 active:scale-95 transition-all duration-fast cursor-pointer shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Zap className="w-3 h-3 fill-current" />
                  <span>信号球【起】</span>
                </button>
              ))}
            {onEliminate && canEliminateSelected && sortedSelectedIds && (
              <button
                type="button"
                onClick={() => onEliminate(sortedSelectedIds)}
                className="px-2.5 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud font-sans flex items-center gap-1 active:scale-95 transition-all duration-fast cursor-pointer shadow-ceramic"
                title="消除所选的相邻信号球 (等效3球) 并抽 1 张牌 (快捷键: X)"
              >
                <Layers className="w-3 h-3" />
                <span>三消抽牌 [X]</span>
              </button>
            )}
            {onEliminate && !canEliminateSelected && availableTriple && (
              <button
                type="button"
                onClick={() => onEliminate(availableTriple.orbIds)}
                className="px-2.5 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud font-sans flex items-center gap-1 active:scale-95 transition-all duration-fast cursor-pointer shadow-ceramic"
                title={`一键发动【${availableTriple.label}】并抽 1 张牌`}
              >
                <Zap className="w-3 h-3 fill-current" />
                <span>{availableTriple.orbIds.length === 1 ? '单卡三消' : '一键三消'}</span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3 rounded-panel border border-hairline-primary bg-surface/95 shadow-ceramic select-none w-full">
      {/* 标题 + 球色数量统计 */}
      <div className="flex justify-between items-center text-caption">
        <span className="flex items-center gap-1.5 text-fg font-semibold tracking-wider">
          <span className="text-cobalt-ink font-num">[</span>
          <span>{isOpponent ? '对方信号球区' : '信号球区'}</span>
          <span className="text-cobalt-ink font-num">]</span>
          <span className="text-micro text-fg-muted font-display uppercase tracking-widest">
            SIGNAL ORB
          </span>
        </span>

        <div className="flex items-center gap-2 text-hud font-num tabular-nums">
          <span
            className={`px-2 py-0.5 rounded-full flex items-center gap-1 border ${
              counts.red >= 3
                ? 'bg-orbTint-red-soft border-orbTint-red-border text-orbTint-red-ink font-bold'
                : 'bg-surface-2 border-hairline-subtle text-fg-muted'
            }`}
            title="正面红球等效数量"
          >
            <span className="w-2 h-2 rounded-full bg-orb-red" />
            <span>红 {counts.red}</span>
          </span>

          <span
            className={`px-2 py-0.5 rounded-full flex items-center gap-1 border ${
              counts.blue >= 3
                ? 'bg-orbTint-blue-soft border-orbTint-blue-border text-orbTint-blue-ink font-bold'
                : 'bg-surface-2 border-hairline-subtle text-fg-muted'
            }`}
            title="正面蓝球等效数量"
          >
            <span className="w-2 h-2 rounded-full bg-orb-blue" />
            <span>蓝 {counts.blue}</span>
          </span>

          <span
            className={`px-2 py-0.5 rounded-full flex items-center gap-1 border ${
              counts.yellow >= 3
                ? 'bg-orbTint-yellow-soft border-orbTint-yellow-border text-orbTint-yellow-ink font-bold'
                : 'bg-surface-2 border-hairline-subtle text-fg-muted'
            }`}
            title="正面黄球等效数量"
          >
            <span className="w-2 h-2 rounded-full bg-orb-yellow" />
            <span>黄 {counts.yellow}</span>
          </span>

          <span className="text-fg-muted">
            共 {orbs.length} 张
          </span>
        </div>
      </div>

      {/* 信号球物理队列与操作条 */}
      <div className="flex items-center gap-2 overflow-x-auto py-1 min-h-12 px-1">
        {orbList.length === 0 ? (
          <span className="text-caption text-fg-muted">
            暂无信号球（通过战斗充能或战术卡牌获得）
          </span>
        ) : (
          orbList.map((orb) => {
            const rawOrb = orbs[orb.index];
            const isSelected = selectedOrbIds.includes(orb.instanceId);
            const isPartOfAvailableTriple =
              availableTriple?.orbIds.includes(orb.instanceId);
            const buttonDisabled =
              (!onInspectCard || !orb.isFaceUp) &&
              (isOpponent || !orb.isEliminatable || !onToggleSelectOrb);

            return (
              <div
                key={orb.instanceId}
                onContextMenu={(e) => {
                  if (orb.isFaceUp && rawOrb && onContextMenu) {
                    e.preventDefault();
                    onContextMenu(rawOrb, e);
                  }
                }}
                className="inline-flex shrink-0"
              >
                <button
                  type="button"
                  disabled={buttonDisabled}
                  onClick={() => handleOrbClick(orb)}
                  className={`relative w-9 h-9 rounded-full border-2 transition-all duration-fast flex flex-col items-center justify-center font-bold text-caption font-sans select-none shrink-0 cursor-pointer disabled:cursor-not-allowed ${getOrbStyle(
                    orb
                  )} ${
                    isSelected
                      ? 'ring-2 ring-cobalt scale-110 -translate-y-1 z-10 shadow-float'
                      : isPartOfAvailableTriple
                      ? 'hover:scale-105 ring-2 ring-amber'
                      : orb.isEliminatable
                      ? 'hover:scale-105 opacity-95 hover:opacity-100'
                      : ''
                  }`}
                  title={buildOrbTitle(orb)}
                >
                  <span className="text-hud font-bold leading-none">
                    {orb.label}
                  </span>
                  <span className="text-hud font-num opacity-85 leading-none scale-75">
                    {orb.orbValue > 1 && orb.isFaceUp ? `x${orb.orbValue}` : orb.index + 1}
                  </span>

                  {!isOpponent && orb.isEliminatable && orb.index < ORB_HOTKEYS.length && (
                    <span className="absolute -bottom-1 -left-1 px-1 rounded-xs bg-elevated border border-cobalt-border text-hud text-cobalt-ink font-num font-bold leading-none pointer-events-none scale-75 origin-bottom-left shadow-ceramic">
                      {ORB_HOTKEYS[orb.index]}
                    </span>
                  )}

                  {orb.isFaceUp && orb.cannotEliminate && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-elevated border border-vermilion-border flex items-center justify-center pointer-events-none shadow-ceramic">
                      <Lock className="w-2.5 h-2.5 text-vermilion-ink" />
                    </span>
                  )}

                  {isPartOfAvailableTriple && !isSelected && !orb.cannotEliminate && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-bright border border-elevated" />
                  )}
                </button>
              </div>
            );
          })
        )}

        {/* 操作按钮区 */}
        {!isOpponent && (onEliminate || (onActivateAbility && orbAbilityEntries.length > 0)) && (
          <div className="ml-auto flex items-center gap-2 shrink-0">
            {onActivateAbility &&
              orbAbilityEntries.map(({ card, option, name }) => (
                <button
                  key={`orb-act-${card.instanceId}-${option.abilityIndex}`}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => onActivateAbility(card, option.abilityIndex)}
                  title={option.disabled ? option.reason : `${name}：${option.label}`}
                  className="px-3 py-1.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-caption font-sans flex items-center gap-1.5 transition-all duration-fast active:scale-95 cursor-pointer shadow-ceramic disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>信号球【起】· {name}</span>
                </button>
              ))}

            {onEliminate && canEliminateSelected && sortedSelectedIds && (
              <button
                type="button"
                onClick={() => onEliminate(sortedSelectedIds)}
                className="px-3.5 py-1.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-caption font-sans flex items-center gap-1.5 transition-all duration-fast active:scale-95 cursor-pointer shadow-ceramic"
                title="消除所选相邻信号球 (等效3球) 并抽 1 张牌 (快捷键: X)"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>三消抽牌 [X]</span>
              </button>
            )}

            {onEliminate && !canEliminateSelected && availableTriple && (
              <button
                type="button"
                onClick={() => onEliminate(availableTriple.orbIds)}
                className={`px-3 py-1.5 rounded-sm font-semibold text-caption font-sans flex items-center gap-1.5 transition-all duration-fast active:scale-95 cursor-pointer border shadow-ceramic ${
                  availableTriple.type === 'RED'
                    ? 'bg-vermilion hover:bg-vermilion/90 text-fg-on-accent border-vermilion'
                    : availableTriple.type === 'BLUE'
                    ? 'bg-orb-blue hover:bg-orb-blue/90 text-fg-on-accent border-cobalt'
                    : availableTriple.type === 'YELLOW'
                    ? 'bg-orb-yellow hover:bg-orb-yellow/90 text-fg-on-amber border-amber-border'
                    : 'bg-cobalt hover:bg-cobalt-hover text-fg-on-accent border-cobalt'
                }`}
                title={`一键触发【${availableTriple.label}】并抽 1 张牌 (4.16.2 / 6.4.1.b.5)`}
              >
                <Zap className="w-3.5 h-3.5 fill-current" />
                <span>{availableTriple.label}（抽 1 张牌）</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

SignalOrbQueueView.displayName = 'SignalOrbQueueView';
