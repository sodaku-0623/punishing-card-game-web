'use client';

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useRouteId } from '@/lib/route-id';
import { getTimingStatus } from '@/lib/timing';
import { useGameStore } from '@/stores/game-store';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/theme-context';
import { getSocketUserId } from '@/lib/socket';
import { useGameSocket } from '@/hooks/useGameSocket';
import { useGameHotkeys, type UseGameHotkeysContext } from '@/hooks/useGameHotkeys';
import { ErosionBar } from '@/components/game/ErosionBar';
import { BattlefieldArenaView, AttackAnimInfo } from '@/components/game/BattlefieldArenaView';
import { TargetingArrowOverlay } from '@/components/game/TargetingArrowOverlay';
import { PhaseBannerView } from '@/components/game/PhaseBannerView';
import { CostZoneView } from '@/components/game/CostZoneView';
import { CostZoneModal } from '@/components/game/CostZoneModal';
import { SignalOrbQueueView } from '@/components/game/SignalOrbQueueView';
import { HandTrayView } from '@/components/game/HandTrayView';
import { PrimaryActionAnchor } from '@/components/game/PrimaryActionAnchor';
import { TacticalHudSidebar } from '@/components/game/TacticalHudSidebar';
import { CardDetailModal } from '@/components/game/CardDetailModal';
import { CardContextMenu } from '@/components/game/CardContextMenu';
import { CardHoverTooltip } from '@/components/game/CardHoverTooltip';
import { KeyboardShortcutsModal } from '@/components/game/KeyboardShortcutsModal';
import { PendingChoiceModal } from '@/components/game/PendingChoiceModal';
import { MulliganModal } from '@/components/game/MulliganModal';
import { GraveyardModal } from '@/components/game/GraveyardModal';
import { AssistModal } from '@/components/game/AssistModal';
import { AscensionModal } from '@/components/game/AscensionModal';
import { UnderneathCardsModal } from '@/components/game/UnderneathCardsModal';
import { TurnFlowView } from '@/components/game/TurnFlowView';
import { RuleGuideModal } from '@/components/game/RuleGuideModal';
import { CostPaymentModal } from '@/components/game/CostPaymentModal';
import { ReportRuleIssueModal } from '@/components/game/ReportRuleIssueModal';
import { LandscapePromptOverlay } from '@/components/game/LandscapePromptOverlay';
import { Button, Dialog, ThemeToggle } from '@/components/ui';
import { resolvePrimaryAction, type ActiveDragIntent } from '@/lib/action-prompt';
import { findCardByNumberOrId } from '@/lib/cards-data';
import {
  isBattlefieldSlotEmpty,
  getSlotOccupancy,
  isSlotEffectiveRoleCard,
  canPlayAssistOnSlot,
  getUsableNonTacticsInstants,
  canRolePerformAssist,
  getAssistPartnerCandidates,
  getCardActivatedAbilityOptions,
  getZoneActivatedAbilityCardMap,
  getNonHandPlayAction,
  getAscensionPlan,
  getAttackerCapabilities,
  isLegalRoleAttackTarget,
  canRoleBlockAttacker,
  getCardEffectiveCost,
  getCardEffectiveCostInfo,
  getAssistActionCostAmount,
  isOpponentBP03080Active,
  type ActivatedAbilityOption,
  type AscensionPlan,
  type AssistPartnerOption,
  type NonHandPlayAction,
} from '@/lib/battle-actions';
import { sfx } from '@/lib/audio';
import {
  BattlefieldSlot,
  CardInstance,
  CardType,
  GameAction,
  PlayerState,
} from '@zhanshuang/shared';
import {
  Swords,
  Clock,
  RefreshCw,
  LogOut,
  AlertCircle,
  Trophy,
  Layers,
  Zap,
  Volume2,
  VolumeX,
  Keyboard as KeyboardIcon,
  PanelRightOpen,
  ArrowUpRight,
  BookOpen,
  Play,
  Coins,
  Bug,
} from 'lucide-react';

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_CARD_ARRAY: CardInstance[] = [];
const EMPTY_SLOT_ARRAY: BattlefieldSlot[] = [];
const EMPTY_ABILITY_OPTIONS: ActivatedAbilityOption[] = [];
const EMPTY_ASSIST_CANDIDATES: AssistPartnerOption[] = [];

const DEFAULT_PLAYER_STATE: Pick<
  PlayerState,
  'erosionCount' | 'availableOpenCostCount' | 'totalCostCount' | 'hiddenCostCount'
> & { hasMulliganed?: boolean } = {
  erosionCount: 0,
  availableOpenCostCount: 2,
  totalCostCount: 2,
  hiddenCostCount: 0,
};

