'use client';

import React, { useState } from 'react';
import { CardInstance } from '@zhanshuang/shared';
import { CardView } from './CardView';
import { Shield, Zap, Swords, Layers, Crosshair, Users, Cpu } from 'lucide-react';
import { sfx } from '@/lib/audio';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { formatBonus, getDisplayStats } from '@/lib/card-stats';
import type { ActivatedAbilityOption, SlotOccupancyKind } from '@/lib/battle-actions';
import type { ActiveDragIntent, SlotDropHint } from '@/lib/action-prompt';

interface BattlefieldSlotViewProps {
  slotIndex: number;
  roleCard?: CardInstance;
  slotCardKind?: SlotOccupancyKind;
  isTransformed?: boolean;
  isOpponent?: boolean;
  isSelected?: boolean;
  isLegalPlay?: boolean;
  isPlayTargetable?: boolean;
  isEquipTargetable?: boolean;
  canActivateAbility?: boolean;
  activateOptions?: ActivatedAbilityOption[];
  canAttack?: boolean;
  canAttackPlayer?: boolean;
  canBlock?: boolean;
  canEquipStandalone?: boolean;
  canPerformAssist?: boolean;
  hasAbility?: boolean;
  isLegalAttackTarget?: boolean;
  isAttacking?: boolean;
  attackDirection?: 'UP' | 'DOWN';
  isHit?: boolean;
  dropHint?: SlotDropHint;
  unblockableReason?: string;
  customClassName?: string;
  onDragIntentChange?: (intent: ActiveDragIntent | null) => void;
  onSlotClick?: (slotIndex: number) => void;
  onRoleClick?: (cardId: string) => void;
  onRoleDoubleClick?: (cardId: string) => void;
  onRoleContextMenu?: (e: React.MouseEvent, card: CardInstance) => void;
  onRoleLongPress?: (card: CardInstance) => void;
  onRoleHover?: (card: CardInstance | null) => void;
  onActivateAbility?: (cardId: string, abilityIndex?: number) => void;
  onOpenUnderneath?: (card: CardInstance) => void;
  onAttackClick?: (cardId: string) => void;
  onBlockClick?: (cardId: string) => void;
  onEquipStartClick?: (equipmentCardId: string) => void;
  onPerformAssistClick?: (hostRoleCardId: string) => void;
  onDropCard?: (slotIndex: number, cardInstanceId: string) => void;
  onDropAttackTarget?: (targetCardId: string, attackerCardId: string) => void;
  onDropEquipToRole?: (targetRoleCardId: string, equipmentCardId: string) => void;
}

