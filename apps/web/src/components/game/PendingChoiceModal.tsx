'use client';

import React, { useState, useMemo, useEffect } from 'react';
import type { CardInstance, PendingChoice, PublicGameState } from '@zhanshuang/shared';
import {
  Zap,
  Check,
  AlertCircle,
  X,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  Shield,
  Layers,
  Info,
  Eye,
} from 'lucide-react';
import { findCardByNumberOrId, formatCardType } from '@/lib/cards-data';
import { getCardThumbnailUrl, getCardFullImageUrl } from '@/lib/card-image';
import {
  getCardEffectiveCostInfo,
  hasCardTrait,
  normalizeCardName,
  type TraitLookupTarget,
} from '@/lib/battle-actions';
import { Button } from '@/components/ui';
import '@/styles/game-cards.css';
import { CardRulesText } from './CardRulesText';

interface PendingChoiceModalProps {
  choice: PendingChoice;
  gameState?: PublicGameState | null;
  myUserId?: string;
  onConfirm: (selectedIds: string[]) => void;
  onCancel?: () => void;
}

interface CardPayload {
  cardInstanceId?: string;
  cardNumber?: string;
  name?: string;
  cardType?: string;
  cost?: number;
  effectiveCost?: number;
  basePP?: number;
  baseDP?: number;
  attribute?: string;
  traits?: string[];
  effectiveTraits?: string[];
  imageUrl?: string;
  rulesText?: string;
  slotIndex?: number;
  eligible?: boolean;
  ineligibleReason?: string;
  reason?: string;
}

interface OptionResolvedMeta {
  id: string;
  cost: number;
  cardNumber: string;
  coreCardNumber: string;
  normalizedName: string;
  attribute?: string;
  traitTarget: TraitLookupTarget;
  baseEligible: boolean;
  baseIneligibleReason: string;
}

function readChoiceMeta<T>(choice: PendingChoice, key: string): T | undefined {
  const meta = choice.metadata as Record<string, any> | undefined;
  if (!meta) return undefined;
  if (meta[key] !== undefined) return meta[key] as T;
  return meta.__dsl?.pendingAction?.[key] as T | undefined;
}

function extractCoreCardNumber(cardNumber?: string): string {
  if (!cardNumber) return '';
  const match = cardNumber.match(/^([A-Z]{2}\d*-\d+)/i);
  return match ? match[1]!.toUpperCase() : cardNumber.trim().toUpperCase();
}

function canAssignDistinctTraits(
  targets: TraitLookupTarget[],
  requiredTraits: string[]
): boolean {
  if (targets.length === 0) return true;
  if (targets.length > requiredTraits.length) return false;
  const used = new Array<boolean>(requiredTraits.length).fill(false);

  const dfs = (idx: number): boolean => {
    if (idx >= targets.length) return true;
    const target = targets[idx]!;
    for (let j = 0; j < requiredTraits.length; j++) {
      if (used[j]) continue;
      if (hasCardTrait(target, requiredTraits[j]!)) {
        used[j] = true;
        if (dfs(idx + 1)) return true;
        used[j] = false;
      }
    }
    return false;
  };

  return dfs(0);
}

function getAttributeBadge(attr?: string) {
  if (!attr || attr === 'NONE') return null;
  switch (attr) {
    case 'FIRE':
      return <span className="text-hud px-1 rounded-xs bg-orbTint-red-soft border border-orbTint-red-border text-orbTint-red-ink">火</span>;
    case 'LIGHTNING':
      return <span className="text-hud px-1 rounded-xs bg-amber-soft border border-amber-border text-amber-ink">雷</span>;
    case 'DARK':
      return <span className="text-hud px-1 rounded-xs bg-vermilion-soft border border-vermilion-border text-vermilion-ink">暗</span>;
    case 'ICE':
      return <span className="text-hud px-1 rounded-xs bg-cobalt-soft border border-cobalt-border text-cobalt-ink">冰</span>;
    case 'PHYSICAL':
      return <span className="text-hud px-1 rounded-xs bg-surface-2 border border-hairline-strong text-fg-secondary">物</span>;
    case 'VOID':
      return <span className="text-hud px-1 rounded-xs bg-airborne/10 border border-airborne/45 text-airborne">空</span>;
    default:
      return null;
  }
}