export default function GameTabletopPage() {
  const router = useRouter();
  // 真实对局 ID (已解码；静态导出部署时从地址栏读取，见 src/lib/route-id.tsx)
  const gameId = useRouteId();
  const { user, isLoading: authLoading = false } = useAuth();
  const { toggleTheme } = useTheme();
  const userId = user?.id ?? null;
  const userDisplayName = user?.nickname || user?.username || null;

  const gameState = useGameStore((s) => s.gameState);
  const myUserId = useGameStore((s) => s.myUserId);
  const selectedHandCardId = useGameStore((s) => s.selectedHandCardId);
  const selectedOrbIds = useGameStore((s) => s.selectedOrbIds);
  const pendingChoice = useGameStore((s) => s.pendingChoice);
  const combatLogs = useGameStore((s) => s.combatLogs);
  const lastError = useGameStore((s) => s.lastError);
  const gameOverResult = useGameStore((s) => s.gameOverResult);
  const setMyUserId = useGameStore((s) => s.setMyUserId);
  const setSelectedHandCard = useGameStore((s) => s.setSelectedHandCard);
  const toggleOrbSelection = useGameStore((s) => s.toggleOrbSelection);
  const clearOrbSelection = useGameStore((s) => s.clearOrbSelection);
  const manualCostSelection = useGameStore((s) => s.manualCostSelection);
  const selectedCostCardIds = useGameStore((s) => s.selectedCostCardIds);
  const setManualCostSelection = useGameStore((s) => s.setManualCostSelection);
  const toggleCostCardSelection = useGameStore((s) => s.toggleCostCardSelection);
  const clearCostCardSelection = useGameStore((s) => s.clearCostCardSelection);
  const setPendingChoice = useGameStore((s) => s.setPendingChoice);

  // 当前鼠标悬停的卡牌
  const [hoveredCard, setHoveredCard] = useState<CardInstance | null>(null);
  // 费用区堆叠卡牌悬停状态（即使右侧 HUD 打开也在指针旁立即展示浮窗）
  const [hoveredCostCard, setHoveredCostCard] = useState<{
    card: CardInstance;
    point: { x: number; y: number };
  } | null>(null);
  // 当前固定选中的卡牌
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  // 是否打开长按/放大查看大图弹窗
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  // 是否打开快捷键帮助弹窗
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  // 是否打开官方规则手册/新手指南弹窗
  const [isRuleGuideModalOpen, setIsRuleGuideModalOpen] = useState(false);
  // 是否打开「报告规则问题」诊断导出弹窗
  const [isReportIssueModalOpen, setIsReportIssueModalOpen] = useState(false);
  // 2.5 手选费用支付待确认状态
  const [pendingCostPayment, setPendingCostPayment] = useState<{
    action: GameAction;
    actionSummary: string;
    requiredCost: number;
    hasOptionalDiscount?: boolean;
    optionalDiscountLabel?: string;
    afterSuccessCleanup?: 'HAND' | 'FIELD' | 'BOTH' | 'NONE';
  } | null>(null);
  // 墓地检视弹窗控制（实时从 gameState 派生，避免操作后快照陈旧）
  const [graveyardOwner, setGraveyardOwner] = useState<'MY' | 'OPPONENT' | null>(null);
  // 下方牌检视弹窗宿主卡牌 ID
  const [underneathHostCardId, setUnderneathHostCardId] = useState<string | null>(null);
  // 统一升变确认弹窗状态
  const [ascensionModalState, setAscensionModalState] = useState<{
    card: CardInstance;
    initialTargetCardId?: string | null;
    initialSlotIndex?: number | null;
  } | null>(null);
  // 当前战场选中的角色/独立装备卡 (点击后展开操作按钮或目标高亮)
  const [selectedBattlefieldCardId, setSelectedBattlefieldCardId] = useState<string | null>(null);
  // 8.13 协战弹窗宿主角色 ID
  const [assistHostCardId, setAssistHostCardId] = useState<string | null>(null);
  // 右键上下文菜单状态
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    card: CardInstance;
  } | null>(null);
  // 右侧战术终端 HUD 折叠状态 (宽屏 >=1360px 默认展开，中窄屏默认收起为抽屉)
  const [isHudOpen, setIsHudOpen] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);
  const [activeDragIntent, setActiveDragIntent] = useState<ActiveDragIntent | null>(null);
  const [isSurrenderDialogOpen, setIsSurrenderDialogOpen] = useState(false);
  // 双方费用区卡牌全息检视弹窗控制 (明费公开透明，暗费保密)
  const [costModalState, setCostModalState] = useState<{
    isOpen: boolean;
    isOpponent: boolean;
  }>({
    isOpen: false,
    isOpponent: false,
  });

  // 音效静音状态
  const [isMuted, setIsMuted] = useState(false);

  // 攻击冲锋与碰撞闪光动画状态 (YGOPro 风格)
  const [attackAnim, setAttackAnim] = useState<AttackAnimInfo | null>(null);
  const attackAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attackClashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCombatKeyRef = useRef<string | null>(null);

  const resetLocalUiState = useCallback(() => {
    setSelectedBattlefieldCardId(null);
    setHoveredCard(null);
    setHoveredCostCard(null);
    setInspectedCard(null);
    setIsDetailModalOpen(false);
    setGraveyardOwner(null);
    setUnderneathHostCardId(null);
    setAscensionModalState(null);
    setAssistHostCardId(null);
    setContextMenu(null);
    setCostModalState({ isOpen: false, isOpponent: false });
    setPendingCostPayment(null);
    setIsReportIssueModalOpen(false);
    setActiveDragIntent(null);
    setIsSurrenderDialogOpen(false);
  }, []);

  const {
    socketConnected,
    isOpponentDisconnected,
    handleExitGame,
    sendAction,
    sendChoice,
  } = useGameSocket({
    gameId,
    userId,
    userDisplayName,
    authLoading,
    onSessionReset: resetLocalUiState,
  });

  const triggerAttackAnimation = useCallback(
    (
      attackerCardId: string,
      targetCardId?: string,
      targetType: 'PLAYER' | 'CHARACTER' = 'CHARACTER',
      direction: 'UP' | 'DOWN' = 'UP'
    ) => {
      if (attackAnimTimerRef.current) clearTimeout(attackAnimTimerRef.current);
      if (attackClashTimerRef.current) clearTimeout(attackClashTimerRef.current);

      sfx.playAttack();

      // 1. 发起冲锋
      setAttackAnim({
        attackerCardId,
        targetCardId,
        targetType,
        direction,
        isClashing: false,
      });

      // 2. 冲锋到达碰撞点 (300ms) 触发爆破耀斑与目标震颤
      attackClashTimerRef.current = setTimeout(() => {
        setAttackAnim((prev) => (prev ? { ...prev, isClashing: true } : null));
      }, 300);

      // 3. 归位并清理
      attackAnimTimerRef.current = setTimeout(() => {
        setAttackAnim(null);
      }, 700);
    },
    []
  );

  useEffect(() => {
    setIsMuted(sfx.getMuted());
    if (typeof window !== 'undefined') {
      const checkViewport = () => {
        setIsDesktopViewport(window.innerWidth >= 1280);
      };
      checkViewport();
      if (window.innerWidth >= 1360) {
        setIsHudOpen(true);
      }
      window.addEventListener('resize', checkViewport);
      return () => window.removeEventListener('resize', checkViewport);
    }
    return undefined;
  }, []);

  const toggleSound = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      sfx.setMuted(next);
      return next;
    });
  }, []);

  // 稳定解析玩家角色与阵营（全部派生计算与回调均置于早期 return 之前，严格遵守 Hooks 规则）
  const effectiveUserId = userId || getSocketUserId();
  const playerIds = useMemo(
    () => (gameState ? Object.keys(gameState.players) : EMPTY_STRING_ARRAY),
    [gameState]
  );
  const myHandCards = useMemo(
    () => gameState?.myHandCards || EMPTY_CARD_ARRAY,
    [gameState?.myHandCards]
  );
  const deducedFromHand = myHandCards.length > 0 ? myHandCards[0].controllerPlayerId : undefined;

  const resolvedMyUserId = useMemo(() => {
    if (!gameState) return effectiveUserId;
    if (gameState.players[effectiveUserId]) return effectiveUserId;
    if (myUserId && gameState.players[myUserId]) return myUserId;
    if (deducedFromHand && gameState.players[deducedFromHand]) return deducedFromHand;
    return playerIds[0] || effectiveUserId || 'player_1';
  }, [gameState, effectiveUserId, myUserId, deducedFromHand, playerIds]);

  const opponentUserId = useMemo(() => {
    if (!gameState) return '';
    const other = playerIds.find((id) => id !== resolvedMyUserId);
    return other || playerIds.find((id) => id !== effectiveUserId) || '';
  }, [gameState, playerIds, resolvedMyUserId, effectiveUserId]);

  const isMyTurn = gameState ? gameState.activePlayerId === resolvedMyUserId : false;

  const myPlayerState = useMemo(
    () => gameState?.players?.[resolvedMyUserId] || DEFAULT_PLAYER_STATE,
    [gameState?.players, resolvedMyUserId]
  );
  const opponentPlayerState = useMemo(
    () => gameState?.players?.[opponentUserId] || DEFAULT_PLAYER_STATE,
    [gameState?.players, opponentUserId]
  );

  const mySlots = useMemo(
    () => gameState?.battlefields?.[resolvedMyUserId] || EMPTY_SLOT_ARRAY,
    [gameState?.battlefields, resolvedMyUserId]
  );
  const opponentSlots = useMemo(
    () => gameState?.battlefields?.[opponentUserId] || EMPTY_SLOT_ARRAY,
    [gameState?.battlefields, opponentUserId]
  );

  // 单次遍历 publicCards 派生双方费用区、信号球区与墓地列表
  const {
    myCostCards,
    opponentCostCards,
    myOrbs,
    opponentOrbs,
    myGraveyardCards,
    opponentGraveyardCards,
  } = useMemo(() => {
    const myCost: CardInstance[] = [];
    const oppCost: CardInstance[] = [];
    const myOrbList: CardInstance[] = [];
    const oppOrbList: CardInstance[] = [];
    const myGy: CardInstance[] = [];
    const oppGy: CardInstance[] = [];
    const publicCards = gameState?.publicCards;
    if (publicCards) {
      for (const card of Object.values(publicCards)) {
        const owner = card.controllerPlayerId;
        if (owner === resolvedMyUserId) {
          if (card.zone === 'COST') myCost.push(card);
          else if (card.zone === 'SIGNAL_ORB') myOrbList.push(card);
          else if (card.zone === 'GRAVEYARD') myGy.push(card);
        } else if (opponentUserId && owner === opponentUserId) {
          if (card.zone === 'COST') oppCost.push(card);
          else if (card.zone === 'SIGNAL_ORB') oppOrbList.push(card);
          else if (card.zone === 'GRAVEYARD') oppGy.push(card);
        }
      }
    }
    return {
      myCostCards: myCost,
      opponentCostCards: oppCost,
      myOrbs: myOrbList,
      opponentOrbs: oppOrbList,
      myGraveyardCards: myGy,
      opponentGraveyardCards: oppGy,
    };
  }, [gameState?.publicCards, resolvedMyUserId, opponentUserId]);

  // 当前时机下己方可执行的操作 (瞬时轮流 / 阻挡宣言 / 主要阶段行动)
  const timing = useMemo(
    () => (gameState ? getTimingStatus(gameState, resolvedMyUserId) : null),
    [gameState, resolvedMyUserId]
  );

  // 当前优先权瞬时窗口内可用的 10.8 非战术【瞬时】卡牌 (明费 / 露娜下方 / 手牌)
  const usableNonTacticsInstants = useMemo(
    () => (gameState ? getUsableNonTacticsInstants(gameState, resolvedMyUserId) : []),
    [gameState, resolvedMyUserId]
  );
  const usableInstantCardIds = useMemo(
    () => new Set(usableNonTacticsInstants.map((item) => item.card.instanceId)),
    [usableNonTacticsInstants]
  );

  // 全区域【起】动能力映射（手牌 / 战场 / 下方 / 墓地 / 明费 / 正面信号球）
  const zoneAbilityMap = useMemo(
    () => (gameState ? getZoneActivatedAbilityCardMap(gameState, resolvedMyUserId) : {}),
    [gameState, resolvedMyUserId]
  );

  // 墓地非手牌区出牌映射（BP02-026 墓地升变 / BP02-036 墓地使用战术）
  const graveyardNonHandActions = useMemo(() => {
    const map: Record<string, NonHandPlayAction> = {};
    if (!gameState) return map;
    for (const card of myGraveyardCards) {
      const act = getNonHandPlayAction(gameState, resolvedMyUserId, card);
      if (act) map[card.instanceId] = act;
    }
    return map;
  }, [gameState, resolvedMyUserId, myGraveyardCards]);

  // 当前打开的升变弹窗的实时升变计划
  const activeAscensionPlan = useMemo(() => {
    if (!gameState || !ascensionModalState) return null;
    const freshCard =
      myHandCards.find((c) => c.instanceId === ascensionModalState.card.instanceId) ??
      gameState.publicCards?.[ascensionModalState.card.instanceId] ??
      ascensionModalState.card;
    return getAscensionPlan(gameState, resolvedMyUserId, freshCard);
  }, [gameState, myHandCards, resolvedMyUserId, ascensionModalState]);

  const selectedHandCard = useMemo(
    () =>
      selectedHandCardId
        ? myHandCards.find((c) => c.instanceId === selectedHandCardId)
        : undefined,
    [myHandCards, selectedHandCardId]
  );

  // 当前选中手牌的升变计划与手牌【起】列表
  const selectedHandAscensionPlan = useMemo(() => {
    if (!gameState || !selectedHandCard) return null;
    return getAscensionPlan(gameState, resolvedMyUserId, selectedHandCard);
  }, [gameState, resolvedMyUserId, selectedHandCard]);

  const selectedHandActivateOptions = useMemo(() => {
    if (!gameState || !selectedHandCard) return EMPTY_ABILITY_OPTIONS;
    const opts = getCardActivatedAbilityOptions(gameState, resolvedMyUserId, selectedHandCard, 'HAND');
    return opts.length > 0 ? opts : EMPTY_ABILITY_OPTIONS;
  }, [gameState, resolvedMyUserId, selectedHandCard]);

  // 攻击者能力与合法目标状态 (7.2.1，兼容 PR-041 变身角色与【突进】/【速攻】)
  const selectedAttackerCard = useMemo(() => {
    if (!selectedBattlefieldCardId || !gameState || !isMyTurn || gameState.phase !== 'MAIN_PHASE') {
      return undefined;
    }
    if (
      !mySlots.some((s) =>
        isSlotEffectiveRoleCard(s, gameState.publicCards, selectedBattlefieldCardId)
      )
    ) {
      return undefined;
    }
    return gameState.publicCards?.[selectedBattlefieldCardId];
  }, [selectedBattlefieldCardId, gameState, isMyTurn, mySlots]);

  const selectedAttackerCaps = useMemo(
    () =>
      selectedAttackerCard && gameState
        ? getAttackerCapabilities(gameState, resolvedMyUserId, selectedAttackerCard)
        : { canAttack: false, canAttackPlayer: false, canAttackCharacter: false },
    [selectedAttackerCard, gameState, resolvedMyUserId]
  );

  const isAttackTargeting = selectedAttackerCaps.canAttack;

  const isStandaloneEquipTargeting = useMemo(
    () =>
      Boolean(
        selectedBattlefieldCardId &&
          isMyTurn &&
          gameState?.phase === 'MAIN_PHASE' &&
          !gameState.currentCombat &&
          mySlots.some((s) => s.standaloneEquipmentId === selectedBattlefieldCardId)
      ),
    [selectedBattlefieldCardId, isMyTurn, gameState?.phase, gameState?.currentCombat, mySlots]
  );

  const targetingMode: 'NONE' | 'ATTACK' | 'EQUIP' = isAttackTargeting
    ? 'ATTACK'
    : isStandaloneEquipTargeting
      ? 'EQUIP'
      : 'NONE';

  // BP03-080 暗费优先规则判定 (我方回合且对方战场存在未失能的 BP03-080)
  const mustPayHiddenFirst = useMemo(
    () => (gameState ? isOpponentBP03080Active(gameState, resolvedMyUserId) : false),
    [gameState, resolvedMyUserId]
  );

  const activePendingChoice = gameState?.currentPendingChoice || pendingChoice;
  const hasBlockingOverlay = useMemo(() => {
    const isMulliganOpen = Boolean(
      gameState &&
        gameState.phase === 'MULLIGAN_PHASE' &&
        !Boolean(gameState.players?.[resolvedMyUserId]?.hasMulliganed)
    );
    const isPendingChoiceOpen = Boolean(
      activePendingChoice && activePendingChoice.playerId === resolvedMyUserId
    );
    return Boolean(
      isMulliganOpen ||
        isPendingChoiceOpen ||
        ascensionModalState ||
        underneathHostCardId ||
        graveyardOwner !== null ||
        costModalState.isOpen ||
        pendingCostPayment ||
        assistHostCardId ||
        isShortcutsModalOpen ||
        isDetailModalOpen ||
        isRuleGuideModalOpen ||
        isReportIssueModalOpen ||
        isSurrenderDialogOpen ||
        contextMenu ||
        gameOverResult
    );
  }, [
    gameState,
    resolvedMyUserId,
    activePendingChoice,
    ascensionModalState,
    underneathHostCardId,
    graveyardOwner,
    costModalState.isOpen,
    pendingCostPayment,
    assistHostCardId,
    isShortcutsModalOpen,
    isDetailModalOpen,
    isRuleGuideModalOpen,
    isReportIssueModalOpen,
    isSurrenderDialogOpen,
    contextMenu,
    gameOverResult,
  ]);

  // 当前浮动卡牌预览以 hoveredCard 优先，其次为 inspectedCard，并实时从最新状态直接查表派生
  const activePreviewCard = hoveredCard || inspectedCard;
  const freshInspectedCard = useMemo(() => {
    if (!inspectedCard || !gameState) return inspectedCard;
    return (
      gameState.publicCards?.[inspectedCard.instanceId] ??
      myHandCards.find((c) => c.instanceId === inspectedCard.instanceId) ??
      inspectedCard
    );
  }, [inspectedCard, gameState, myHandCards]);

  const freshSidebarCard = useMemo(() => {
    if (!activePreviewCard || !gameState) return activePreviewCard;
    return (
      gameState.publicCards?.[activePreviewCard.instanceId] ??
      myHandCards.find((c) => c.instanceId === activePreviewCard.instanceId) ??
      activePreviewCard
    );
  }, [activePreviewCard, gameState, myHandCards]);

  const freshDetailCard = useMemo(() => {
    const base = inspectedCard || activePreviewCard;
    if (!base || !gameState) return base;
    return (
      gameState.publicCards?.[base.instanceId] ??
      myHandCards.find((c) => c.instanceId === base.instanceId) ??
      base
    );
  }, [inspectedCard, activePreviewCard, gameState, myHandCards]);

  const underneathHost = useMemo(
    () =>
      underneathHostCardId && gameState
        ? gameState.publicCards?.[underneathHostCardId] ?? null
        : null,
    [underneathHostCardId, gameState]
  );

  const assistHost = useMemo(
    () =>
      assistHostCardId && gameState
        ? gameState.publicCards?.[assistHostCardId] ?? null
        : null,
    [assistHostCardId, gameState]
  );

  const assistCandidates = useMemo(
    () =>
      assistHost && gameState
        ? getAssistPartnerCandidates(gameState, resolvedMyUserId, assistHost)
        : EMPTY_ASSIST_CANDIDATES,
    [assistHost, gameState, resolvedMyUserId]
  );

  // 通过 Ref 保存高频变动状态，使传递给 React.memo 子组件的回调引用保持稳定
  const latestRef = useRef({
    gameState,
    resolvedMyUserId,
    mySlots,
    myHandCards,
    selectedHandCardId,
    selectedBattlefieldCardId,
    selectedAttackerCard,
    isMyTurn,
    timing,
    usableNonTacticsInstants,
    usableInstantCardIds,
    activePendingChoice,
    ascensionModalState,
    manualCostSelection,
  });
  latestRef.current = {
    gameState,
    resolvedMyUserId,
    mySlots,
    myHandCards,
    selectedHandCardId,
    selectedBattlefieldCardId,
    selectedAttackerCard,
    isMyTurn,
    timing,
    usableNonTacticsInstants,
    usableInstantCardIds,
    activePendingChoice,
    ascensionModalState,
    manualCostSelection,
  };

  useEffect(() => {
    if (resolvedMyUserId && myUserId !== resolvedMyUserId) {
      setMyUserId(resolvedMyUserId);
    }
  }, [resolvedMyUserId, myUserId, setMyUserId]);

  // 监听敌方或网络端发起交战并触发对应方向的冲锋攻击动画 (遵守 Rules of Hooks，必须置于条件返回之前)
  useEffect(() => {
    if (gameState?.currentCombat) {
      const combat = gameState.currentCombat;
      const combatKey = `${combat.attackerCardId}-${combat.targetCardId || combat.targetType}-${gameState.turnNumber}-${gameState.phase}`;
      if (lastCombatKeyRef.current !== combatKey) {
        lastCombatKeyRef.current = combatKey;
        const attacker = gameState.publicCards?.[combat.attackerCardId];
        if (attacker) {
          const isMyAttacker = attacker.controllerPlayerId === resolvedMyUserId;
          triggerAttackAnimation(
            combat.attackerCardId,
            combat.targetCardId,
            combat.targetType,
            isMyAttacker ? 'UP' : 'DOWN'
          );
        }
      }
    } else {
      lastCombatKeyRef.current = null;
    }
  }, [
    gameState?.currentCombat,
    gameState?.turnNumber,
    gameState?.phase,
    gameState?.publicCards,
    resolvedMyUserId,
    triggerAttackAnimation,
  ]);

  // 组件卸载时安全清理所有动画定时器
  useEffect(() => {
    return () => {
      if (attackAnimTimerRef.current) clearTimeout(attackAnimTimerRef.current);
      if (attackClashTimerRef.current) clearTimeout(attackClashTimerRef.current);
    };
  }, []);

  const handleHoverCostCard = useCallback(
    (card: CardInstance | null, point?: { x: number; y: number }) => {
      if (!card) {
        setHoveredCostCard(null);
        return;
      }
      setHoveredCostCard({
        card,
        point: point ?? { x: 240, y: 600 },
      });
    },
    []
  );

  const openCostModal = useCallback((isOpponent: boolean) => {
    sfx.playClick();
    setHoveredCostCard(null);
    setCostModalState({ isOpen: true, isOpponent });
  }, []);

  const handleOpenMyCostModal = useCallback(() => {
    openCostModal(false);
  }, [openCostModal]);

  const handleOpenOpponentCostModal = useCallback(() => {
    openCostModal(true);
  }, [openCostModal]);

  const handleCloseCostModal = useCallback(() => {
    setCostModalState({ isOpen: false, isOpponent: false });
  }, []);

  // 时点让渡 / 阶段推进 / 放弃阻挡
  const handlePassTiming = useCallback(() => {
    const { gameState: curState, timing: curTiming, resolvedMyUserId: curMyId } = latestRef.current;
    if (!curState || !curTiming?.canPass) return;
    sfx.playPhaseChange();
    if (curTiming.canDeclareBlock) {
      // 7.3.1.c 放弃阻挡
      sendAction({
        type: 'DECLARE_BLOCK',
        playerId: curMyId,
        blockerCardId: undefined,
      });
    } else {
      // 不使用【瞬时】(7.3.1.b / 6.5.1.a) 或结束主要阶段 (6.4.1.c)
      sendAction({
        type: 'PASS_ACTION_TIMING',
        playerId: curMyId,
      });
    }
  }, [sendAction]);

  // 充能为明费 (6.3.1.c)
  const handleChargeCostFromHand = useCallback(
    (cardId?: string) => {
      const { selectedHandCardId: curHandId, resolvedMyUserId: curMyId } = latestRef.current;
      const targetCardId = cardId || curHandId;
      sfx.playCardPlay();
      sendAction({
        type: 'CHARGE_COST_FROM_HAND',
        playerId: curMyId,
        cardInstanceId: targetCardId ?? undefined,
      });
      setSelectedHandCard(null);
    },
    [sendAction, setSelectedHandCard]
  );

  // 长按任意卡牌检视大图
  const handleCardLongPress = useCallback((card: CardInstance) => {
    if (!card) return;
    setInspectedCard(card);
    setIsDetailModalOpen(true);
  }, []);

  // 打开墓地弹窗（记录所属方，从最新 gameState 实时派生列表）
  const openGraveyardModal = useCallback((_cards: CardInstance[], title: string) => {
    setGraveyardOwner(title.includes('敌方') ? 'OPPONENT' : 'MY');
  }, []);

  const handleCloseGraveyard = useCallback(() => {
    setGraveyardOwner(null);
  }, []);

  const handleSelectGraveyardCard = useCallback((card: CardInstance) => {
    setInspectedCard(card);
    setGraveyardOwner(null);
  }, []);

  const applyPaidCleanup = useCallback(
    (cleanup?: 'HAND' | 'FIELD' | 'BOTH' | 'NONE') => {
      if (cleanup === 'HAND' || cleanup === 'BOTH') setSelectedHandCard(null);
      if (cleanup === 'FIELD' || cleanup === 'BOTH') setSelectedBattlefieldCardId(null);
    },
    [setSelectedHandCard]
  );

  // 2.5 统一费用派发：若开启手选费用且所需费用 > 0，则打开 CostPaymentModal，否则直接派发
  const submitPaidActionOrPrompt = useCallback(
    (
      action: GameAction,
      meta: {
        actionSummary: string;
        requiredCost: number;
        hasOptionalDiscount?: boolean;
        optionalDiscountLabel?: string;
        cleanup?: 'HAND' | 'FIELD' | 'BOTH' | 'NONE';
      }
    ) => {
      const { manualCostSelection: isManual } = latestRef.current;
      if (isManual && meta.requiredCost > 0) {
        sfx.playClick();
        setPendingCostPayment({
          action,
          actionSummary: meta.actionSummary,
          requiredCost: meta.requiredCost,
          hasOptionalDiscount: meta.hasOptionalDiscount,
          optionalDiscountLabel: meta.optionalDiscountLabel,
          afterSuccessCleanup: meta.cleanup ?? 'NONE',
        });
        return;
      }
      sfx.playCardPlay();
      sendAction(action);
      applyPaidCleanup(meta.cleanup);
    },
    [sendAction, applyPaidCleanup]
  );

  // 计算 PLAY_CARD 的手选费用弹窗所需元数据
  const getPlayCardPaymentMeta = useCallback(
    (
      card: CardInstance,
      actionLabel: string,
      options?: { isAscension?: boolean; targetAscensionCards?: CardInstance[] }
    ) => {
      const { gameState: curState, resolvedMyUserId: curMyId } = latestRef.current;
      const def = findCardByNumberOrId(card.cardNumber || card.cardId);
      const name = def?.name || card.cardNumber;
      if (!curState) {
        return {
          actionSummary: `${actionLabel}《${name}》`,
          requiredCost: def?.cost ?? 0,
          hasOptionalDiscount: false,
          optionalDiscountLabel: undefined,
        };
      }
      const info = getCardEffectiveCostInfo(curState, curMyId, card, options);
      const player = curState.players?.[curMyId];
      const avail = (player?.availableOpenCostCount ?? 0) + (player?.hiddenCostCount ?? 0);
      // 若包含可选减费且玩家必须通过减费才够费用，则交由引擎先行发起减费抉择
      const requiredCost =
        info.hasOptionalDiscount && avail < info.effectiveCost ? 0 : info.effectiveCost;
      return {
        actionSummary: `${actionLabel}《${name}》`,
        requiredCost,
        hasOptionalDiscount: info.hasOptionalDiscount,
        optionalDiscountLabel: info.optionalDiscountLabel,
      };
    },
    []
  );

  const handleToggleManualCostSelection = useCallback(() => {
    sfx.playClick();
    setManualCostSelection(!latestRef.current.manualCostSelection);
  }, [setManualCostSelection]);

  const handleConfirmCostPayment = useCallback(
    (costCardInstanceIds: string[]) => {
      if (!pendingCostPayment) return;
      const actionWithCost = {
        ...pendingCostPayment.action,
        costCardInstanceIds,
      } as GameAction;
      sfx.playCardPlay();
      sendAction(actionWithCost);
      clearCostCardSelection();
      applyPaidCleanup(pendingCostPayment.afterSuccessCleanup);
      setPendingCostPayment(null);
    },
    [pendingCostPayment, sendAction, clearCostCardSelection, applyPaidCleanup]
  );

  const handleAutoPayCostPayment = useCallback(() => {
    if (!pendingCostPayment) return;
    sfx.playCardPlay();
    sendAction(pendingCostPayment.action);
    clearCostCardSelection();
    applyPaidCleanup(pendingCostPayment.afterSuccessCleanup);
    setPendingCostPayment(null);
  }, [pendingCostPayment, sendAction, clearCostCardSelection, applyPaidCleanup]);

  const handleCloseCostPaymentModal = useCallback(() => {
    setPendingCostPayment(null);
  }, []);

  // 触发指定战场目标角色的升变：若含多选 / 额外代价 / 受限阻断则打开 AscensionModal 确认，否则直接发送
  const triggerAscensionForTarget = useCallback(
    (card: CardInstance, plan: AscensionPlan, targetCardId: string) => {
      const { gameState: curState, resolvedMyUserId: curMyId } = latestRef.current;
      if (
        plan.allowMultiple ||
        plan.config.extraCost ||
        plan.extraCostCandidates.length > 0 ||
        !plan.canAscend
      ) {
        sfx.playClick();
        setAscensionModalState({ card, initialTargetCardId: targetCardId });
        return;
      }
      const targetCard = curState?.publicCards?.[targetCardId];
      const meta = getPlayCardPaymentMeta(card, '升变登场', {
        isAscension: true,
        targetAscensionCards: targetCard ? [targetCard] : undefined,
      });
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId: card.instanceId,
          isAscension: true,
          targetAscensionCardId: targetCardId,
        },
        { ...meta, cleanup: 'BOTH' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 点击卡位逻辑 (出牌或选目标)
  const handleSlotClick = useCallback(
    (slotIndex: number) => {
      const {
        gameState: curState,
        resolvedMyUserId: curMyId,
        mySlots: curSlots,
        myHandCards: curHand,
        selectedHandCardId: curHandId,
      } = latestRef.current;
      if (curState && curHandId) {
        const handCard = curHand.find((c) => c.instanceId === curHandId);
        const def = handCard ? findCardByNumberOrId(handCard.cardNumber || handCard.cardId) : null;
        const targetSlot = curSlots.find((s) => s.slotIndex === slotIndex);
        const occ = targetSlot ? getSlotOccupancy(targetSlot, curState.publicCards) : undefined;
        const existingRoleCard = occ?.kind === 'ROLE' ? occ.card : undefined;
        const ascPlan = handCard ? getAscensionPlan(curState, curMyId, handCard) : null;

        if (
          handCard &&
          existingRoleCard &&
          ascPlan?.targets.some(
            (t) => t.zone === 'BATTLEFIELD' && t.card.instanceId === existingRoleCard.instanceId
          )
        ) {
          triggerAscensionForTarget(handCard, ascPlan, existingRoleCard.instanceId);
          return;
        }

        const meta = handCard
          ? getPlayCardPaymentMeta(handCard, '使用卡牌')
          : { actionSummary: '使用卡牌', requiredCost: 0 };
        const action: GameAction =
          existingRoleCard && def?.cardType === CardType.EQUIPMENT
            ? {
                type: 'PLAY_CARD',
                playerId: curMyId,
                cardInstanceId: curHandId,
                targetEquipRoleId: existingRoleCard.instanceId,
                targetSlotIndex: slotIndex,
              }
            : {
                type: 'PLAY_CARD',
                playerId: curMyId,
                cardInstanceId: curHandId,
                targetSlotIndex: slotIndex,
              };
        submitPaidActionOrPrompt(action, { ...meta, cleanup: 'BOTH' });
        return;
      }
      setSelectedBattlefieldCardId(null);
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt, triggerAscensionForTarget]
  );

  // 拖拽卡牌到卡位
  const handleDropCardToSlot = useCallback(
    (slotIndex: number, cardInstanceId: string) => {
      const {
        gameState: curState,
        resolvedMyUserId: curMyId,
        mySlots: curSlots,
        myHandCards: curHand,
      } = latestRef.current;
      if (!curState) return;
      const handCard = curHand.find((c) => c.instanceId === cardInstanceId);
      const def = handCard ? findCardByNumberOrId(handCard.cardNumber || handCard.cardId) : null;
      const targetSlot = curSlots.find((s) => s.slotIndex === slotIndex);
      const occ = targetSlot ? getSlotOccupancy(targetSlot, curState.publicCards) : undefined;
      const existingRoleCard = occ?.kind === 'ROLE' ? occ.card : undefined;
      const ascPlan = handCard ? getAscensionPlan(curState, curMyId, handCard) : null;

      if (
        handCard &&
        existingRoleCard &&
        ascPlan?.targets.some(
          (t) => t.zone === 'BATTLEFIELD' && t.card.instanceId === existingRoleCard.instanceId
        )
      ) {
        triggerAscensionForTarget(handCard, ascPlan, existingRoleCard.instanceId);
        return;
      }

      const meta = handCard
        ? getPlayCardPaymentMeta(handCard, '使用卡牌')
        : { actionSummary: '使用卡牌', requiredCost: 0 };
      const action: GameAction =
        existingRoleCard && def?.cardType === CardType.EQUIPMENT
          ? {
              type: 'PLAY_CARD',
              playerId: curMyId,
              cardInstanceId,
              targetEquipRoleId: existingRoleCard.instanceId,
              targetSlotIndex: slotIndex,
            }
          : {
              type: 'PLAY_CARD',
              playerId: curMyId,
              cardInstanceId,
              targetSlotIndex: slotIndex,
            };
      submitPaidActionOrPrompt(action, { ...meta, cleanup: 'HAND' });
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt, triggerAscensionForTarget]
  );

  // 拖拽攻击目标指定
  const handleDropAttackTarget = useCallback(
    (targetCardId: string, attackerCardId: string) => {
      const { resolvedMyUserId: curMyId } = latestRef.current;
      triggerAttackAnimation(attackerCardId, targetCardId, 'CHARACTER', 'UP');
      sendAction({
        type: 'DECLARE_ATTACK',
        playerId: curMyId,
        attackerCardId,
        targetType: 'CHARACTER',
        targetCardId,
      });
      setSelectedBattlefieldCardId(null);
    },
    [sendAction, triggerAttackAnimation]
  );

  // 6.4.1.b.4 将战场单独占位装备装备给己方角色
  const handleEquipItem = useCallback(
    (equipmentCardId: string, targetRoleCardId: string) => {
      const { resolvedMyUserId: curMyId } = latestRef.current;
      sfx.playCardPlay();
      sendAction({
        type: 'EQUIP_ITEM',
        playerId: curMyId,
        equipmentCardId,
        targetRoleCardId,
      });
      setSelectedBattlefieldCardId(null);
    },
    [sendAction]
  );

  // 点击角色/辅助机/独立装备卡逻辑
  const handleRoleClick = useCallback(
    (cardId: string) => {
      const {
        gameState: curState,
        resolvedMyUserId: curMyId,
        mySlots: curSlots,
        myHandCards: curHand,
        selectedHandCardId: curHandId,
        selectedBattlefieldCardId: curFieldId,
        selectedAttackerCard: curAttacker,
        isMyTurn: curIsMyTurn,
      } = latestRef.current;
      if (!curState) return;
      const card = curState.publicCards[cardId];
      if (!card) return;

      setInspectedCard(card);
      sfx.playClick();

      if (card.controllerPlayerId === curMyId) {
        // 若当前已选中我方战场单独占位装备，再点击我方角色卡 -> 触发 EQUIP_ITEM (6.4.1.b.4)
        const isSelectedStandaloneEquip = Boolean(
          curFieldId && curSlots.some((s) => s.standaloneEquipmentId === curFieldId)
        );
        const isClickedFriendlyRole = curSlots.some((s) =>
          isSlotEffectiveRoleCard(s, curState.publicCards, cardId)
        );
        if (isSelectedStandaloneEquip && isClickedFriendlyRole && curFieldId) {
          handleEquipItem(curFieldId, cardId);
          return;
        }

        if (curHandId) {
          const handCard = curHand.find((c) => c.instanceId === curHandId);
          const def = handCard ? findCardByNumberOrId(handCard.cardNumber || handCard.cardId) : null;
          const ascPlan = handCard ? getAscensionPlan(curState, curMyId, handCard) : null;

          if (isClickedFriendlyRole && def?.cardType === CardType.EQUIPMENT && handCard) {
            const meta = getPlayCardPaymentMeta(handCard, '使用装备');
            submitPaidActionOrPrompt(
              {
                type: 'PLAY_CARD',
                playerId: curMyId,
                cardInstanceId: curHandId,
                targetEquipRoleId: cardId,
                targetSlotIndex: card.slotIndex,
              },
              { ...meta, cleanup: 'BOTH' }
            );
          } else if (
            handCard &&
            isClickedFriendlyRole &&
            ascPlan?.targets.some((t) => t.zone === 'BATTLEFIELD' && t.card.instanceId === cardId)
          ) {
            triggerAscensionForTarget(handCard, ascPlan, cardId);
          } else if (
            handCard &&
            def?.cardType === CardType.ASSIST &&
            curSlots.some((s) => canPlayAssistOnSlot(s, curState.publicCards) && s.assistCardId === cardId) &&
            card.slotIndex !== undefined
          ) {
            // 8.6.2.e.3 使用新辅助机替换原有辅助机卡位
            const meta = getPlayCardPaymentMeta(handCard, '部署辅助机');
            submitPaidActionOrPrompt(
              {
                type: 'PLAY_CARD',
                playerId: curMyId,
                cardInstanceId: curHandId,
                targetSlotIndex: card.slotIndex,
              },
              { ...meta, cleanup: 'BOTH' }
            );
          } else {
            setSelectedHandCard(null);
            setSelectedBattlefieldCardId((prev) => (prev === cardId ? null : cardId));
          }
        } else {
          setSelectedBattlefieldCardId((prev) => (prev === cardId ? null : cardId));
        }
      } else {
        // 点击对手角色卡：宣告攻击（严格校验攻击者能力、敌方横竖直状态与嘲讽约束）
        if (curIsMyTurn && curState.phase === 'MAIN_PHASE' && curAttacker) {
          if (isLegalRoleAttackTarget(curState, curMyId, curAttacker, card)) {
            triggerAttackAnimation(curAttacker.instanceId, cardId, 'CHARACTER', 'UP');
            sendAction({
              type: 'DECLARE_ATTACK',
              playerId: curMyId,
              attackerCardId: curAttacker.instanceId,
              targetType: 'CHARACTER',
              targetCardId: cardId,
            });
            setSelectedBattlefieldCardId(null);
          }
        }
      }
    },
    [sendAction, setSelectedHandCard, handleEquipItem, getPlayCardPaymentMeta, submitPaidActionOrPrompt, triggerAscensionForTarget, triggerAttackAnimation]
  );

  // 发动卡牌【起】动能力 (8.1.1.c，支持全区域与精确 abilityIndex)
  const handleActivateAbility = useCallback(
    (cardId: string, abilityIndex = 0) => {
      const { gameState: curState, myHandCards: curHand, resolvedMyUserId: curMyId } = latestRef.current;
      const card =
        curState?.publicCards?.[cardId] ?? curHand.find((c) => c.instanceId === cardId);
      const opt =
        curState && card
          ? getCardActivatedAbilityOptions(curState, curMyId, card).find(
              (o) => o.abilityIndex === abilityIndex
            )
          : undefined;
      const def = card ? findCardByNumberOrId(card.cardNumber || card.cardId) : undefined;
      const requiredCost = opt?.costAmount ?? 0;
      submitPaidActionOrPrompt(
        {
          type: 'ACTIVATE_ABILITY',
          playerId: curMyId,
          sourceCardId: cardId,
          abilityIndex,
        },
        {
          actionSummary: `发动【起】动能力：${def?.name || card?.cardNumber || '卡牌'}`,
          requiredCost,
          cleanup: 'FIELD',
        }
      );
    },
    [submitPaidActionOrPrompt]
  );

  // 非手牌区出牌（墓地升变 / 墓地使用战术 / 露娜下方使用战术）
  const handleNonHandPlay = useCallback(
    (card: CardInstance, action: NonHandPlayAction) => {
      const { resolvedMyUserId: curMyId } = latestRef.current;
      if (action.kind === 'ASCEND_FROM_GRAVEYARD') {
        setGraveyardOwner(null);
        setAscensionModalState({ card });
        sfx.playClick();
        return;
      }
      const meta = getPlayCardPaymentMeta(card, action.label);
      setGraveyardOwner(null);
      setUnderneathHostCardId(null);
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId: card.instanceId,
        },
        { ...meta, cleanup: 'NONE' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 角色发起进攻对手玩家 (7.2)
  const handleAttackClick = useCallback(
    (cardId: string) => {
      const { resolvedMyUserId: curMyId } = latestRef.current;
      triggerAttackAnimation(cardId, undefined, 'PLAYER', 'UP');
      sendAction({
        type: 'DECLARE_ATTACK',
        playerId: curMyId,
        attackerCardId: cardId,
        targetType: 'PLAYER',
      });
      setSelectedBattlefieldCardId(null);
    },
    [sendAction, triggerAttackAnimation]
  );

  // 发动战术卡
  const handlePlayTactics = useCallback(
    (cardInstanceId: string) => {
      const { myHandCards: curHand, resolvedMyUserId: curMyId } = latestRef.current;
      const handCard = curHand.find((c) => c.instanceId === cardInstanceId);
      const meta = handCard
        ? getPlayCardPaymentMeta(handCard, '使用战术')
        : { actionSummary: '使用战术', requiredCost: 0 };
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId,
        },
        { ...meta, cleanup: 'HAND' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 使用装备卡
  const handlePlayEquipment = useCallback(
    (cardInstanceId: string) => {
      const { myHandCards: curHand, resolvedMyUserId: curMyId } = latestRef.current;
      const handCard = curHand.find((c) => c.instanceId === cardInstanceId);
      const meta = handCard
        ? getPlayCardPaymentMeta(handCard, '使用装备')
        : { actionSummary: '使用装备', requiredCost: 0 };
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId,
        },
        { ...meta, cleanup: 'HAND' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 部署辅助机卡 (2.2.2.c.2 / 8.6.2.e.3)
  const handlePlayAssist = useCallback(
    (cardInstanceId: string) => {
      const {
        gameState: curState,
        resolvedMyUserId: curMyId,
        mySlots: curSlots,
        myHandCards: curHand,
      } = latestRef.current;
      if (!curState) return;
      const emptySlot = curSlots.find(isBattlefieldSlotEmpty);
      const replaceSlot = curSlots.find((s) => canPlayAssistOnSlot(s, curState.publicCards));
      const target = emptySlot ?? replaceSlot;
      if (!target) return;
      const handCard = curHand.find((c) => c.instanceId === cardInstanceId);
      const meta = handCard
        ? getPlayCardPaymentMeta(handCard, '部署辅助机')
        : { actionSummary: '部署辅助机', requiredCost: 0 };
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId,
          targetSlotIndex: target.slotIndex,
        },
        { ...meta, cleanup: 'HAND' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 8.13.3 自由时点执行协战
  const handlePerformAssist = useCallback(
    (hostRoleCardId: string, partnerCardId: string, orbCardInstanceIds?: string[]) => {
      const { gameState: curState, myHandCards: curHand, resolvedMyUserId: curMyId } = latestRef.current;
      const hostRole = curState?.publicCards?.[hostRoleCardId];
      const partnerCard =
        curHand.find((c) => c.instanceId === partnerCardId) ?? curState?.publicCards?.[partnerCardId];
      const requiredCost =
        curState && hostRole && partnerCard
          ? getAssistActionCostAmount(curState, hostRole, partnerCard, orbCardInstanceIds) ?? 0
          : 0;
      const hostDef = hostRole ? findCardByNumberOrId(hostRole.cardNumber || hostRole.cardId) : undefined;
      setAssistHostCardId(null);
      submitPaidActionOrPrompt(
        {
          type: 'PERFORM_ASSIST',
          playerId: curMyId,
          hostRoleCardId,
          partnerCardId,
          orbCardInstanceIds,
        },
        {
          actionSummary: `执行【协战】：${hostDef?.name || hostRole?.cardNumber || '角色'}`,
          requiredCost,
          cleanup: 'FIELD',
        }
      );
    },
    [submitPaidActionOrPrompt]
  );

  // 10.8 发动非战术【瞬时】能力
  const handleUseInstant = useCallback(
    (cardInstanceId: string) => {
      const {
        gameState: curState,
        myHandCards: curHand,
        usableNonTacticsInstants: curInstants,
        resolvedMyUserId: curMyId,
      } = latestRef.current;
      const nonTacticsOpt = curInstants.find((o) => o.card.instanceId === cardInstanceId);
      let actionSummary = '发动【瞬时】';
      let requiredCost = 0;
      let hasOptionalDiscount = false;
      let optionalDiscountLabel: string | undefined;
      if (nonTacticsOpt) {
        actionSummary = `发动非战术【瞬时】：${nonTacticsOpt.name}`;
        requiredCost = nonTacticsOpt.costAmount ?? 0;
      } else {
        const card =
          curHand.find((c) => c.instanceId === cardInstanceId) ??
          curState?.publicCards?.[cardInstanceId];
        if (card) {
          const meta = getPlayCardPaymentMeta(card, '使用瞬时');
          actionSummary = meta.actionSummary;
          requiredCost = meta.requiredCost;
          hasOptionalDiscount = Boolean(meta.hasOptionalDiscount);
          optionalDiscountLabel = meta.optionalDiscountLabel;
        }
      }
      submitPaidActionOrPrompt(
        {
          type: 'USE_INSTANT',
          playerId: curMyId,
          cardInstanceId,
        },
        {
          actionSummary,
          requiredCost,
          hasOptionalDiscount,
          optionalDiscountLabel,
          cleanup: 'BOTH',
        }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  // 防守方宣告阻挡 (7.3.1.c)
  const handleBlockClick = useCallback(
    (blockerCardId: string) => {
      const { resolvedMyUserId: curMyId } = latestRef.current;
      sfx.playClick();
      sendAction({
        type: 'DECLARE_BLOCK',
        playerId: curMyId,
        blockerCardId,
      });
      setSelectedBattlefieldCardId(null);
    },
    [sendAction]
  );

  // 双击手牌快速出牌/使用
  const handleHandCardDoubleClick = useCallback(
    (card: CardInstance) => {
      const {
        resolvedMyUserId: curMyId,
        mySlots: curSlots,
        usableInstantCardIds: curInstantIds,
      } = latestRef.current;
      const def = findCardByNumberOrId(card.cardNumber || card.cardId);
      if (!def) return;

      if (curInstantIds.has(card.instanceId)) {
        handleUseInstant(card.instanceId);
        return;
      }

      if (def.cardType === CardType.TACTICS) {
        handlePlayTactics(card.instanceId);
      } else if (def.cardType === CardType.EQUIPMENT) {
        handlePlayEquipment(card.instanceId);
      } else if (def.cardType === CardType.ASSIST) {
        handlePlayAssist(card.instanceId);
      } else if (def.cardType === CardType.ROLE) {
        // 寻找第一个完全空闲的卡位
        const emptySlot = curSlots.find(isBattlefieldSlotEmpty);
        if (emptySlot !== undefined) {
          const meta = getPlayCardPaymentMeta(card, '召唤登场');
          submitPaidActionOrPrompt(
            {
              type: 'PLAY_CARD',
              playerId: curMyId,
              cardInstanceId: card.instanceId,
              targetSlotIndex: emptySlot.slotIndex,
            },
            { ...meta, cleanup: 'HAND' }
          );
        }
      }
    },
    [
      getPlayCardPaymentMeta,
      submitPaidActionOrPrompt,
      handleUseInstant,
      handlePlayTactics,
      handlePlayEquipment,
      handlePlayAssist,
    ]
  );

  // 双击战场角色快速宣告攻击（仅可攻击玩家时执行，防止出场【突进】误发起直攻玩家）
  const handleBattlefieldRoleDoubleClick = useCallback(
    (cardId: string) => {
      if (hasBlockingOverlay) return;
      const { gameState: curState, resolvedMyUserId: curMyId, mySlots: curSlots } = latestRef.current;
      if (!curState) return;
      if (!curSlots.some((s) => isSlotEffectiveRoleCard(s, curState.publicCards, cardId))) return;
      const card = curState.publicCards[cardId];
      if (card && getAttackerCapabilities(curState, curMyId, card).canAttackPlayer) {
        handleAttackClick(cardId);
      }
    },
    [handleAttackClick, hasBlockingOverlay]
  );

  // 右键呼出操作上下文菜单
  const handleOpenContextMenu = useCallback((e: React.MouseEvent, card: CardInstance) => {
    e.preventDefault();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      card,
    });
    setInspectedCard(card);
    sfx.playClick();
  }, []);

  // 确认效果处理窗口的决策选项
  const handleChoiceConfirm = useCallback(
    (selectedIds: string[]) => {
      const { activePendingChoice: curChoice } = latestRef.current;
      if (!curChoice) return;
      sfx.playClick();
      sendChoice(curChoice.id, selectedIds);
      setPendingChoice(null);
    },
    [sendChoice, setPendingChoice]
  );

  // 取消或跳过效果处理
  const handleChoiceCancel = useCallback(() => {
    const { activePendingChoice: curChoice } = latestRef.current;
    if (!curChoice) return;
    sfx.playClick();
    sendChoice(curChoice.id, []);
    setPendingChoice(null);
  }, [sendChoice, setPendingChoice]);

  // 稳定回调集合，保证 React.memo 子组件不因内联箭头函数重渲染
  const handleInspectCard = useCallback((card: CardInstance) => {
    setInspectedCard(card);
    sfx.playClick();
  }, []);

  const handleInspectAndOpenModal = useCallback((card: CardInstance) => {
    setInspectedCard(card);
    setIsDetailModalOpen(true);
  }, []);

  const handleOpenUnderneath = useCallback((hostCard: CardInstance) => {
    setUnderneathHostCardId(hostCard.instanceId);
  }, []);

  const handleCloseUnderneathModal = useCallback(() => {
    setUnderneathHostCardId(null);
  }, []);

  const handleEquipStartClick = useCallback((equipId: string) => {
    setSelectedBattlefieldCardId(equipId);
  }, []);

  const handlePerformAssistClick = useCallback((hostId: string) => {
    setAssistHostCardId(hostId);
  }, []);

  const handleCloseAssistModal = useCallback(() => {
    setAssistHostCardId(null);
  }, []);

  const handleDropEquipToRole = useCallback(
    (targetRoleId: string, equipId: string) => {
      handleEquipItem(equipId, targetRoleId);
    },
    [handleEquipItem]
  );

  const handleCardActivateAbility = useCallback(
    (card: CardInstance, abilityIndex = 0) => {
      handleActivateAbility(card.instanceId, abilityIndex);
    },
    [handleActivateAbility]
  );

  const handleOrbContextMenu = useCallback(
    (card: CardInstance, e: React.MouseEvent) => {
      handleOpenContextMenu(e, card);
    },
    [handleOpenContextMenu]
  );

  const handleEliminateOrbs = useCallback(
    (orbIds: string[]) => {
      sfx.playOrbTriple();
      sendAction({
        type: 'ELIMINATE_3_ORBS',
        playerId: latestRef.current.resolvedMyUserId,
        orbCardInstanceIds: orbIds,
      });
      clearOrbSelection();
    },
    [sendAction, clearOrbSelection]
  );

  const handleSelectHandCard = useCallback(
    (card: CardInstance) => {
      setSelectedBattlefieldCardId(null);
      setSelectedHandCard(card.instanceId);
      setInspectedCard(card);
      sfx.playClick();
    },
    [setSelectedHandCard]
  );

  const handleClearSelectedHandCard = useCallback(() => {
    setSelectedHandCard(null);
  }, [setSelectedHandCard]);

  const handleOpenAscensionModal = useCallback((card: CardInstance) => {
    setAscensionModalState({ card });
  }, []);

  const handleCloseAscensionModal = useCallback(() => {
    setAscensionModalState(null);
  }, []);

  const handleAscensionConfirm = useCallback(
    (payload: {
      targetAscensionCardId?: string;
      targetAscensionCardIds?: string[];
      extraAscensionCostCardId?: string;
      targetSlotIndex?: number;
      sacrificedCardIds?: string[];
    }) => {
      const {
        gameState: curState,
        ascensionModalState: curModalState,
        resolvedMyUserId: curMyId,
      } = latestRef.current;
      if (!curModalState) return;
      const targetIds =
        payload.targetAscensionCardIds ??
        (payload.targetAscensionCardId ? [payload.targetAscensionCardId] : []);
      const targetCards = targetIds
        .map((id) => curState?.publicCards?.[id])
        .filter((c): c is CardInstance => Boolean(c));
      const meta = getPlayCardPaymentMeta(curModalState.card, '升变登场', {
        isAscension: true,
        targetAscensionCards: targetCards,
      });
      setAscensionModalState(null);
      submitPaidActionOrPrompt(
        {
          type: 'PLAY_CARD',
          playerId: curMyId,
          cardInstanceId: curModalState.card.instanceId,
          isAscension: true,
          ...payload,
        },
        { ...meta, cleanup: 'BOTH' }
      );
    },
    [getPlayCardPaymentMeta, submitPaidActionOrPrompt]
  );

  const handleCancelTargeting = useCallback(() => {
    setSelectedBattlefieldCardId(null);
  }, []);

  const handleMulliganConfirm = useCallback(
    (cardInstanceIdsToBottom: string[]) => {
      sendAction({
        type: 'RESOLVE_MULLIGAN',
        playerId: latestRef.current.resolvedMyUserId,
        cardInstanceIdsToBottom,
      });
    },
    [sendAction]
  );

  const handleToggleOrbSelection = useCallback(
    (orbId: string) => {
      toggleOrbSelection(orbId);
      sfx.playClick();
    },
    [toggleOrbSelection]
  );

  const handleClearSelectionsAndModals = useCallback(() => {
    setSelectedHandCard(null);
    setSelectedBattlefieldCardId(null);
    setHoveredCard(null);
    setInspectedCard(null);
    clearOrbSelection();
    setContextMenu(null);
    setAssistHostCardId(null);
    setGraveyardOwner(null);
    setUnderneathHostCardId(null);
    setAscensionModalState(null);
    setCostModalState({ isOpen: false, isOpponent: false });
    setPendingCostPayment(null);
    setIsShortcutsModalOpen(false);
    setIsRuleGuideModalOpen(false);
    setIsReportIssueModalOpen(false);
    setIsDetailModalOpen(false);
  }, [setSelectedHandCard, clearOrbSelection]);

  const handleToggleHud = useCallback(() => {
    setIsHudOpen((prev) => !prev);
  }, []);

  const handleToggleDetailModal = useCallback(() => {
    setIsDetailModalOpen((prev) => !prev);
  }, []);

  const handleToggleRuleGuideModal = useCallback(() => {
    setIsRuleGuideModalOpen((prev) => !prev);
  }, []);

  const handleToggleShortcutsModal = useCallback(() => {
    setIsShortcutsModalOpen((prev) => !prev);
  }, []);

  const handleCloseDetailModal = useCallback(() => {
    setIsDetailModalOpen(false);
  }, []);

  const handleOpenDetailModal = useCallback(() => {
    setIsDetailModalOpen(true);
  }, []);

  const handleCloseShortcutsModal = useCallback(() => {
    setIsShortcutsModalOpen(false);
  }, []);

  const handleCloseRuleGuideModal = useCallback(() => {
    setIsRuleGuideModalOpen(false);
  }, []);

  const handleOpenReportIssueModal = useCallback(() => {
    sfx.playClick();
    setIsReportIssueModalOpen(true);
  }, []);

  const handleCloseReportIssueModal = useCallback(() => {
    setIsReportIssueModalOpen(false);
  }, []);

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const primaryActionSpec = useMemo(
    () =>
      resolvePrimaryAction(
        gameState,
        resolvedMyUserId,
        timing,
        Boolean(activePendingChoice && activePendingChoice.playerId === resolvedMyUserId)
      ),
    [gameState, resolvedMyUserId, timing, activePendingChoice]
  );

  const handlePrimaryAction = useCallback(() => {
    if (primaryActionSpec.kind === 'PASS_TIMING') {
      handlePassTiming();
    } else if (primaryActionSpec.kind === 'SKIP_CHARGE') {
      handleChargeCostFromHand();
    }
  }, [primaryActionSpec.kind, handlePassTiming, handleChargeCostFromHand]);

  const sidebarCustomAction = useMemo(() => {
    if (
      !gameState ||
      !freshSidebarCard ||
      freshSidebarCard.controllerPlayerId !== resolvedMyUserId
    ) {
      return undefined;
    }
    const abilityOpts = getCardActivatedAbilityOptions(
      gameState,
      resolvedMyUserId,
      freshSidebarCard
    );
    const nonHandAction = getNonHandPlayAction(
      gameState,
      resolvedMyUserId,
      freshSidebarCard
    );
    const isInstantUsable = usableInstantCardIds.has(freshSidebarCard.instanceId);
    const handAscPlan =
      freshSidebarCard.zone === 'HAND' &&
      isMyTurn &&
      gameState.phase === 'MAIN_PHASE'
        ? getAscensionPlan(gameState, resolvedMyUserId, freshSidebarCard)
        : null;
    const isEffectiveRole =
      freshSidebarCard.zone === 'BATTLEFIELD' &&
      mySlots.some((s) =>
        isSlotEffectiveRoleCard(
          s,
          gameState.publicCards,
          freshSidebarCard.instanceId
        )
      );
    const canAttack =
      isEffectiveRole &&
      getAttackerCapabilities(gameState, resolvedMyUserId, freshSidebarCard).canAttackPlayer;

    if (
      abilityOpts.length === 0 &&
      !nonHandAction &&
      !isInstantUsable &&
      !handAscPlan &&
      !canAttack
    ) {
      return undefined;
    }

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {abilityOpts.map((opt) => (
          <button
            key={`detail-act-${opt.abilityIndex}-${opt.grantedByEquipmentId || 'own'}`}
            type="button"
            disabled={opt.disabled}
            onClick={() => {
              handleActivateAbility(freshSidebarCard.instanceId, opt.abilityIndex);
              setSelectedBattlefieldCardId(null);
            }}
            className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed max-w-44"
            title={opt.disabled ? opt.reason : opt.label}
          >
            <Zap className="w-3 h-3 fill-current shrink-0" />
            <span className="truncate">
              {opt.grantedByEquipmentId && !opt.label.includes('[装备]')
                ? `[装备] ${opt.label}`
                : abilityOpts.length > 1 || opt.zone !== 'BATTLEFIELD'
                ? opt.label
                : '发动【起】'}
            </span>
          </button>
        ))}

        {nonHandAction && (
          <button
            type="button"
            onClick={() => handleNonHandPlay(freshSidebarCard, nonHandAction)}
            className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Play className="w-3 h-3 shrink-0" />
            <span>{nonHandAction.label}</span>
          </button>
        )}

        {isInstantUsable && (
          <button
            type="button"
            onClick={() => handleUseInstant(freshSidebarCard.instanceId)}
            className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Zap className="w-3 h-3 fill-current shrink-0" />
            <span>发动【瞬时】</span>
          </button>
        )}

        {handAscPlan && (
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              setAscensionModalState({ card: freshSidebarCard });
            }}
            className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
          >
            <ArrowUpRight className="w-3 h-3 shrink-0" />
            <span>升变</span>
          </button>
        )}

        {canAttack && (
          <button
            type="button"
            onClick={() => {
              handleAttackClick(freshSidebarCard.instanceId);
              setSelectedBattlefieldCardId(null);
            }}
            className="px-2.5 py-0.5 rounded-sm bg-vermilion hover:bg-vermilion/90 text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors"
            title="宣告攻击对方玩家"
          >
            <Swords className="w-3 h-3" />
            <span>宣告攻击</span>
          </button>
        )}
      </div>
    );
  }, [
    gameState,
    freshSidebarCard,
    resolvedMyUserId,
    usableInstantCardIds,
    isMyTurn,
    mySlots,
    handleActivateAbility,
    handleNonHandPlay,
    handleUseInstant,
    handleAttackClick,
  ]);

  // 全局键盘快捷键监听 (Space/Enter, Esc, F/Tab, 1~7, Q~Y, X, H, ?, M)
  const hotkeyContext = useMemo<UseGameHotkeysContext>(
    () => ({
      hasBlockingOverlay: !gameState || hasBlockingOverlay,
      hasInspectableCard: Boolean(hoveredCard || inspectedCard),
      myHandCards,
      myOrbs,
      selectedOrbIds,
      onPassTiming: handlePrimaryAction,
      onClearSelectionsAndModals: handleClearSelectionsAndModals,
      onToggleHud: handleToggleHud,
      onToggleDetailModal: handleToggleDetailModal,
      onToggleRuleGuideModal: handleToggleRuleGuideModal,
      onToggleShortcutsModal: handleToggleShortcutsModal,
      onToggleSound: toggleSound,
      onToggleTheme: toggleTheme,
      onSelectHandCard: handleSelectHandCard,
      onToggleOrbSelection: handleToggleOrbSelection,
      onEliminateOrbs: handleEliminateOrbs,
    }),
    [
      gameState,
      hasBlockingOverlay,
      hoveredCard,
      inspectedCard,
      myHandCards,
      myOrbs,
      selectedOrbIds,
      handlePrimaryAction,
      handleClearSelectionsAndModals,
      handleToggleHud,
      handleToggleDetailModal,
      handleToggleRuleGuideModal,
      handleToggleShortcutsModal,
      toggleSound,
      toggleTheme,
      handleSelectHandCard,
      handleToggleOrbSelection,
      handleEliminateOrbs,
    ]
  );

  useGameHotkeys(hotkeyContext);

  if (!gameState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas bg-orbital-grid text-fg-secondary p-4">
        <div className="relative flex flex-col items-center gap-4 max-w-md w-full text-center p-8 rounded-dialog bg-surface border border-hairline-primary shadow-float">
          {lastError ? (
            <>
              <div className="w-12 h-12 rounded-panel bg-vermilion-soft border border-vermilion-border flex items-center justify-center text-vermilion-ink">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="text-fg font-bold text-title-sm">未能连入对局作战终端</div>
              <div className="text-caption text-vermilion-ink bg-vermilion-soft border border-vermilion-border rounded-sm px-3 py-2 w-full">
                {lastError}
              </div>
              <div className="text-caption text-fg-muted">
                对局可能已结束或您未参与此对局。
              </div>
              <Button variant="cobalt" size="md" onClick={() => router.push('/rooms')} className="mt-2">
                返回房间大厅
              </Button>
            </>
          ) : (
            <>
              <Clock className="w-8 h-8 text-cobalt-ink animate-spin" />
              <div className="text-body-sm text-fg font-medium">
                正在连接作战终端并同步游戏状态...
              </div>
              <div className="text-hud font-num text-fg-muted">
                GAME ID · {gameId}
              </div>
              <button
                type="button"
                onClick={() => router.push('/rooms')}
                className="mt-2 text-caption text-fg-muted hover:text-cobalt-ink underline cursor-pointer transition-colors"
              >
                连接超时？点击返回大厅
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex h-dvh w-screen overflow-hidden bg-board bg-board-grid text-fg font-sans relative select-none"
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
      onContextMenu={(e) => {
        // 全局右键取消 / 撤回
        if (contextMenu) {
          e.preventDefault();
          setContextMenu(null);
          return;
        }
        if (selectedHandCardId || selectedBattlefieldCardId || selectedOrbIds.length > 0) {
          e.preventDefault();
          setSelectedHandCard(null);
          setSelectedBattlefieldCardId(null);
          clearOrbSelection();
          sfx.playClick();
          return;
        }
      }}
    >
      {/* 战术交战弹道指示线 */}
      {isAttackTargeting && (
        <TargetingArrowOverlay
          attackerCardId={selectedBattlefieldCardId}
          onCancel={handleCancelTargeting}
        />
      )}

      {/* 顶部全局错误通知 */}
      {lastError && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-toast px-4 py-2 rounded-panel bg-vermilion text-fg-on-accent text-caption font-medium flex items-center gap-2 shadow-float border border-vermilion-border animate-in fade-in slide-in-from-top-2 duration-fast"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{lastError}</span>
        </div>
      )}

      {/* 本机网络断开提示 */}
      {!socketConnected && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-panel bg-elevated/95 border border-vermilion-border text-vermilion-ink shadow-float flex items-center gap-2 text-caption"
        >
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>与服务器的连接已断开，正在自动重连…</span>
        </div>
      )}

      {/* 对手掉线提示浮条 */}
      {isOpponentDisconnected && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-3 rounded-panel bg-elevated/95 border border-amber-border text-amber-ink shadow-float flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-amber-ink flex-shrink-0" />
          <div>
            <div className="font-semibold text-fg text-body-sm">对手已暂时掉线 / 失去连接</div>
            <div className="text-fg-secondary text-caption mt-0.5">
              对战房间已保留，正在等待对手重新接入... 对手重连后将无缝继续推演
            </div>
          </div>
        </div>
      )}

      {/* 鼠标悬停卡牌实时详情浮窗（费用区堆叠牌悬停即使桌面端 HUD 展开也即时展现） */}
      <CardHoverTooltip
        card={hoveredCostCard?.card ?? hoveredCard}
        initialPosition={hoveredCostCard?.point ?? null}
        delayMs={hoveredCostCard ? 40 : 150}
        suppressed={!hoveredCostCard && isHudOpen && isDesktopViewport}
      />

      {/* 主对战桌面区域 (100dvh 零滚动布局) */}
      <div className="flex-1 flex flex-col justify-between p-1.5 lg:p-2 overflow-hidden h-dvh min-w-0 relative">
        {/* ================= 顶部紧凑指挥条 (44px) ================= */}
        <header className="min-h-11 py-1.5 flex items-center justify-between gap-2 px-3 rounded-panel bg-glass/95 border border-hairline-primary backdrop-blur-md shadow-ceramic z-20 flex-shrink-0 text-caption">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (gameState?.status === 'PLAYING') {
                  setIsSurrenderDialogOpen(true);
                } else {
                  handleExitGame(false);
                }
              }}
              className="py-1 px-2.5 rounded-sm bg-surface hover:bg-vermilion-soft text-fg-secondary hover:text-vermilion-ink transition-colors border border-hairline-primary hover:border-vermilion-border flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              title="投降或返回大厅"
              aria-label="投降或返回大厅"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">退出/投降</span>
            </button>

            <div className="flex items-center gap-1 font-num tabular-nums shrink-0 whitespace-nowrap">
              <span className="text-fg-muted font-sans hidden 2xl:inline">房间</span>
              <span className="text-fg font-semibold">{gameId.slice(0, 6)}</span>
              <span className="text-hairline-strong">/</span>
              <span className="text-fg-muted font-sans">T</span>
              <span className="text-cobalt-ink font-bold">{gameState.turnNumber}</span>
            </div>
          </div>

          {/* 中央阶段面包屑与优先权提示 */}
          <div className="flex items-center gap-2 justify-center min-w-0 overflow-hidden">
            <div className={isHudOpen ? 'hidden 2xl:flex items-center shrink-0' : 'flex items-center shrink-0'}>
              <TurnFlowView
                currentPhase={gameState.phase}
                isMyTurn={isMyTurn}
                orientation="horizontal"
                pendingTriggers={gameState.pendingTriggers}
              />
            </div>
            {(() => {
              const phaseLabel = timing?.hasInstantPriority
                ? timing.timingWindowKind === 'END_PHASE'
                  ? '结束·瞬时优先权'
                  : '自由·瞬时优先权'
                : timing?.canDeclareBlock
                ? '阻挡宣言阶段'
                : isMyTurn
                ? '我方行动'
                : '对手行动';
              const phaseBadgeClass = timing?.hasInstantPriority
                ? timing.timingWindowKind === 'END_PHASE'
                  ? 'bg-amber-soft text-amber-ink border-amber-border'
                  : 'bg-vermilion-soft text-vermilion-ink border-vermilion-border'
                : isMyTurn || timing?.canDeclareBlock
                ? 'bg-cobalt-soft text-cobalt-ink border-cobalt-border'
                : 'bg-surface-2 text-fg-muted border-hairline-primary';
              return (
                <span className={`px-2.5 py-0.5 rounded-full text-hud font-semibold flex items-center gap-1 border whitespace-nowrap shrink-0 ${phaseBadgeClass}`}>
                  <Clock className="w-3 h-3" />
                  <span>{phaseLabel}</span>
                </span>
              );
            })()}
          </div>

          {/* 右侧工具栏按钮 */}
          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle compact />

            <button
              type="button"
              onClick={toggleSound}
              className={`p-1.5 rounded-sm border transition-colors cursor-pointer ${
                isMuted
                  ? 'border-hairline-primary text-fg-muted bg-surface hover:border-hairline-strong'
                  : 'border-cobalt-border text-cobalt-ink bg-cobalt-soft'
              }`}
              title={isMuted ? '取消静音 (快捷键: M)' : '静音 (快捷键: M)'}
              aria-label={isMuted ? '取消静音' : '静音'}
              aria-pressed={isMuted}
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setIsShortcutsModalOpen(true)}
              className="p-1.5 rounded-sm border border-hairline-primary hover:border-cobalt-border text-fg-secondary hover:text-cobalt-ink bg-surface transition-colors cursor-pointer"
              title="查看桌面快捷键指南 (快捷键: ?)"
              aria-label="查看桌面快捷键指南"
            >
              <KeyboardIcon className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleToggleManualCostSelection}
              aria-label="切换手选费用支付"
              aria-pressed={manualCostSelection}
              title="开启后，支付费用时可手动指定明费或暗费"
              className={`p-1.5 px-2 rounded-sm border transition-colors flex items-center gap-1 text-hud whitespace-nowrap shrink-0 cursor-pointer ${
                manualCostSelection
                  ? 'border-amber-border bg-amber-soft text-amber-ink font-semibold'
                  : 'border-hairline-primary hover:border-amber-border text-fg-secondary hover:text-fg bg-surface'
              }`}
            >
              <Coins className="w-3.5 h-3.5" />
              <span className={isHudOpen ? 'hidden 2xl:inline' : 'hidden lg:inline'}>
                手选费用
              </span>
              {selectedCostCardIds.length > 0 && (
                <span className="font-num tabular-nums font-semibold">
                  ({selectedCostCardIds.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsRuleGuideModalOpen(true)}
              className="p-1.5 px-2 rounded-sm border border-hairline-primary hover:border-amber-border text-fg-secondary hover:text-amber-ink bg-surface transition-colors flex items-center gap-1 text-hud whitespace-nowrap shrink-0 cursor-pointer"
              title="官方规则手册 / 新手指南 (快捷键: H)"
              aria-label="打开官方规则手册"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-ink" />
              <span className="hidden sm:inline text-amber-ink font-semibold">规则手册<span className="hidden 2xl:inline"> [H]</span></span>
            </button>

            <button
              type="button"
              onClick={handleOpenReportIssueModal}
              className="p-1.5 px-2 rounded-sm border border-hairline-primary hover:border-vermilion-border text-fg-secondary hover:text-vermilion-ink bg-surface transition-colors flex items-center gap-1 text-hud whitespace-nowrap shrink-0 cursor-pointer"
              title="报告规则问题并复制公开战局诊断摘要"
              aria-label="报告规则问题"
            >
              <Bug className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">报告问题</span>
            </button>

            <button
              type="button"
              onClick={handleToggleHud}
              className={`p-1.5 px-2 rounded-sm border transition-colors flex items-center gap-1 text-hud whitespace-nowrap shrink-0 cursor-pointer ${
                isHudOpen
                  ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-semibold'
                  : 'border-hairline-primary hover:border-cobalt-border text-fg-secondary hover:text-fg bg-surface'
              }`}
              title="折叠 / 展开右侧战术终端 HUD (Tab)"
              aria-label={isHudOpen ? '折叠战术终端' : '展开战术终端'}
              aria-expanded={isHudOpen}
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{isHudOpen ? '终端开' : '战术终端'}</span>
            </button>
          </div>
        </header>

        {/* ================= 对手区域 ================= */}
        <div className="flex items-center justify-between gap-2.5 px-1 py-0.5 max-w-shell-wide mx-auto w-full flex-shrink-0 z-20">
          <div
            onClick={() => {
              if (
                isAttackTargeting &&
                selectedAttackerCaps.canAttackPlayer &&
                selectedBattlefieldCardId
              ) {
                handleAttackClick(selectedBattlefieldCardId);
              }
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('text/attacker-instance-id')) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDrop={(e) => {
              e.preventDefault();
              const attackerId = e.dataTransfer.getData('text/attacker-instance-id');
              if (!attackerId) return;
              const attacker = gameState.publicCards?.[attackerId];
              if (!attacker) return;
              if (getAttackerCapabilities(gameState, resolvedMyUserId, attacker).canAttackPlayer) {
                handleAttackClick(attackerId);
              }
            }}
            className={`w-48 sm:w-56 flex-shrink-0 rounded-panel transition-all duration-fast ${
              isAttackTargeting && selectedAttackerCaps.canAttackPlayer
                ? 'cursor-crosshair ring-2 ring-vermilion shadow-float'
                : ''
            }`}
            title={
              isAttackTargeting && selectedAttackerCaps.canAttackPlayer
                ? '点击或拖拽攻击敌方玩家'
                : undefined
            }
          >
            <ErosionBar
              current={opponentPlayerState.erosionCount}
              playerName="对手"
              isOpponent
              compact={true}
              isAttackTargetable={isAttackTargeting && selectedAttackerCaps.canAttackPlayer}
            />
          </div>

          {/* 对手手牌背面阵列与紧凑信号球 */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1 justify-center">
            <div className="flex items-center gap-1.5 rounded-panel bg-surface/95 px-2.5 py-1 border border-hairline-primary shadow-ceramic text-caption shrink-0">
              <div className="flex items-center gap-1">
                {Array.from({ length: Math.min(gameState.opponentHandCount, 7) }, (_, i) => (
                  <div
                    key={i}
                    className="w-3.5 h-5 rounded-card bg-surface-2 border border-hairline-strong"
                  />
                ))}
              </div>
              <span className="text-fg-secondary font-num tabular-nums font-semibold text-hud ml-0.5">
                手牌 {gameState.opponentHandCount}
              </span>
            </div>

            {opponentOrbs.length > 0 && (
              <div className="min-w-0 max-w-lg flex-1 hidden sm:block">
                <SignalOrbQueueView
                  orbs={opponentOrbs}
                  selectedOrbIds={EMPTY_STRING_ARRAY}
                  isOpponent
                  compact={true}
                />
              </div>
            )}
          </div>

          <div className="w-48 sm:w-52 flex-shrink-0">
            <CostZoneView
              cards={opponentCostCards}
              availableCount={opponentPlayerState.availableOpenCostCount}
              totalCount={opponentPlayerState.totalCostCount}
              hiddenCount={opponentPlayerState.hiddenCostCount}
              isOpponent
              compact={true}
              onOpenModal={handleOpenOpponentCostModal}
            />
          </div>
        </div>

        {/* ================= 瞬时窗口独立流内操作条 ================= */}
        {gameState.timingWindow && timing && (
          <div
            role="region"
            aria-label={timing.windowTitle || '瞬时窗口'}
            className={`flex items-center justify-between gap-2 px-3 py-1.5 mx-auto w-full max-w-shell-wide rounded-panel border shadow-float flex-shrink-0 z-20 text-caption flex-wrap ${
              timing.timingWindowKind === 'END_PHASE'
                ? 'bg-elevated/95 border-amber-border'
                : 'bg-elevated/95 border-vermilion-border'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Zap
                className={`w-4 h-4 shrink-0 ${
                  timing.timingWindowKind === 'END_PHASE' ? 'text-amber-ink' : 'text-vermilion-ink'
                }`}
              />
              <span
                className={`font-semibold tracking-wide ${
                  timing.timingWindowKind === 'END_PHASE' ? 'text-amber-ink' : 'text-vermilion-ink'
                }`}
              >
                {timing.windowTitle}
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {timing.hasInstantPriority ? (
                <>
                  {usableNonTacticsInstants.map((inst) => (
                    <button
                      key={`bar-inst-${inst.card.instanceId}`}
                      type="button"
                      onClick={() => handleUseInstant(inst.card.instanceId)}
                      className="px-2.5 py-0.5 rounded-sm bg-cobalt hover:bg-cobalt-hover text-fg-on-accent font-semibold text-hud flex items-center gap-1 cursor-pointer transition-colors shadow-ceramic"
                      title={`从${inst.sourceLabel}发动非战术【瞬时】(${inst.costLabel})`}
                    >
                      <Zap className="w-3 h-3 fill-current" />
                      <span>
                        {inst.sourceLabel}·{inst.name} ({inst.costLabel})
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handlePassTiming}
                    className="px-2.5 py-0.5 rounded-sm bg-amber hover:bg-amber/90 text-fg-on-amber font-semibold text-hud cursor-pointer transition-colors shadow-ceramic"
                  >
                    不使用【瞬时】 [Space]
                  </button>
                </>
              ) : (
                <span className="text-hud text-amber-ink flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{timing.waitingHint}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* ================= 中央大战场 (自适应 3-Track 布局) ================= */}
        <div className="flex-1 min-h-0 min-w-0 w-full flex items-center justify-center py-1 overflow-hidden">
          <BattlefieldArenaView
            gameState={gameState}
            resolvedMyUserId={resolvedMyUserId}
            opponentUserId={opponentUserId}
            isMyTurn={isMyTurn}
            selectedHandCardId={selectedHandCardId}
            selectedBattlefieldCardId={selectedBattlefieldCardId}
            attackAnim={attackAnim}
            myGraveyardCards={myGraveyardCards}
            opponentGraveyardCards={opponentGraveyardCards}
            usableNonTacticsInstants={usableNonTacticsInstants}
            targetingMode={targetingMode}
            activeDragIntent={activeDragIntent}
            onDragIntentChange={setActiveDragIntent}
            onDropTacticsCenter={handlePlayTactics}
            onCancelTargeting={handleCancelTargeting}
            onRoleClick={handleRoleClick}
            onRoleDoubleClick={handleBattlefieldRoleDoubleClick}
            onRoleContextMenu={handleOpenContextMenu}
            onRoleLongPress={handleCardLongPress}
            onRoleHover={setHoveredCard}
            onSlotClick={handleSlotClick}
            onActivateAbility={handleActivateAbility}
            onOpenUnderneath={handleOpenUnderneath}
            onAttackClick={handleAttackClick}
            onBlockClick={handleBlockClick}
            onEquipStartClick={handleEquipStartClick}
            onPerformAssistClick={handlePerformAssistClick}
            onUseInstant={handleUseInstant}
            onPassTiming={handlePassTiming}
            onDropCardToSlot={handleDropCardToSlot}
            onDropAttackTarget={handleDropAttackTarget}
            onDropEquipToRole={handleDropEquipToRole}
            onInspectCard={handleInspectCard}
            onOpenGraveyard={openGraveyardModal}
          />
        </div>

        {/* ================= 底部 3 栏己方战术控制台 ================= */}
        <div className="flex-shrink-0 pt-1.5 px-2 pb-1.5 rounded-panel bg-glass/95 backdrop-blur-md border border-hairline-primary shadow-float max-w-shell-wide mx-auto w-full flex flex-col md:flex-row items-stretch gap-2">
          {/* 左栏：我方侵蚀与高显眼度费用堆叠区 */}
          <div className="flex md:flex-col gap-1.5 md:w-56 xl:w-60 shrink-0">
            <div className="flex-1 md:flex-none">
              <ErosionBar current={myPlayerState.erosionCount} playerName="我方" compact={true} />
            </div>
            <div className="flex-1 flex flex-col min-h-0">
              <CostZoneView
                cards={myCostCards}
                availableCount={myPlayerState.availableOpenCostCount}
                totalCount={myPlayerState.totalCostCount}
                hiddenCount={myPlayerState.hiddenCostCount}
                compact={true}
                stacked={true}
                manualCostSelection={manualCostSelection}
                selectedCostCardIds={selectedCostCardIds}
                isChargeDropTarget={
                  gameState.phase === 'DRAW_CHARGE_PHASE' &&
                  isMyTurn &&
                  activeDragIntent?.kind === 'HAND_CARD'
                }
                onDropCardToCostZone={handleChargeCostFromHand}
                onOpenModal={handleOpenMyCostModal}
                onCardClick={setInspectedCard}
                onCardLongPress={handleInspectAndOpenModal}
                onHoverCard={handleHoverCostCard}
              />
            </div>
          </div>

          {/* 中栏：信号球队列 + 手牌托盘 */}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <SignalOrbQueueView
              orbs={myOrbs}
              selectedOrbIds={selectedOrbIds}
              compact={true}
              abilityOptionsByCardId={zoneAbilityMap}
              onActivateAbility={handleCardActivateAbility}
              onInspectCard={handleInspectCard}
              onContextMenu={handleOrbContextMenu}
              onToggleSelectOrb={toggleOrbSelection}
              onEliminate={handleEliminateOrbs}
            />

            <HandTrayView
              gameState={gameState}
              resolvedMyUserId={resolvedMyUserId}
              isMyTurn={isMyTurn}
              myHandCards={myHandCards}
              mySlots={mySlots}
              selectedHandCardId={selectedHandCardId}
              usableInstantCardIds={usableInstantCardIds}
              zoneAbilityMap={zoneAbilityMap}
              selectedHandAscensionPlan={selectedHandAscensionPlan}
              selectedHandActivateOptions={selectedHandActivateOptions}
              onSelectHandCard={handleSelectHandCard}
              onClearSelectedHandCard={handleClearSelectedHandCard}
              onDoubleClickHandCard={handleHandCardDoubleClick}
              onContextMenuCard={handleOpenContextMenu}
              onHoverCard={setHoveredCard}
              onLongPressCard={handleCardLongPress}
              onDropCardToSlot={handleDropCardToSlot}
              onPlayTactics={handlePlayTactics}
              onPlayEquipment={handlePlayEquipment}
              onPlayAssist={handlePlayAssist}
              onActivateAbility={handleActivateAbility}
              onUseInstant={handleUseInstant}
              onOpenAscensionModal={handleOpenAscensionModal}
              onChargeCostFromHand={handleChargeCostFromHand}
              onDragIntentChange={setActiveDragIntent}
              onDropCardToCostZone={handleChargeCostFromHand}
              onDropCardToArena={handlePlayTactics}
            />
          </div>

          {/* 右栏：核心主行动锚点 */}
          <div className="md:w-56 xl:w-64 shrink-0 flex flex-col justify-end">
            <PrimaryActionAnchor
              spec={primaryActionSpec}
              onAction={handlePrimaryAction}
            />
          </div>
        </div>
      </div>

      {/* ================= 右侧可折叠战术终端 HUD ================= */}
      <TacticalHudSidebar
        isOpen={isHudOpen}
        turnNumber={gameState.turnNumber}
        phase={gameState.phase}
        isMyTurn={isMyTurn}
        timing={timing}
        pendingTriggers={gameState.pendingTriggers}
        inspectedCard={freshSidebarCard}
        publicCards={gameState.publicCards}
        inspectedEffectiveCost={
          freshSidebarCard && freshSidebarCard.zone === 'HAND'
            ? getCardEffectiveCost(gameState, resolvedMyUserId, freshSidebarCard)
            : undefined
        }
        inspectedCustomAction={sidebarCustomAction}
        combatLogs={combatLogs}
        manualCostSelection={manualCostSelection}
        onClose={() => setIsHudOpen(false)}
        onOpenDetailModal={handleOpenDetailModal}
        onPassTiming={handlePrimaryAction}
        onToggleManualCostSelection={handleToggleManualCostSelection}
        onOpenReportIssueModal={handleOpenReportIssueModal}
      />

      {/* ================= 浮层与交互弹窗组件 ================= */}

      {/* 1. 右键动态操作上下文菜单 (CardContextMenu) */}
      {contextMenu && (() => {
        const ctxCard =
          gameState.publicCards?.[contextMenu.card.instanceId] ??
          myHandCards.find((c) => c.instanceId === contextMenu.card.instanceId) ??
          contextMenu.card;
        const isFriendlyFieldRole = mySlots.some((s) =>
          isSlotEffectiveRoleCard(s, gameState.publicCards, ctxCard.instanceId)
        );
        const isFriendlyStandaloneEquip = mySlots.some(
          (s) => s.standaloneEquipmentId === ctxCard.instanceId
        );
        const ctxUnderneathInstants =
          isFriendlyFieldRole && ctxCard.underneathCardIds?.length
            ? usableNonTacticsInstants.filter((inst) =>
                ctxCard.underneathCardIds.includes(inst.card.instanceId)
              )
            : [];
        const ctxActivateOptions =
          ctxCard.controllerPlayerId === resolvedMyUserId
            ? getCardActivatedAbilityOptions(gameState, resolvedMyUserId, ctxCard)
            : [];
        const ctxHandAscensionPlan =
          ctxCard.controllerPlayerId === resolvedMyUserId && ctxCard.zone === 'HAND'
            ? getAscensionPlan(gameState, resolvedMyUserId, ctxCard)
            : null;
        const ctxNonHandPlayAction =
          ctxCard.controllerPlayerId === resolvedMyUserId
            ? getNonHandPlayAction(gameState, resolvedMyUserId, ctxCard)
            : null;

        return (
          <CardContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            card={ctxCard}
            gameState={gameState}
            myUserId={resolvedMyUserId}
            isMyTurn={isMyTurn}
            phase={gameState.phase}
            myAvailableCost={myPlayerState.availableOpenCostCount + myPlayerState.hiddenCostCount}
            canUseInstant={!!timing?.hasInstantPriority}
            effectiveCost={
              ctxCard.zone === 'HAND'
                ? getCardEffectiveCost(gameState, resolvedMyUserId, ctxCard)
                : undefined
            }
            isFriendlyRole={
              ctxCard.controllerPlayerId === resolvedMyUserId &&
              ctxCard.zone === 'BATTLEFIELD'
            }
            isOpponentRole={
              ctxCard.controllerPlayerId === opponentUserId &&
              ctxCard.zone === 'BATTLEFIELD' &&
              opponentSlots.some((s) =>
                isSlotEffectiveRoleCard(s, gameState.publicCards, ctxCard.instanceId)
              )
            }
            isStandaloneEquipment={isFriendlyStandaloneEquip}
            isHandCard={
              ctxCard.controllerPlayerId === resolvedMyUserId &&
              ctxCard.zone === 'HAND'
            }
            activateOptions={ctxActivateOptions}
            handAscensionPlan={ctxHandAscensionPlan}
            nonHandPlayAction={ctxNonHandPlayAction}
            underneathCardsCount={ctxCard.underneathCardIds?.length ?? 0}
            canAttack={
              isFriendlyFieldRole &&
              getAttackerCapabilities(gameState, resolvedMyUserId, ctxCard).canAttackPlayer
            }
            canBlock={
              isFriendlyFieldRole && canRoleBlockAttacker(gameState, resolvedMyUserId, ctxCard)
            }
            canPerformAssist={
              isFriendlyFieldRole && canRolePerformAssist(gameState, resolvedMyUserId, ctxCard)
            }
            canEquipStandalone={
              isMyTurn &&
              gameState.phase === 'MAIN_PHASE' &&
              !gameState.currentCombat &&
              isFriendlyStandaloneEquip &&
              mySlots.some((s) => getSlotOccupancy(s, gameState.publicCards).kind === 'ROLE')
            }
            canUseHandInstant={
              ctxCard.zone === 'HAND' && usableInstantCardIds.has(ctxCard.instanceId)
            }
            underneathInstants={ctxUnderneathInstants}
            hasEmptySlot={mySlots.some(isBattlefieldSlotEmpty)}
            hasAssistSlot={mySlots.some((s) => canPlayAssistOnSlot(s, gameState.publicCards))}
            hasSelectedAttacker={Boolean(selectedAttackerCard)}
            canAttackThisOpponentRole={Boolean(
              selectedAttackerCard &&
                isLegalRoleAttackTarget(gameState, resolvedMyUserId, selectedAttackerCard, ctxCard)
            )}
            onPlayCard={(card) => {
              const def = findCardByNumberOrId(card.cardNumber || card.cardId);
              if (def?.cardType === CardType.TACTICS) {
                handlePlayTactics(card.instanceId);
              } else if (def?.cardType === CardType.EQUIPMENT) {
                handlePlayEquipment(card.instanceId);
              } else if (def?.cardType === CardType.ASSIST) {
                handlePlayAssist(card.instanceId);
              } else {
                const emptySlot = mySlots.find(isBattlefieldSlotEmpty);
                if (emptySlot !== undefined) {
                  handleDropCardToSlot(emptySlot.slotIndex, card.instanceId);
                }
              }
            }}
            onAscendCard={(card) => {
              sfx.playClick();
              setAscensionModalState({ card });
            }}
            onActivateAbility={handleCardActivateAbility}
            onOpenUnderneath={handleOpenUnderneath}
            onNonHandPlay={handleNonHandPlay}
            onAttackPlayer={(card) => handleAttackClick(card.instanceId)}
            onAttackRole={(card) => {
              if (selectedBattlefieldCardId) {
                handleDropAttackTarget(card.instanceId, selectedBattlefieldCardId);
              }
            }}
            onBlock={(card) => handleBlockClick(card.instanceId)}
            onPerformAssist={(card) => setAssistHostCardId(card.instanceId)}
            onStartEquipStandalone={(card) => setSelectedBattlefieldCardId(card.instanceId)}
            onUseInstant={handleUseInstant}
            onChargeCost={(card) => handleChargeCostFromHand(card.instanceId)}
            onInspectCard={handleInspectAndOpenModal}
            onClose={handleCloseContextMenu}
          />
        );
      })()}

      {/* 0. YGOPro 风格全屏阶段切换横幅 (BATTLE PHASE / MAIN PHASE 飞入动画等) */}
      <PhaseBannerView
        phase={gameState.phase}
        turnNumber={gameState.turnNumber}
        activePlayerId={gameState.activePlayerId}
        myUserId={resolvedMyUserId}
      />

      {/* 1.5 开局手牌调度弹窗 (MulliganModal) */}
      <MulliganModal
        isOpen={gameState.phase === 'MULLIGAN_PHASE' && !Boolean(myPlayerState.hasMulliganed)}
        handCards={myHandCards}
        onConfirm={handleMulliganConfirm}
        isOpponentReady={Boolean(opponentPlayerState.hasMulliganed)}
      />

      {/* 调度完成等待对手提示条 */}
      {gameState.phase === 'MULLIGAN_PHASE' && Boolean(myPlayerState.hasMulliganed) && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-panel bg-elevated/95 border border-cobalt-border text-cobalt-ink text-caption flex items-center gap-3 shadow-float">
          <RefreshCw className="w-4 h-4 animate-spin text-cobalt-ink" />
          <span>手牌调度已确认！正在等待对手确认调度，稍后将自动开局...</span>
        </div>
      )}

      {/* 2. 效果处理决策窗口 */}
      {activePendingChoice && activePendingChoice.playerId === resolvedMyUserId && (
        <PendingChoiceModal
          key={activePendingChoice.id}
          choice={activePendingChoice}
          gameState={gameState}
          myUserId={resolvedMyUserId}
          onConfirm={handleChoiceConfirm}
          onCancel={handleChoiceCancel}
        />
      )}

      {/* 对手处理决策中的状态条 */}
      {Boolean(
        (activePendingChoice && activePendingChoice.playerId !== resolvedMyUserId) ||
        gameState.opponentPendingChoice
      ) && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-panel bg-elevated/95 border border-amber-border text-amber-ink text-caption flex items-center gap-2.5 shadow-float">
          <Clock className="w-4 h-4 text-amber-ink" />
          <span>
            {gameState.opponentPendingChoice?.effectType === 'OPPONENT_CONFIRM_REVEAL'
              ? '已公开卡牌！正在等待对手查阅确认，稍后将继续处理...'
              : '对手正在处理效果结算选择中，请稍候...'}
          </span>
        </div>
      )}

      {/* 3. 墓地卡牌清单弹窗（实时读取最新 gameState） */}
      <GraveyardModal
        isOpen={graveyardOwner !== null}
        onClose={handleCloseGraveyard}
        cards={graveyardOwner === 'OPPONENT' ? opponentGraveyardCards : myGraveyardCards}
        title={graveyardOwner === 'OPPONENT' ? '敌方墓地' : '我方墓地'}
        isFriendly={graveyardOwner === 'MY'}
        abilityOptionsByCardId={graveyardOwner === 'MY' ? zoneAbilityMap : undefined}
        nonHandActionsByCardId={graveyardOwner === 'MY' ? graveyardNonHandActions : undefined}
        onActivateAbility={handleCardActivateAbility}
        onNonHandPlay={handleNonHandPlay}
        onSelectCard={handleSelectGraveyardCard}
        onLongPress={handleInspectAndOpenModal}
      />

      {/* 4. 高清卡牌大图与完整效果检视弹窗 */}
      <CardDetailModal
        card={freshDetailCard}
        publicCards={gameState.publicCards}
        effectiveCost={
          freshDetailCard && freshDetailCard.zone === 'HAND'
            ? getCardEffectiveCost(gameState, resolvedMyUserId, freshDetailCard)
            : undefined
        }
        isOpen={isDetailModalOpen}
        onClose={handleCloseDetailModal}
      />

      {/* 5. 键盘快捷键帮助指南弹窗 */}
      <KeyboardShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={handleCloseShortcutsModal}
      />

      {/* 5.1 官方规则手册与新手指南弹窗 */}
      <RuleGuideModal
        isOpen={isRuleGuideModalOpen}
        onClose={handleCloseRuleGuideModal}
      />

      {/* 6. 双方费用区卡牌检视弹窗 */}
      <CostZoneModal
        isOpen={costModalState.isOpen}
        onClose={handleCloseCostModal}
        cards={costModalState.isOpponent ? opponentCostCards : myCostCards}
        availableCount={
          costModalState.isOpponent
            ? opponentPlayerState.availableOpenCostCount
            : myPlayerState.availableOpenCostCount
        }
        totalCount={
          costModalState.isOpponent
            ? opponentPlayerState.totalCostCount
            : myPlayerState.totalCostCount
        }
        hiddenCount={
          costModalState.isOpponent
            ? opponentPlayerState.hiddenCostCount
            : myPlayerState.hiddenCostCount
        }
        isOpponent={costModalState.isOpponent}
        manualCostSelection={costModalState.isOpponent ? false : manualCostSelection}
        selectedCostCardIds={costModalState.isOpponent ? undefined : selectedCostCardIds}
        mustPayHiddenFirst={costModalState.isOpponent ? false : mustPayHiddenFirst}
        onToggleManualCostSelection={
          costModalState.isOpponent ? undefined : handleToggleManualCostSelection
        }
        onToggleSelectCostCard={
          costModalState.isOpponent ? undefined : toggleCostCardSelection
        }
        onClearCostSelection={
          costModalState.isOpponent ? undefined : clearCostCardSelection
        }
        usableInstantCardIds={costModalState.isOpponent ? undefined : usableInstantCardIds}
        abilityOptionsByCardId={costModalState.isOpponent ? undefined : zoneAbilityMap}
        onUseInstant={costModalState.isOpponent ? undefined : handleUseInstant}
        onActivateAbility={costModalState.isOpponent ? undefined : handleCardActivateAbility}
        onInspectCard={setInspectedCard}
      />

      {/* 6.1 手选费用支付确认弹窗 (2.5 / BP03-080) */}
      <CostPaymentModal
        isOpen={Boolean(pendingCostPayment)}
        actionSummary={pendingCostPayment?.actionSummary || ''}
        requiredCost={pendingCostPayment?.requiredCost ?? 0}
        hasOptionalDiscount={pendingCostPayment?.hasOptionalDiscount}
        optionalDiscountLabel={pendingCostPayment?.optionalDiscountLabel}
        costCards={myCostCards}
        initialSelectedIds={selectedCostCardIds}
        mustPayHiddenFirst={mustPayHiddenFirst}
        onConfirm={handleConfirmCostPayment}
        onAutoPay={handleAutoPayCostPayment}
        onClose={handleCloseCostPaymentModal}
      />

      {/* 6.2 报告规则问题诊断弹窗 */}
      <ReportRuleIssueModal
        isOpen={isReportIssueModalOpen}
        onClose={handleCloseReportIssueModal}
        gameState={gameState}
        inspectedCard={freshInspectedCard}
        combatLogs={combatLogs}
      />

      {/* 6.3 移动端竖屏横屏游玩建议浮层 */}
      <LandscapePromptOverlay />

      {/* 6.4 角色/辅助机下方卡牌检视与操作弹窗 */}
      <UnderneathCardsModal
        isOpen={Boolean(underneathHost)}
        onClose={handleCloseUnderneathModal}
        hostCard={underneathHost}
        gameState={gameState}
        myUserId={resolvedMyUserId}
        isFriendly={underneathHost?.controllerPlayerId === resolvedMyUserId}
        usableInstantCardIds={usableInstantCardIds}
        onActivateAbility={handleCardActivateAbility}
        onUseInstant={handleUseInstant}
        onNonHandPlay={handleNonHandPlay}
        onInspectCard={handleInspectAndOpenModal}
      />

      {/* 6.5 自由时点协战搭档选择弹窗 (8.13) */}
      <AssistModal
        isOpen={Boolean(assistHost)}
        hostRole={assistHost}
        candidates={assistCandidates}
        myOrbs={myOrbs}
        onConfirm={handlePerformAssist}
        onClose={handleCloseAssistModal}
      />

      {/* 6.6 统一升变确认弹窗 (8.11) */}
      <AscensionModal
        isOpen={Boolean(ascensionModalState && activeAscensionPlan)}
        plan={activeAscensionPlan}
        gameState={gameState}
        myUserId={resolvedMyUserId}
        myAvailableCost={myPlayerState.availableOpenCostCount + myPlayerState.hiddenCostCount}
        initialTargetCardId={ascensionModalState?.initialTargetCardId}
        initialSlotIndex={ascensionModalState?.initialSlotIndex}
        onConfirm={handleAscensionConfirm}
        onClose={handleCloseAscensionModal}
      />

      {/* 6.7 确认投降弹窗 */}
      <Dialog
        open={isSurrenderDialogOpen}
        onClose={() => setIsSurrenderDialogOpen(false)}
        title="确认退出或投降"
        subtitle="SURRENDER CONFIRMATION"
        size="sm"
        blurBackdrop
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsSurrenderDialogOpen(false)}
            >
              留在战场继续
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setIsSurrenderDialogOpen(false);
                handleExitGame(true);
              }}
            >
              确认投降认输
            </Button>
          </div>
        }
      >
        <p className="text-caption text-fg-secondary leading-relaxed">
          对局仍在进行中。选择「确认投降认输」将立即判定本局败北并结束推演。若仅因网络波动暂时断开，对局房间将为您持续保留，直接刷新或重新进入即可无缝恢复。
        </p>
      </Dialog>

      {/* 7. 胜负公布结算弹窗 */}
      {gameOverResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="对局结算"
          className="fixed inset-0 bg-scrim/45 dark:bg-scrim/70 backdrop-blur-md flex items-center justify-center z-50 p-4 animate-in fade-in duration-base"
        >
          <div className="relative max-w-md w-full p-8 rounded-dialog overflow-hidden border border-hairline-primary bg-elevated flex flex-col items-center text-center shadow-float animate-in zoom-in-95 duration-fast">
            <div
              className={`absolute inset-x-0 top-0 h-1 ${
                gameOverResult.winnerId === resolvedMyUserId ? 'bg-amber' : 'bg-vermilion'
              }`}
            />

            <div
              className={`w-16 h-16 rounded-panel flex items-center justify-center mb-4 border ${
                gameOverResult.winnerId === resolvedMyUserId
                  ? 'bg-amber-soft text-amber-ink border-amber-border'
                  : 'bg-vermilion-soft text-vermilion-ink border-vermilion-border'
              }`}
            >
              <Trophy className="w-8 h-8" />
            </div>

            <div className="text-micro font-display uppercase tracking-widest text-fg-muted mb-1">
              {gameOverResult.isDraw
                ? 'OPERATION DRAW'
                : gameOverResult.winnerId === resolvedMyUserId
                ? 'MISSION ACCOMPLISHED'
                : 'CONNECTION TERMINATED'}
            </div>

            <h2 className="text-title font-bold text-fg mb-2">
              {gameOverResult.isDraw
                ? '对局平局 (1.2.3)'
                : gameOverResult.winnerId === resolvedMyUserId
                ? '作战胜利'
                : '作战失败'}
            </h2>

            <p className="text-caption text-fg-muted mb-6 leading-relaxed">
              {gameOverResult.reason}
            </p>

            <Button
              variant="cobalt"
              size="lg"
              onClick={() => handleExitGame(false)}
              className="w-full"
            >
              返回房间大厅
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