export const BattlefieldSlotView: React.FC<BattlefieldSlotViewProps> = React.memo(({
  slotIndex,
  roleCard,
  slotCardKind = roleCard ? 'ROLE' : 'EMPTY',
  isTransformed = false,
  isOpponent = false,
  isSelected = false,
  isLegalPlay = false,
  isPlayTargetable = false,
  isEquipTargetable = false,
  canActivateAbility = false,
  activateOptions,
  canAttack = false,
  canAttackPlayer,
  canBlock = false,
  canEquipStandalone = false,
  canPerformAssist = false,
  hasAbility = false,
  isLegalAttackTarget = false,
  isAttacking = false,
  attackDirection = 'UP',
  isHit = false,
  dropHint,
  unblockableReason,
  customClassName = '',
  onDragIntentChange,
  onSlotClick,
  onRoleClick,
  onRoleDoubleClick,
  onRoleContextMenu,
  onRoleLongPress,
  onRoleHover,
  onActivateAbility,
  onOpenUnderneath,
  onAttackClick,
  onBlockClick,
  onEquipStartClick,
  onPerformAssistClick,
  onDropCard,
  onDropAttackTarget,
  onDropEquipToRole,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const [showAbilityPicker, setShowAbilityPicker] = useState(false);

  // HTML5 Drag & Drop: 严格校验拖拽载荷与目标槽位阵营一致性
  const handleDragOver = (e: React.DragEvent) => {
    const types = e.dataTransfer?.types;
    const isEquipDrag = types?.includes('text/standalone-equip-id');
    const isAttackDrag = types?.includes('text/attacker-instance-id');
    const isHandDrag = types?.includes('text/card-instance-id');

    const accepted =
      (isEquipDrag && !isOpponent && slotCardKind === 'ROLE') ||
      (isAttackDrag && isOpponent && slotCardKind === 'ROLE') ||
      (isHandDrag && !isOpponent);

    if (!accepted) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const cardInstanceId = e.dataTransfer.getData('text/card-instance-id');
    const attackerInstanceId = e.dataTransfer.getData('text/attacker-instance-id');
    const standaloneEquipId = e.dataTransfer.getData('text/standalone-equip-id');

    if (standaloneEquipId && roleCard && !isOpponent && slotCardKind === 'ROLE') {
      sfx.playCardPlay();
      onDropEquipToRole?.(roleCard.instanceId, standaloneEquipId);
    } else if (attackerInstanceId && roleCard && isOpponent && slotCardKind === 'ROLE') {
      // 攻击方拖拽至敌方角色进行定点进攻 (7.2.1.b.1)
      sfx.playAttack();
      onDropAttackTarget?.(roleCard.instanceId, attackerInstanceId);
    } else if (cardInstanceId && !isOpponent) {
      // 手牌拖拽至己方卡位 (空闲卡位普通出牌 或 目标角色卡位升变/装备)
      sfx.playCardPlay();
      onDropCard?.(slotIndex, cardInstanceId);
    }
  };

  // 攻击方或独立装备拖拽开始
  const handleCardDragStart = (e: React.DragEvent) => {
    if (!roleCard || isOpponent) return;
    if (slotCardKind === 'STANDALONE_EQUIPMENT' && canEquipStandalone) {
      e.dataTransfer.setData('text/standalone-equip-id', roleCard.instanceId);
      e.dataTransfer.effectAllowed = 'move';
      onDragIntentChange?.({ kind: 'EQUIP', cardId: roleCard.instanceId });
      sfx.playClick();
      return;
    }
    if (slotCardKind === 'ROLE' && canAttack) {
      e.dataTransfer.setData('text/attacker-instance-id', roleCard.instanceId);
      e.dataTransfer.effectAllowed = 'move';
      onDragIntentChange?.({ kind: 'ATTACKER', cardId: roleCard.instanceId });
      sfx.playClick();
    }
  };

  const handleCardDragEnd = () => {
    onDragIntentChange?.(null);
  };

  const equipCount = roleCard
    ? (roleCard.attachedEquipmentId ? 1 : 0) + (roleCard.extraAttachedEquipmentIds?.length ?? 0)
    : 0;

  const roleDef = roleCard
    ? findCardByNumberOrId(roleCard.cardNumber || roleCard.cardId)
    : undefined;
  const roleStats =
    roleCard &&
    slotCardKind === 'ROLE' &&
    (roleCard.effectivePP !== undefined || roleDef?.basePP !== undefined)
      ? getDisplayStats(roleCard, roleDef)
      : null;
  const transformedStats =
    roleStats && isTransformed ? roleStats : null;

  const handleActivateButtonClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!roleCard) return;
    sfx.playClick();
    if (activateOptions && activateOptions.length >= 2) {
      setShowAbilityPicker((prev) => !prev);
      return;
    }
    const idx = activateOptions?.[0]?.abilityIndex ?? 0;
    onActivateAbility?.(roleCard.instanceId, idx);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => {
        setShowAbilityPicker(false);
        if (roleCard && onRoleClick) {
          onRoleClick(roleCard.instanceId);
        } else if (onSlotClick) {
          onSlotClick(slotIndex);
        }
      }}
      onDoubleClick={() => {
        if (roleCard && onRoleDoubleClick) {
          onRoleDoubleClick(roleCard.instanceId);
        }
      }}
      onContextMenu={(e) => {
        if (roleCard && onRoleContextMenu) {
          e.preventDefault();
          onRoleContextMenu(e, roleCard);
        }
      }}
      onMouseEnter={() => {
        if (roleCard) {
          sfx.playHover();
          onRoleHover?.(roleCard);
        }
      }}
      onMouseLeave={() => {
        setShowAbilityPicker(false);
        if (roleCard) {
          onRoleHover?.(null);
        }
      }}
      data-slot-index={slotIndex}
      data-selected={isSelected || undefined}
      data-empty={!roleCard || undefined}
      data-invalid={dropHint?.kind === 'INVALID' || undefined}
      data-targetable={isPlayTargetable || isEquipTargetable || isLegalAttackTarget || undefined}
      data-is-opponent={isOpponent ? 'true' : 'false'}
      data-has-ability={hasAbility ? 'true' : undefined}
      className={`relative ${
        customClassName || 'w-full h-full'
      } rounded-panel border flex flex-col items-center justify-center transition-all duration-fast ease-enter select-none group card-interactive ${
        isAttacking
          ? attackDirection === 'DOWN'
            ? 'animate-attack-down z-50'
            : 'animate-attack-up z-50'
          : isHit
          ? 'animate-target-hit z-40'
          : ''
      } ${
        isDragOver && dropHint?.kind !== 'INVALID'
          ? 'drag-valid-slot border-cobalt bg-cobalt-soft'
          : isLegalAttackTarget
          ? 'border-vermilion bg-vermilion-soft shadow-float ring-2 ring-vermilion/40 cursor-crosshair'
          : isEquipTargetable
          ? 'border-amber-border bg-amber-soft ring-1 ring-amber/40 shadow-ceramic cursor-pointer'
          : isPlayTargetable
          ? 'border-cobalt bg-cobalt-soft ring-1 ring-cobalt/35 shadow-ceramic cursor-pointer'
          : isSelected
          ? 'border-cobalt bg-cobalt-soft/60 ring-2 ring-cobalt/35 shadow-float cursor-pointer'
          : canAttack
          ? 'border-vermilion-border bg-surface hover:border-vermilion shadow-ceramic'
          : roleCard
          ? 'border-hairline-primary bg-surface hover:border-hairline-strong shadow-ceramic'
          : 'border-hairline-primary bg-board-zone/85 shadow-inset-well hover:border-hairline-strong hover:bg-surface'
      }`}
    >
      {/* 战场卡位实体 (角色 / 辅助机 / 单独占位装备) */}
      {roleCard ? (
        <div
          data-card-instance-id={roleCard.instanceId}
          data-slot-card-kind={slotCardKind}
          {...(isOpponent && slotCardKind === 'ROLE' && isLegalAttackTarget ? { 'data-opponent-role-id': roleCard.instanceId } : {})}
          draggable={!isOpponent && ((slotCardKind === 'ROLE' && canAttack) || (slotCardKind === 'STANDALONE_EQUIPMENT' && canEquipStandalone))}
          onDragStart={handleCardDragStart}
          onDragEnd={handleCardDragEnd}
          className={`relative w-full h-full flex items-center justify-center ${
            roleCard.isFrozen ? 'slot-frozen-frost' : ''
          } ${
            roleCard.underneathCardIds && roleCard.underneathCardIds.length > 0
              ? 'slot-underneath-stack'
              : ''
          } ${equipCount > 0 ? 'slot-equip-edge' : ''}`}
        >
          <CardView
            card={roleCard}
            isSelected={isSelected}
            isLegalPlay={isLegalPlay}
            isTargetable={isLegalAttackTarget || isEquipTargetable}
            isRested={!roleCard.isReady || isAttacking}
            hideStatusBadges={true}
            size="full"
            onLongPress={roleCard && onRoleLongPress ? () => onRoleLongPress(roleCard) : undefined}
          />

          {/* 横置与冰冻 (10.15) 状态水平正向指示牌 (绝对水平正向，不随卡面旋转倾倒) */}
          {(!roleCard.isReady || isAttacking || roleCard.isFrozen) && (
            <div className="absolute top-1 left-1 z-30 flex flex-col gap-0.5 pointer-events-none select-none">
              {(!roleCard.isReady || isAttacking) && (
                <div className="px-1.5 py-0.5 rounded-full bg-elevated/95 text-amber-ink text-hud font-sans font-semibold border border-amber-border shadow-ceramic tracking-wider">
                  横置
                </div>
              )}
              {roleCard.isFrozen && (
                <div className="px-1.5 py-0.5 rounded-full bg-elevated/95 text-frost text-hud font-sans font-semibold border border-frost/60 shadow-ceramic tracking-wider">
                  冰冻
                </div>
              )}
            </div>
          )}

          {/* 下方叠置卡牌可点击徽章 */}
          {roleCard.underneathCardIds && roleCard.underneathCardIds.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                sfx.playClick();
                onOpenUnderneath?.(roleCard);
              }}
              aria-label={`查看下方 ${roleCard.underneathCardIds.length} 张牌`}
              className="absolute top-1 right-1 rounded-full bg-elevated/95 hover:bg-cobalt-soft border border-hairline-strong hover:border-cobalt-border text-fg-secondary hover:text-cobalt-ink text-hud px-1.5 py-px flex items-center gap-0.5 z-30 font-num tabular-nums shadow-ceramic cursor-pointer transition-colors"
              title={`点击查看下方 ${roleCard.underneathCardIds.length} 张牌`}
            >
              <Layers className="w-2.5 h-2.5" />
              <span>下方 {roleCard.underneathCardIds.length}</span>
            </button>
          )}

          {/* 底边统一非叠压状态胶囊：实时 PP/DP + 协战 + 变身 + 装备 */}
          {(roleStats ||
            roleCard.partnerCardId ||
            (slotCardKind === 'ROLE' && isTransformed && transformedStats) ||
            slotCardKind === 'ASSIST' ||
            slotCardKind === 'STANDALONE_EQUIPMENT' ||
            equipCount > 0) && (
            <div className="orbit-stats absolute -bottom-1.5 inset-x-0.5 z-20 flex items-center justify-center gap-0.5 flex-wrap pointer-events-none">
              {roleStats && !isTransformed && (
                <div
                  className="rounded-full bg-elevated/95 border border-hairline-strong shadow-ceramic px-1.5 py-px flex items-center gap-1 text-hud font-num tabular-nums font-bold whitespace-nowrap"
                  title={
                    roleStats.ppBonus !== 0 || roleStats.dpBonus !== 0
                      ? `PP ${roleStats.pp} (${formatBonus(roleStats.ppBonus)}) / DP ${roleStats.dp}`
                      : `PP ${roleStats.pp} / DP ${roleStats.dp}`
                  }
                >
                  <span
                    className={
                      roleStats.ppBonus > 0
                        ? 'text-emerald-ink'
                        : roleStats.ppBonus < 0
                          ? 'text-vermilion-ink'
                          : 'text-fg'
                    }
                  >
                    {roleStats.pp}
                    {roleStats.ppBonus > 0 ? '▲' : roleStats.ppBonus < 0 ? '▼' : ''}
                  </span>
                  <span className="text-fg-disabled">/</span>
                  <span
                    className={
                      roleStats.dpBonus < 0 ? 'text-vermilion-ink' : 'text-amber-ink'
                    }
                  >
                    {roleStats.dp}
                  </span>
                </div>
              )}
              {roleCard.partnerCardId && (
                <div className="rounded-full bg-elevated/95 border border-cobalt-border text-cobalt-ink text-hud px-1.5 py-px font-sans font-semibold shadow-ceramic whitespace-nowrap">
                  协战
                </div>
              )}
              {slotCardKind === 'ROLE' && isTransformed && transformedStats && (
                <div className="rounded-full bg-elevated/95 border border-cobalt-border text-cobalt-ink text-hud px-1.5 py-px flex items-center gap-1 font-sans font-semibold shadow-ceramic whitespace-nowrap">
                  <span>变身角色</span>
                  <span className="font-num tabular-nums text-amber-ink">
                    {transformedStats.pp}/{transformedStats.dp}
                  </span>
                </div>
              )}
              {slotCardKind === 'ASSIST' && (
                <div className="rounded-full bg-elevated/95 border border-cobalt-border text-cobalt-ink text-hud px-1.5 py-px flex items-center gap-0.5 font-sans font-semibold shadow-ceramic whitespace-nowrap">
                  <Cpu className="w-2.5 h-2.5" />
                  <span>{isTransformed ? '变身辅助机' : '辅助机'}</span>
                </div>
              )}
              {slotCardKind === 'STANDALONE_EQUIPMENT' && (
                <div className="rounded-full bg-elevated/95 border border-amber-border text-amber-ink text-hud px-1.5 py-px flex items-center gap-0.5 font-sans font-semibold shadow-ceramic whitespace-nowrap">
                  <Shield className="w-2.5 h-2.5" />
                  <span>独立装备</span>
                </div>
              )}
              {equipCount > 0 && (
                <div className="rounded-full bg-elevated/95 border border-amber-border text-amber-ink text-hud px-1.5 py-px flex items-center gap-0.5 font-sans font-medium shadow-ceramic whitespace-nowrap">
                  <Shield className="w-2.5 h-2.5" />
                  <span>{equipCount > 1 ? `装备×${equipCount}` : '装备'}</span>
                </div>
              )}
            </div>
          )}

          {/* 拖拽/目标引导提示条 */}
          {dropHint && dropHint.kind !== 'NONE' && dropHint.label && (
            <div
              className={`absolute inset-x-1 top-1/2 -translate-y-1/2 z-30 px-1.5 py-0.5 rounded-sm border text-center text-hud font-sans font-semibold shadow-ceramic pointer-events-none ${
                dropHint.tone === 'crimson'
                  ? 'bg-elevated/95 border-vermilion text-vermilion-ink'
                  : dropHint.tone === 'gold'
                    ? 'bg-elevated/95 border-amber-border text-amber-ink'
                    : dropHint.tone === 'teal'
                      ? 'bg-elevated/95 border-cobalt text-cobalt-ink'
                      : 'bg-elevated/95 border-hairline-primary text-fg-muted'
              }`}
            >
              {dropHint.label}
            </div>
          )}

          {unblockableReason && (
            <div
              className="absolute bottom-5 inset-x-1 z-30 px-1 py-px rounded-xs bg-elevated/95 border border-vermilion-border text-vermilion-ink text-hud text-center truncate shadow-ceramic pointer-events-none"
              title={unblockableReason}
            >
              {unblockableReason}
            </div>
          )}

          {/* 敌方角色：可攻击目标瞄准准星 */}
          {isOpponent && isLegalAttackTarget && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-30">
              <div className="relative p-2 rounded-full border border-vermilion bg-elevated/85 shadow-float">
                <Crosshair className="w-6 h-6 text-vermilion" />
              </div>
            </div>
          )}

          {/* 角色/辅助机/独立装备行动按钮 */}
          {!isOpponent && (canActivateAbility || canAttack || canBlock || canEquipStandalone || canPerformAssist) && (
            <div
              className={`orbit-actions absolute flex items-center justify-center gap-1 z-40 transition-transform duration-fast ease-enter pointer-events-auto ${
                isSelected ? 'scale-105' : 'hover:scale-105'
              }`}
            >
              {canActivateAbility && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={handleActivateButtonClick}
                    className="px-2.5 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber text-hud font-sans font-semibold shadow-float active:scale-95 flex items-center gap-1 border border-amber-border cursor-pointer transition-all duration-fast whitespace-nowrap"
                    title={
                      activateOptions && activateOptions.length >= 2
                        ? '点击选择要发动的【起】动能力'
                        : activateOptions?.[0]?.label || '发动卡牌【起】动能力'
                    }
                  >
                    <Zap className="w-3 h-3 fill-current" />
                    <span>
                      {activateOptions && activateOptions.length >= 2
                        ? `发动效果 (${activateOptions.length})`
                        : '发动效果'}
                    </span>
                  </button>

                  {showAbilityPicker && activateOptions && activateOptions.length >= 2 && (
                    <div
                      role="menu"
                      onClick={(e) => e.stopPropagation()}
                      className="orbit-ability-list absolute left-1/2 -translate-x-1/2 bottom-full w-56 rounded-panel bg-elevated border border-amber-border p-1 shadow-float z-50 flex flex-col gap-0.5"
                    >
                      {activateOptions.map((opt) => (
                        <button
                          key={`slot-act-${opt.abilityIndex}-${opt.grantedByEquipmentId || 'own'}`}
                          type="button"
                          role="menuitem"
                          disabled={opt.disabled}
                          title={opt.disabled ? opt.reason : opt.label}
                          onClick={(e) => {
                            e.stopPropagation();
                            sfx.playClick();
                            setShowAbilityPicker(false);
                            onActivateAbility?.(roleCard.instanceId, opt.abilityIndex);
                          }}
                          className="w-full px-2 py-1.5 rounded-xs text-left text-hud border border-transparent hover:border-amber-border hover:bg-amber-soft text-fg-secondary hover:text-fg flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Zap className="w-3 h-3 text-amber-ink shrink-0" />
                          <span className="truncate">
                            {opt.grantedByEquipmentId && !opt.label.includes('[装备]')
                              ? `[装备] ${opt.label}`
                              : opt.label}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {canEquipStandalone && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sfx.playClick();
                    onEquipStartClick?.(roleCard.instanceId);
                  }}
                  className="px-2.5 py-1 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber text-hud font-sans font-semibold shadow-float active:scale-95 flex items-center gap-1 border border-amber-border cursor-pointer transition-all duration-fast whitespace-nowrap"
                  title="点击选择或拖拽至我方角色完成装备 (6.4.1.b.4)"
                >
                  <Shield className="w-3 h-3" />
                  <span>装备角色</span>
                </button>
              )}

              {canPerformAssist && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sfx.playClick();
                    onPerformAssistClick?.(roleCard.instanceId);
                  }}
                  className="px-2.5 py-1 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent text-hud font-sans font-semibold shadow-float active:scale-95 flex items-center gap-1 border border-cobalt cursor-pointer transition-all duration-fast whitespace-nowrap"
                  title="自由时点发动【协战】获得协战搭档 (8.13)"
                >
                  <Users className="w-3 h-3" />
                  <span>协战</span>
                </button>
              )}

              {canAttack && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (canAttackPlayer === false) {
                      sfx.playClick();
                      onRoleClick?.(roleCard.instanceId);
                      return;
                    }
                    sfx.playAttack();
                    onAttackClick?.(roleCard.instanceId);
                  }}
                  className="px-2.5 py-1 rounded-sm bg-vermilion hover:bg-vermilion/90 text-fg-on-accent text-hud font-sans font-semibold shadow-float active:scale-95 flex items-center gap-1 border border-vermilion cursor-pointer transition-all duration-fast whitespace-nowrap"
                  title={
                    canAttackPlayer === false
                      ? '【突进】本回合仅可攻击对方角色 (点击选择或拖拽至敌方角色)'
                      : '宣告攻击对方玩家 (或拖拽至敌方角色)'
                  }
                >
                  <Swords className="w-3 h-3" />
                  <span>{canAttackPlayer === false ? '突进攻击' : '直攻'}</span>
                </button>
              )}

              {canBlock && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    sfx.playClick();
                    onBlockClick?.(roleCard.instanceId);
                  }}
                  className="px-2.5 py-1 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent text-hud font-sans font-semibold shadow-float active:scale-95 flex items-center gap-1 border border-cobalt cursor-pointer transition-all duration-fast whitespace-nowrap"
                  title="宣告该角色进行阻挡 (7.3.1.c)"
                >
                  <Shield className="w-3 h-3 fill-current" />
                  <span>宣告阻挡</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="orbit-empty-mark flex flex-col items-center justify-center text-fg-muted select-none pointer-events-none">
          <span className="orbit-position font-num text-caption font-semibold" aria-label={`${isOpponent ? '对手' : '我方'}卡位 ${slotIndex + 1}`}>
            <span aria-hidden="true" className="orbit-position-glyph" />
            0{slotIndex + 1}
          </span>
          {dropHint && dropHint.kind !== 'NONE' && dropHint.label ? (
            <span className="orbit-drop-label text-hud font-sans font-semibold text-center leading-tight mt-1">
              {dropHint.label}
            </span>
          ) : (
            isPlayTargetable && (
              <span className="text-hud font-sans font-medium text-cobalt-ink mt-1.5 px-2 py-px rounded-full border border-cobalt-border bg-cobalt-soft">
                可部署
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
});

BattlefieldSlotView.displayName = 'BattlefieldSlotView';