// 单张卡牌卡面展示组件 (水平自适应单行缩放)
function RevealedCardItem({
  option,
  isSelected,
  selectionOrder,
  cardWidth,
  cardHeight,
  resolvedCost,
  blockReason,
  onSelect,
  onDoubleClick,
  onHover,
}: {
  option: { id: string; label: string; payload?: unknown };
  isSelected: boolean;
  selectionOrder?: number;
  cardWidth: number;
  cardHeight: number;
  resolvedCost?: number;
  blockReason?: string;
  onSelect: () => void;
  onDoubleClick?: () => void;
  onHover?: () => void;
}) {
  const [imageError, setImageError] = useState(false);
  const payload = (option.payload as CardPayload) || {};

  const fallbackDef = findCardByNumberOrId(payload.cardNumber || option.id);

  const baseEligible = payload.eligible !== false;
  const isEligible = baseEligible && !blockReason;
  const ineligibleReason = !baseEligible
    ? payload.ineligibleReason || payload.reason || '不可选'
    : blockReason || '不可选';
  const cardNumber = payload.cardNumber || fallbackDef?.cardNumber || '';
  const name = payload.name || fallbackDef?.name || option.label;
  const cost = resolvedCost ?? payload.effectiveCost ?? payload.cost ?? fallbackDef?.cost;
  const basePP = payload.basePP ?? fallbackDef?.basePP;
  const cardType = payload.cardType || fallbackDef?.cardType;
  const attribute = payload.attribute || fallbackDef?.attribute;
  const traits = payload.effectiveTraits || payload.traits || fallbackDef?.traits || [];
  const slotIndex = payload.slotIndex;
  const imgSrc = getCardFullImageUrl(payload.imageUrl || (fallbackDef as any)?.imageUrl, cardNumber);

  const isCompact = cardWidth < 135;

  const handleClick = () => {
    if (isEligible) {
      onSelect();
    }
  };

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-disabled={!isEligible}
      aria-label={`${name}${isEligible ? '' : '，' + ineligibleReason}`}
      onFocus={onHover}
      onClick={handleClick}
      onDoubleClick={() => {
        if (isEligible) onDoubleClick?.();
      }}
      onMouseEnter={onHover}
      style={{ width: `${cardWidth}px`, height: `${cardHeight}px` }}
      className={`orbit-choice-card relative flex-shrink-0 flex flex-col rounded-panel border-2 transition-all duration-fast select-none overflow-hidden group shadow-card-physical ${
        isEligible
          ? isSelected
            ? 'border-cobalt bg-cobalt-soft ring-2 ring-cobalt/45 shadow-float -translate-y-2 cursor-pointer z-10'
            : 'border-hairline-primary bg-surface hover:border-cobalt hover:-translate-y-1 cursor-pointer'
          : 'border-hairline-subtle bg-sunken opacity-50 grayscale cursor-not-allowed'
      }`}
    >
      {/* 顶部状态徽章 */}
      <div
        className={`px-1.5 py-0.5 text-hud font-sans font-semibold flex items-center justify-between border-b flex-shrink-0 ${
          isEligible
            ? isSelected
              ? 'bg-cobalt text-fg-on-accent border-cobalt'
              : 'bg-cobalt-soft text-cobalt-ink border-cobalt-border'
            : 'bg-surface-2 text-fg-muted border-hairline-subtle'
        }`}
      >
        <span className="flex items-center gap-0.5 truncate min-w-0 flex-1">
          {slotIndex !== undefined && (
            <span className="px-1 py-px rounded-xs bg-elevated text-fg-secondary border border-hairline-primary font-num mr-0.5">
              位{slotIndex + 1}
            </span>
          )}
          {isEligible ? (
            <>
              <Sparkles className="w-2.5 h-2.5 fill-current flex-shrink-0" />
              <span className="truncate">{isSelected ? '已选' : '可选'}</span>
            </>
          ) : (
            <>
              <X className="w-2.5 h-2.5 flex-shrink-0" />
              <span className="truncate">{ineligibleReason}</span>
            </>
          )}
        </span>

        {isSelected && (
          <span className="flex items-center gap-0.5 rounded-xs bg-elevated text-cobalt-ink px-1 font-num font-bold">
            {selectionOrder !== undefined ? (
              <span>#{selectionOrder}</span>
            ) : (
              <Check className="w-2.5 h-2.5 stroke-2" />
            )}
          </span>
        )}
      </div>

      {/* 卡面画廊区域 */}
      <div className="relative flex-1 w-full bg-sunken overflow-hidden flex flex-col justify-between p-1 min-h-0">
        {imgSrc && !imageError ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={getCardThumbnailUrl(imgSrc)}
            alt={name}
            onError={(e) => {
              if (!e.currentTarget.dataset.fallbackTried) {
                e.currentTarget.dataset.fallbackTried = 'true';
                e.currentTarget.src = imgSrc;
              } else {
                setImageError(true);
              }
            }}
            className="absolute inset-0 w-full h-full object-contain group-hover:scale-105 transition-transform duration-base"
            loading="lazy"
          />
        ) : (
          <div className="absolute inset-0 bg-surface-2 flex flex-col items-center justify-center p-2 text-center">
            <Shield className="w-6 h-6 text-fg-disabled mb-1" />
            <span className="text-hud font-semibold text-fg-secondary line-clamp-2">{name}</span>
            <span className="text-hud text-fg-muted font-num mt-0.5">{cardNumber}</span>
          </div>
        )}

        {/* 顶部标签层：费用、卡种与属性 */}
        <div className="relative z-10 flex items-center justify-between pointer-events-none">
          {cost !== undefined ? (
            <div className="w-5 h-5 rounded-xs bg-elevated/95 border border-cobalt-border flex items-center justify-center text-cobalt-ink font-num font-bold text-hud shadow-ceramic">
              {cost}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-0.5">
            {!isCompact && getAttributeBadge(attribute)}
            {cardType && !isCompact && (
              <div className="px-1 py-px rounded-xs bg-elevated/95 border border-hairline-primary text-fg-secondary font-sans text-hud shadow-ceramic">
                {formatCardType(cardType)}
              </div>
            )}
          </div>
        </div>

        {/* 选中高亮蒙层 */}
        {isSelected && (
          <div className="absolute inset-0 bg-cobalt-soft/50 pointer-events-none z-10 border-2 border-cobalt" />
        )}

        {/* 不可选遮罩 */}
        {!isEligible && (
          <div className="absolute inset-0 bg-scrim/45 dark:bg-scrim/65 pointer-events-none z-10 flex items-center justify-center p-1 text-center">
            <span className="px-2 py-0.5 rounded-full bg-elevated border border-hairline-primary text-hud text-fg-secondary shadow-ceramic">
              {ineligibleReason}
            </span>
          </div>
        )}

        {/* 底部卡牌简讯小条 */}
        <div className="relative z-10 px-1.5 py-0.5 rounded-xs bg-elevated/95 border border-hairline-primary flex flex-col pointer-events-none shadow-ceramic">
          <div className="text-hud font-semibold text-fg truncate">{name}</div>
          <div className="flex items-center justify-between text-hud font-num text-fg-muted">
            <span className="truncate font-sans">{traits.length > 0 ? `<${traits[0]}>` : cardNumber}</span>
            {basePP !== undefined && (
              <span className="text-cobalt-ink font-bold shrink-0 ml-1">PP {basePP}</span>
            )}
          </div>
        </div>
      </div>

      {/* 底部交互条 */}
      <div
        className={`py-1 px-1 text-center text-hud font-sans font-semibold transition-colors flex-shrink-0 truncate ${
          isEligible
            ? isSelected
              ? 'bg-cobalt text-fg-on-accent'
              : 'bg-surface-2 text-fg-secondary group-hover:text-cobalt-ink group-hover:bg-cobalt-soft'
            : 'bg-sunken text-fg-disabled'
        }`}
        title={!isEligible ? ineligibleReason : undefined}
      >
        {isEligible
          ? isSelected
            ? selectionOrder !== undefined
              ? `第 ${selectionOrder} 顺位`
              : '已选中'
            : '点击选择'
          : ineligibleReason}
      </div>
    </button>
  );
}

export function PendingChoiceModal({
  choice,
  gameState,
  myUserId,
  onConfirm,
  onCancel,
}: PendingChoiceModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isPeekingBoard, setIsPeekingBoard] = useState(false);
  const [hoveredOptionId, setHoveredOptionId] = useState<string | null>(null);

  // 连续触发多个 PendingChoice 时兜底清空残留选项（同时调用方应传 key={choice.id}）
  useEffect(() => {
    setSelectedIds([]);
    setIsPeekingBoard(false);
    setHoveredOptionId(null);
  }, [choice.id]);

  const maxTotalCost = readChoiceMeta<number>(choice, 'maxTotalCost');
  const distinctTraits = readChoiceMeta<string[]>(choice, 'distinctTraits');
  const distinctTraitsError = readChoiceMeta<string>(choice, 'distinctTraitsError');
  const uniqueNames = Boolean(readChoiceMeta<boolean>(choice, 'uniqueNames'));
  const uniqueCardNumbers = Boolean(readChoiceMeta<boolean>(choice, 'uniqueCardNumbers'));
  const distinctAttributes = Boolean(readChoiceMeta<boolean>(choice, 'distinctAttributes'));

  const optionMetaMap = useMemo(() => {
    const map = new Map<string, OptionResolvedMeta>();
    for (const opt of choice.options) {
      const payload = (opt.payload as CardPayload) || {};
      const fallbackDef = findCardByNumberOrId(payload.cardNumber || opt.id);
      const realCard = gameState
        ? gameState.myHandCards?.find((c) => c.instanceId === opt.id) ??
          gameState.publicCards?.[opt.id] ??
          (payload.cardInstanceId
            ? gameState.myHandCards?.find((c) => c.instanceId === payload.cardInstanceId) ??
              gameState.publicCards?.[payload.cardInstanceId]
            : undefined)
        : undefined;

      const cardNumber = payload.cardNumber || realCard?.cardNumber || fallbackDef?.cardNumber || '';
      let optionCost = payload.effectiveCost ?? payload.cost ?? fallbackDef?.cost ?? 0;
      if (gameState && myUserId) {
        const cardForCost: CardInstance | undefined =
          realCard ??
          (cardNumber
            ? {
                instanceId: opt.id,
                cardId: fallbackDef?.id || cardNumber,
                cardNumber,
                ownerPlayerId: myUserId,
                controllerPlayerId: myUserId,
                zone: 'HAND',
                underneathCardIds: [],
                isFaceUp: true,
                isReady: true,
                turnEnteredZone: gameState.turnNumber,
              }
            : undefined);
        if (cardForCost && findCardByNumberOrId(cardForCost.cardNumber || cardForCost.cardId)) {
          optionCost = getCardEffectiveCostInfo(gameState, myUserId, cardForCost).effectiveCost;
        }
      }

      map.set(opt.id, {
        id: opt.id,
        cost: optionCost,
        cardNumber,
        coreCardNumber: extractCoreCardNumber(cardNumber),
        normalizedName: normalizeCardName(payload.name || fallbackDef?.name || opt.label || opt.id),
        attribute: payload.attribute || fallbackDef?.attribute,
        traitTarget: {
          cardNumber,
          cardId: realCard?.cardId || fallbackDef?.id,
          traits: payload.traits ?? fallbackDef?.traits,
          effectiveTraits: payload.effectiveTraits ?? realCard?.effectiveTraits,
          modifiers: realCard?.modifiers,
        },
        baseEligible: payload.eligible !== false,
        baseIneligibleReason: payload.ineligibleReason || payload.reason || '不可选',
      });
    }
    return map;
  }, [choice.options, gameState, myUserId]);

  const isMulti = choice.maxSelections > 1;

  const isCardGalleryMode =
    choice.effectType !== 'CHOOSE_TRIGGER_ORDER' &&
    (choice.choiceType === 'SELECT_CARDS' ||
      choice.effectType === 'SEARCH_TOP_CARDS' ||
      choice.options.some((o) => {
        const p = o.payload as CardPayload | undefined;
        return (
          p?.eligible !== undefined ||
          p?.cardNumber !== undefined ||
          p?.cardType !== undefined ||
          !!findCardByNumberOrId(o.id)
        );
      }));

  const eligibleOptions = choice.options.filter((opt) => {
    const p = opt.payload as CardPayload | undefined;
    return p?.eligible !== false;
  });
  const hasEligibleCards = eligibleOptions.length > 0;
  // 规则 8.6.3：合法目标数量不足 minSelections 时，尽可能选择全部可用目标即可确认
  const minRequired = Math.min(choice.minSelections, eligibleOptions.length);
  const maxAllowed = Math.min(choice.maxSelections, eligibleOptions.length);

  const selectedMetas = useMemo(
    () =>
      selectedIds
        .map((id) => optionMetaMap.get(id))
        .filter((m): m is OptionResolvedMeta => Boolean(m)),
    [selectedIds, optionMetaMap]
  );

  const selectedTotalCost = useMemo(
    () => selectedMetas.reduce((sum, m) => sum + m.cost, 0),
    [selectedMetas]
  );

  const getOptionBlockReason = (optId: string): string | undefined => {
    if (selectedIds.includes(optId)) return undefined;
    const meta = optionMetaMap.get(optId);
    if (!meta || !meta.baseEligible) return undefined;
    if (isMulti && selectedIds.length >= maxAllowed) return '已选满，可先取消一项';

    if (maxTotalCost !== undefined && selectedTotalCost + meta.cost > maxTotalCost) {
      return `超费用上限 (${selectedTotalCost + meta.cost}/${maxTotalCost})`;
    }
    if (distinctTraits && distinctTraits.length > 0) {
      if (selectedMetas.length < distinctTraits.length) {
        const ok = canAssignDistinctTraits(
          [...selectedMetas.map((m) => m.traitTarget), meta.traitTarget],
          distinctTraits
        );
        if (!ok) {
          return distinctTraitsError || '特征不符或与已选冲突';
        }
      }
    }
    if (uniqueNames && selectedMetas.some((m) => m.normalizedName === meta.normalizedName)) {
      return '同名卡牌不可重复';
    }
    if (
      uniqueCardNumbers &&
      meta.coreCardNumber &&
      selectedMetas.some((m) => m.coreCardNumber === meta.coreCardNumber)
    ) {
      return '同编号卡牌不可重复';
    }
    if (
      distinctAttributes &&
      meta.attribute &&
      meta.attribute !== 'NONE' &&
      selectedMetas.some((m) => m.attribute === meta.attribute)
    ) {
      return '属性与已选重复';
    }
    return undefined;
  };

  const costConstraintValid = maxTotalCost === undefined || selectedTotalCost <= maxTotalCost;
  const traitsConstraintValid =
    !distinctTraits ||
    distinctTraits.length === 0 ||
    canAssignDistinctTraits(
      selectedMetas.map((m) => m.traitTarget),
      distinctTraits
    );
  const uniqueNamesValid =
    !uniqueNames ||
    new Set(selectedMetas.map((m) => m.normalizedName)).size === selectedMetas.length;
  const uniqueCardNumbersValid =
    !uniqueCardNumbers ||
    (() => {
      const nums = selectedMetas.map((m) => m.coreCardNumber).filter(Boolean);
      return new Set(nums).size === nums.length;
    })();
  const distinctAttributesValid =
    !distinctAttributes ||
    (() => {
      const attrs = selectedMetas
        .map((m) => m.attribute)
        .filter((a): a is string => Boolean(a && a !== 'NONE'));
      return new Set(attrs).size === attrs.length;
    })();

  const handleToggle = (id: string) => {
    const opt = choice.options.find((o) => o.id === id);
    const payload = opt?.payload as CardPayload | undefined;
    if (payload?.eligible === false) return;
    if (getOptionBlockReason(id)) return;

    if (isMulti) {
      if (selectedIds.includes(id)) {
        setSelectedIds(selectedIds.filter((item) => item !== id));
      } else if (selectedIds.length < maxAllowed) {
        setSelectedIds([...selectedIds, id]);
      }
    } else {
      if (selectedIds.includes(id)) {
        setSelectedIds([]);
      } else {
        setSelectedIds([id]);
      }
    }
  };

  const isValid =
    selectedIds.length >= minRequired &&
    selectedIds.length <= choice.maxSelections &&
    costConstraintValid &&
    traitsConstraintValid &&
    uniqueNamesValid &&
    uniqueCardNumbersValid &&
    distinctAttributesValid;

  const selectedCardsNames = selectedIds
    .map((id, idx) => {
      const opt = choice.options.find((o) => o.id === id);
      const p = opt?.payload as CardPayload | undefined;
      const def = findCardByNumberOrId(p?.cardNumber || id);
      const displayName = p?.name || def?.name || opt?.label || id;
      return isMulti ? `#${idx + 1} ${displayName}` : displayName;
    })
    .join(isMulti ? ' → ' : ', ');

  const modalTitle =
    choice.effectType === 'CHOOSE_TRIGGER_ORDER'
      ? '待机自动能力顺序选择 (8.5.1)'
      : choice.effectType === 'OPPONENT_CONFIRM_REVEAL'
      ? '对手公开卡牌查阅'
      : choice.effectType === 'ST01_002_INSPECT_ORB' || choice.effectType === 'INSPECT_REVEALED_CARDS'
      ? '翻开卡牌检视'
      : choice.effectType === 'SEARCH_TOP_CARDS' || choice.effectType === 'RESOLVE_REVEALED_SELECTION'
      ? '战术效果处理 · 卡牌检索与检视'
      : choice.choiceType === 'SELECT_CARDS'
      ? '目标卡牌选择'
      : '效果处理窗口';

  const { cardWidth, cardHeight } = useMemo(() => {
    const count = Math.max(1, choice.options.length);
    const availableWidth = 880;
    const gap = 12;
    const totalGaps = (count - 1) * gap;
    const computedWidth = Math.floor((availableWidth - totalGaps) / count);

    const maxHeight = 280;
    const maxWidthFromHeight = Math.floor(maxHeight * 0.716);

    const finalWidth = Math.max(128, Math.min(maxWidthFromHeight, computedWidth, 185));
    const finalHeight = Math.round(finalWidth / 0.716) + 58;

    return { cardWidth: finalWidth, cardHeight: finalHeight };
  }, [choice.options.length]);

  const previewOption = useMemo(() => {
    const targetId = hoveredOptionId || selectedIds[selectedIds.length - 1];
    return targetId ? choice.options.find((o) => o.id === targetId) : undefined;
  }, [hoveredOptionId, selectedIds, choice.options]);

  const previewDef = useMemo(() => {
    if (!previewOption) return null;
    const payload = (previewOption.payload as CardPayload) || {};
    return findCardByNumberOrId(payload.cardNumber || previewOption.id) ?? null;
  }, [previewOption]);

  useEffect(() => {
    if (isPeekingBoard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.isComposing) return;
      const isCurrentlyValid =
        selectedIds.length >= minRequired &&
        selectedIds.length <= choice.maxSelections &&
        costConstraintValid &&
        traitsConstraintValid &&
        uniqueNamesValid &&
        uniqueCardNumbersValid &&
        distinctAttributesValid;
      if (!isCurrentlyValid) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      onConfirm(selectedIds);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isPeekingBoard,
    selectedIds,
    minRequired,
    choice.maxSelections,
    costConstraintValid,
    traitsConstraintValid,
    uniqueNamesValid,
    uniqueCardNumbersValid,
    distinctAttributesValid,
    onConfirm,
  ]);

  if (isPeekingBoard) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-full bg-elevated/95 border border-cobalt-border px-4 py-2 shadow-float flex items-center gap-3 select-none">
        <span className="text-caption font-semibold text-cobalt-ink">
          正在检视战场 · {modalTitle} ({selectedIds.length}/{maxAllowed})
        </span>
        <Button
          variant="cobalt"
          size="sm"
          onClick={() => setIsPeekingBoard(false)}
        >
          返回选择
        </Button>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-scrim/50 backdrop-blur-sm animate-in fade-in duration-fast select-none"
    >
      <div
        className={`orbit-choice-panel w-full ${
          isCardGalleryMode ? 'max-w-5xl h-auto max-h-screen' : 'max-w-lg h-auto max-h-screen'
        } bg-elevated border border-hairline-primary rounded-dialog shadow-float overflow-hidden flex flex-col animate-in zoom-in-95 duration-fast`}
      >
        {/* 顶部标题栏 */}
        <div className="orbit-decision-banner flex gap-2 items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2 text-cobalt-ink">
            <Zap className="w-4 h-4 fill-current shrink-0" />
            <span className="font-semibold text-body-sm tracking-wide text-fg">
              {modalTitle}
            </span>

          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsPeekingBoard(true)}
              className="px-2.5 py-0.5 rounded-sm bg-surface-2 hover:bg-cobalt-soft border border-hairline-primary hover:border-cobalt-border text-hud text-cobalt-ink flex items-center gap-1 cursor-pointer transition-colors"
              title="暂时收起弹窗以查看当前战场情况"
            >
              <Eye className="w-3 h-3" />
              <span>查看战场</span>
            </button>
            <div className="hidden sm:block text-hud font-num px-2 py-0.5 rounded-full bg-cobalt-soft text-cobalt-ink border border-cobalt-border font-semibold">
              {isCardGalleryMode
                ? `可选卡牌 (${choice.options.length}张)`
                : isMulti ? '多选' : '单选'}
            </div>
            {choice.minSelections === 0 && onCancel && (
              <button
                type="button"
                onClick={onCancel}
                aria-label="放弃并关闭"
                className="p-1 rounded-sm text-fg-muted hover:text-fg hover:bg-surface-2 transition-colors cursor-pointer"
                title="放弃 / 关闭"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 效果描述与卡牌展示主体 */}
        <div className="p-3 sm:p-4 flex flex-col min-h-0 gap-3 overflow-y-auto bg-surface">
          {/* 效果描述条 */}
          <div className="flex items-start gap-2.5 flex-shrink-0">
            <AlertCircle className="w-4 h-4 text-amber-ink flex-shrink-0 mt-0.5" />
            <div className="text-body-sm font-medium text-fg whitespace-pre-wrap leading-relaxed">
              {choice.prompt}
            </div>
          </div>

          {/* 约束条件与实时合计展示条 */}
          {(maxTotalCost !== undefined ||
            (distinctTraits && distinctTraits.length > 0) ||
            uniqueNames ||
            uniqueCardNumbers ||
            distinctAttributes) && (
            <div className="px-2.5 py-1.5 rounded-panel border border-hairline-subtle bg-sunken flex flex-wrap items-center gap-2 text-hud flex-shrink-0">
              {maxTotalCost !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-full border font-num font-semibold ${
                    costConstraintValid
                      ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink'
                      : 'border-vermilion-border bg-vermilion-soft text-vermilion-ink'
                  }`}
                >
                  费用合计：{selectedTotalCost} / {maxTotalCost}
                </span>
              )}
              {distinctTraits && distinctTraits.length > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-full border font-medium ${
                    traitsConstraintValid
                      ? 'border-amber-border bg-amber-soft text-amber-ink'
                      : 'border-vermilion-border bg-vermilion-soft text-vermilion-ink'
                  }`}
                >
                  特征要求：{distinctTraits.map((t) => `<${t}>`).join(' + ')}
                  {!traitsConstraintValid && (distinctTraitsError ? ` (${distinctTraitsError})` : ' (未满足)')}
                </span>
              )}
              {uniqueNames && (
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    uniqueNamesValid
                      ? 'border-hairline-primary text-fg-secondary bg-surface'
                      : 'border-vermilion-border text-vermilion-ink bg-vermilion-soft'
                  }`}
                >
                  不可同名
                </span>
              )}
              {uniqueCardNumbers && (
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    uniqueCardNumbersValid
                      ? 'border-hairline-primary text-fg-secondary bg-surface'
                      : 'border-vermilion-border text-vermilion-ink bg-vermilion-soft'
                  }`}
                >
                  不可同编号
                </span>
              )}
              {distinctAttributes && (
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    distinctAttributesValid
                      ? 'border-hairline-primary text-fg-secondary bg-surface'
                      : 'border-vermilion-border text-vermilion-ink bg-vermilion-soft'
                  }`}
                >
                  不同属性
                </span>
              )}
            </div>
          )}

          {isCardGalleryMode ? (
            <div className="flex flex-col shrink-0 justify-between gap-1.5">
              <div className="flex items-center justify-between text-caption text-fg-muted px-1 flex-shrink-0">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-cobalt-ink" />
                  <span>{isMulti ? '按顺序点击卡牌完成选取（点击顺序即排列顺序）' : '点击卡牌完成选取'}</span>
                </span>
                <span className="font-num tabular-nums">
                  {hasEligibleCards ? (
                    <span className="text-cobalt-ink font-bold">
                      {selectedIds.length} / {maxAllowed} 已选
                      {minRequired < choice.minSelections && (
                        <span className="ml-1 text-amber-ink font-sans font-normal">
                          (可用目标不足，选满 {minRequired} 张即可)
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="text-amber-ink font-semibold font-sans">未检出符合条件的目标</span>
                  )}
                </span>
              </div>

              <div className="orbit-choice-track flex flex-row items-center justify-start gap-3 w-full overflow-x-auto overflow-y-hidden px-3 pt-3 pb-2 rounded-panel bg-sunken">
                {choice.options.map((opt) => {
                  const selectedIdx = selectedIds.indexOf(opt.id);
                  const isSelected = selectedIdx >= 0;
                  const meta = optionMetaMap.get(opt.id);
                  const blockReason = getOptionBlockReason(opt.id);
                  return (
                    <RevealedCardItem
                      key={opt.id}
                      option={opt}
                      isSelected={isSelected}
                      selectionOrder={isMulti && isSelected ? selectedIdx + 1 : undefined}
                      cardWidth={cardWidth}
                      cardHeight={cardHeight}
                      resolvedCost={meta?.cost}
                      blockReason={blockReason}
                      onSelect={() => handleToggle(opt.id)}
                      onDoubleClick={() => {
                        if (!isMulti && !blockReason && (opt.payload as CardPayload | undefined)?.eligible !== false) {
                          onConfirm([opt.id]);
                        }
                      }}
                      onHover={() => setHoveredOptionId(opt.id)}
                    />
                  );
                })}
              </div>

              {previewDef && (
                <div className="px-3 py-2 rounded-panel border border-hairline-subtle bg-sunken text-hud flex-shrink-0 max-h-24 overflow-y-auto">
                  <div className="font-semibold text-cobalt-ink mb-0.5">
                    {previewDef.name} ({previewDef.cardNumber}) · {previewDef.cost}费
                  </div>
                  <CardRulesText text={previewDef.rulesText} />
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2 shrink-0">
              <div className="text-hud text-fg-muted flex justify-between font-num">
                <span>请选择选项 ({selectedIds.length} / 最多 {choice.maxSelections})</span>
                {choice.minSelections === 0 && <span className="font-sans">可跳过</span>}
              </div>

              {choice.options.map((opt) => {
                const selectedIdx = selectedIds.indexOf(opt.id);
                const isSelected = selectedIdx >= 0;
                const payload = opt.payload as CardPayload | undefined;
                const meta = optionMetaMap.get(opt.id);
                const isOptEligible = payload?.eligible !== false;
                const blockReason = getOptionBlockReason(opt.id);
                const disabledReason = !isOptEligible
                  ? meta?.baseIneligibleReason || payload?.ineligibleReason || payload?.reason || '不可选'
                  : blockReason;
                const isRowDisabled = !isOptEligible || Boolean(blockReason);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isRowDisabled}
                    onClick={() => handleToggle(opt.id)}
                    onDoubleClick={() => {
                      if (!isMulti && !isRowDisabled) {
                        onConfirm([opt.id]);
                      }
                    }}
                    onMouseEnter={() => setHoveredOptionId(opt.id)}
                    className={`w-full p-2.5 rounded-panel border text-left transition-colors duration-fast flex items-center justify-between gap-3 text-caption ${
                      isRowDisabled
                        ? 'border-hairline-subtle bg-sunken text-fg-disabled opacity-50 cursor-not-allowed'
                        : isSelected
                        ? 'border-cobalt bg-cobalt-soft text-fg shadow-ceramic cursor-pointer'
                        : 'border-hairline-primary bg-surface-2 text-fg-secondary hover:border-cobalt-border hover:bg-surface cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-5 h-5 shrink-0 ${
                          isMulti ? 'rounded-xs' : 'rounded-full'
                        } border flex items-center justify-center font-num text-hud font-bold transition-colors ${
                          isSelected
                            ? 'border-cobalt bg-cobalt text-fg-on-accent'
                            : 'border-hairline-strong bg-surface'
                        }`}
                      >
                        {isSelected ? (
                          isMulti ? (
                            selectedIdx + 1
                          ) : (
                            <Check className="w-3 h-3 stroke-2" />
                          )
                        ) : null}
                      </div>
                      {choice.effectType === 'CHOOSE_TRIGGER_ORDER' && payload?.cardNumber && (
                        <span className="px-1.5 py-px rounded-xs bg-surface border border-hairline-primary text-hud font-num text-cobalt-ink shrink-0">
                          {payload.cardNumber}
                        </span>
                      )}
                      <span className="font-medium break-words">{opt.label}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {disabledReason && (
                        <span className="px-1.5 py-px rounded-xs bg-vermilion-soft border border-vermilion-border text-hud text-vermilion-ink">
                          {disabledReason}
                        </span>
                      )}
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 transition-transform duration-fast ${
                          isSelected ? 'text-cobalt-ink rotate-90' : 'text-fg-disabled'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

        </div>
        {/* 选择列表可以滚动，确认按钮始终固定在弹窗底部。 */}
        <div className="orbit-decision-footer flex items-center gap-2 justify-between border-t border-hairline-subtle shrink-0 bg-surface-2">
          <div role="status" className="min-w-0">
            <div className="text-caption text-fg-secondary flex items-center gap-1.5 truncate">
              {isCardGalleryMode && (
                <>
                  <Info className="w-3.5 h-3.5 text-cobalt-ink flex-shrink-0" />
                  {selectedIds.length > 0 ? (
                    <span className="truncate">
                      已选择：<strong className="text-fg">{selectedCardsNames}</strong>
                    </span>
                  ) : hasEligibleCards ? (
                    <span className="text-fg-muted">请点击高亮卡牌选取</span>
                  ) : (
                    <span className="text-amber-ink">无符合条件的目标卡牌，点击确认继续</span>
                  )}
                </>
              )}
            </div>

          </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {isMulti && selectedIds.length > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setSelectedIds(selectedIds.slice(0, -1))}>
                  撤销上项
                </Button>
              )}
              {choice.minSelections === 0 && onCancel && (
                <Button variant="secondary" size="sm" onClick={() => onConfirm([])}>
                  放弃 / 跳过
                </Button>
              )}

              <Button
                variant="cobalt"
                size="sm"
                disabled={!isValid}
                onClick={() => onConfirm(selectedIds)}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {choice.effectType === 'CHOOSE_TRIGGER_ORDER'
                    ? '优先发动所选能力'
                    : choice.effectType === 'OPPONENT_CONFIRM_REVEAL'
                    ? '已阅确认'
                    : choice.effectType === 'ST01_002_INSPECT_ORB'
                    ? (choice.metadata as any)?.hasOrb
                      ? '确认 · 选择角色'
                      : '确认 · 送入墓地'
                    : choice.effectType === 'INSPECT_REVEALED_CARDS'
                    ? '已阅确认'
                    : isCardGalleryMode
                    ? hasEligibleCards
                      ? `确认选择 (${selectedIds.length}/${maxAllowed})`
                      : '确认继续'
                    : '确认执行'}
                </span>
              </Button>
            </div>
        </div>
      </div>
    </div>
  );
}
