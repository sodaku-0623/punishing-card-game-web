'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouteId } from '@/lib/route-id';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Coins,
  Eye,
  Hand,
  Info,
  Layers,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SkipBack,
  SkipForward,
  Terminal,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import type { CardInstance, PublicGameState } from '@zhanshuang/shared';
import { apiUrl } from '@/lib/api';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { getDisplayStats } from '@/lib/card-stats';
import { getSlotOccupancy } from '@/lib/battle-actions';
import { formatCombatLogEvent, formatPhaseLabel } from '@/lib/combat-log';
import {
  buildReplayTimeline,
  projectReplayBoardPerspective,
  resolveVisibleInspectedCard,
  type ReplayDataPayload,
  type ReplayPov,
  type ReplaySideSnapshot,
  type ReplayTimelineResult,
} from '@/lib/replay-engine';
import { CardDetailPanel } from '@/components/game/CardDetailPanel';
import { SignalOrbQueueView } from '@/components/game/SignalOrbQueueView';
import { ErosionBar } from '@/components/game/ErosionBar';
import {
  AppShell,
  Badge,
  Button,
  HudBrackets,
  HudCounter,
  Panel,
} from '@/components/ui';

function ReplaySideHeader({
  side,
  label,
  isActive,
  isWinner,
}: {
  side: ReplaySideSnapshot;
  label: string;
  isActive: boolean;
  isWinner: boolean;
}) {
  const isTopAccent = side.seatOrder === 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border border-line bg-ink-900/90 text-caption">
      <div className="flex items-center gap-2 min-w-0">
        <span
          className={`px-1.5 py-px border font-num text-hud font-bold ${
            isTopAccent
              ? 'border-crimson-500/60 bg-crimson-500/15 text-crimson-400'
              : 'border-teal-400/60 bg-teal-400/15 text-teal-400'
          }`}
        >
          {label}
        </span>
        <span className="font-semibold text-fg truncate max-w-[120px]">{side.playerId}</span>
        {isActive && (
          <Badge variant="teal" className="text-hud">
            行动回合
          </Badge>
        )}
        {isWinner && (
          <Badge variant="gold" className="text-hud">
            <Trophy className="w-3 h-3 mr-0.5" />
            胜者
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 font-num tabular-nums text-hud text-fg-secondary">
        <span className="flex items-center gap-1" title="手牌数量">
          <Hand className="w-3 h-3 text-teal-400" />
          手牌 {side.handCount}
        </span>
        <span className="flex items-center gap-1" title="牌组剩余">
          <Layers className="w-3 h-3 text-fg-muted" />
          牌组 {side.deckCount}
        </span>
        <span className="flex items-center gap-1" title="墓地张数">
          <Archive className="w-3 h-3 text-fg-muted" />
          墓地 {side.graveyardCards.length}
        </span>
        <span className="flex items-center gap-1 text-gold-300" title="费用区可用明费/总费与暗费">
          <Coins className="w-3 h-3" />
          费用 {side.playerState?.availableOpenCostCount ?? 0}/{side.playerState?.totalCostCount ?? 0}
          {(side.playerState?.hiddenCostCount ?? 0) > 0 && (
            <span className="text-steel-300 flex items-center gap-0.5">
              <Moon className="w-2.5 h-2.5" />
              暗{side.playerState.hiddenCostCount}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function ReplayBattlefieldRow({
  side,
  publicState,
  selectedCardId,
  onSelectCard,
}: {
  side: ReplaySideSnapshot;
  publicState: PublicGameState;
  selectedCardId?: string | null;
  onSelectCard: (card: CardInstance) => void;
}) {
  const publicCards = publicState.publicCards || {};
  return (
    <div className="grid grid-cols-5 gap-2">
      {[0, 1, 2, 3, 4].map((slotIdx) => {
        const slot = side.slots.find((s) => s.slotIndex === slotIdx) ?? { slotIndex: slotIdx };
        const occ = getSlotOccupancy(slot, publicCards);
        const card = occ.card;
        const def = card ? findCardByNumberOrId(card.cardNumber || card.cardId) : undefined;
        const stats = card ? getDisplayStats(card, def) : null;
        const equipIds = card
          ? Array.from(
              new Set(
                [card.attachedEquipmentId, ...(card.extraAttachedEquipmentIds ?? [])].filter(
                  (id): id is string => Boolean(id)
                )
              )
            )
          : [];
        const partnerCard = card?.partnerCardId ? publicCards[card.partnerCardId] : undefined;
        const partnerDef = partnerCard
          ? findCardByNumberOrId(partnerCard.cardNumber || partnerCard.cardId)
          : undefined;
        const underneathCount = card?.underneathCardIds?.length ?? 0;
        const isSelected = Boolean(card && selectedCardId === card.instanceId);

        if (!card) {
          return (
            <div
              key={slotIdx}
              className="aspect-[3/4] border border-line bg-ink-900/50 flex items-center justify-center text-hud font-num text-fg-disabled"
            >
              0{slotIdx + 1}
            </div>
          );
        }

        return (
          <button
            key={slotIdx}
            type="button"
            onClick={() => onSelectCard(card)}
            aria-label={`查看卡位 ${slotIdx + 1} ${def?.name || card.cardNumber}`}
            className={`relative aspect-[3/4] border p-1 bg-ink-950/90 flex flex-col justify-between text-left transition-colors cursor-pointer overflow-hidden ${
              isSelected
                ? 'border-teal-400 ring-1 ring-teal-400'
                : 'border-line-strong hover:border-teal-400/70'
            }`}
          >
            <div className="relative flex-1 w-full overflow-hidden rounded-card bg-ink-900">
              {def?.imageUrl ? (
                <img
                  src={getCardThumbnailUrl(def.imageUrl, def.cardNumber)}
                  onError={(e) => handleThumbnailError(e, def.imageUrl)}
                  alt={def.name}
                  className={`w-full h-full object-cover transition-transform duration-fast ${
                    !card.isReady ? 'rotate-90 scale-75 brightness-75' : ''
                  }`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-hud font-num text-fg-muted">
                  {card.cardNumber}
                </div>
              )}

              <div className="absolute top-0.5 left-0.5 flex flex-col gap-0.5">
                {!card.isReady && (
                  <span className="px-1 bg-ink-950/90 border border-gold-300/60 text-gold-300 text-hud">
                    横
                  </span>
                )}
                {card.isFrozen && (
                  <span className="px-1 bg-ink-950/90 border border-teal-400/60 text-teal-400 text-hud">
                    冰
                  </span>
                )}
                {occ.kind === 'ASSIST' && (
                  <span className="px-1 bg-ink-950/90 border border-teal-400/60 text-teal-400 text-hud">
                    辅
                  </span>
                )}
                {occ.kind === 'STANDALONE_EQUIPMENT' && (
                  <span className="px-1 bg-ink-950/90 border border-gold-300/60 text-gold-300 text-hud">
                    装
                  </span>
                )}
              </div>

              {underneathCount > 0 && (
                <span className="absolute top-0.5 right-0.5 px-1 bg-ink-950/90 border border-steel-300/60 text-steel-300 text-hud font-num">
                  下{underneathCount}
                </span>
              )}
            </div>

            <div className="pt-1 space-y-0.5 w-full">
              <div className="text-hud font-semibold text-fg truncate">
                {def?.name || card.cardNumber}
              </div>
              {stats && occ.kind === 'ROLE' && (
                <div className="flex items-center justify-between text-hud font-num tabular-nums">
                  <span className="text-teal-400">{stats.pp}</span>
                  <span className="text-gold-300">DP {stats.dp}</span>
                </div>
              )}
              {(equipIds.length > 0 || partnerCard) && (
                <div className="flex items-center gap-1 flex-wrap text-hud">
                  {equipIds.length > 0 && (
                    <span className="px-1 bg-gold-300/15 border border-gold-300/40 text-gold-300 flex items-center gap-0.5">
                      <Shield className="w-2.5 h-2.5" />
                      {equipIds.length}
                    </span>
                  )}
                  {partnerCard && (
                    <span
                      className="px-1 bg-teal-400/15 border border-teal-400/40 text-teal-400 flex items-center gap-0.5 truncate max-w-full"
                      title={partnerDef?.name || partnerCard.cardNumber}
                    >
                      <Users className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{partnerDef?.name || '搭档'}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function ReplayHandStrip({
  side,
  onSelectCard,
}: {
  side: ReplaySideSnapshot;
  onSelectCard: (card: CardInstance) => void;
}) {
  if (!side.isHandVisible) {
    return (
      <div className="flex items-center gap-1 px-2 py-1 border border-line bg-ink-950/70 text-hud text-fg-muted">
        <span>手牌（隐藏）：</span>
        <div className="flex items-center gap-1">
          {Array.from({ length: Math.min(side.handCount, 7) }).map((_, i) => (
            <span key={i} className="w-3 h-4 rounded-card bg-ink-850 border border-line-strong" />
          ))}
        </div>
        <span className="font-num ml-1">{side.handCount} 张</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto px-2 py-1 border border-line bg-ink-950/70">
      <span className="text-hud text-fg-muted shrink-0">手牌：</span>
      {side.handCards.length === 0 ? (
        <span className="text-hud text-fg-disabled">空</span>
      ) : (
        side.handCards.map((c) => {
          const def = findCardByNumberOrId(c.cardNumber || c.cardId);
          return (
            <button
              key={c.instanceId}
              type="button"
              onClick={() => onSelectCard(c)}
              className="px-1.5 py-0.5 border border-line bg-ink-900 hover:border-teal-400 text-hud text-fg-secondary hover:text-fg shrink-0 cursor-pointer transition-colors"
            >
              {def?.name || c.cardNumber}
            </button>
          );
        })
      )}
    </div>
  );
}

export default function GameReplayPage() {
  const gameId = useRouteId();

  const [replayData, setReplayData] = useState<ReplayDataPayload | null>(null);
  const [timeline, setTimeline] = useState<ReplayTimelineResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [pov, setPov] = useState<ReplayPov>('GOD');
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<number>(1);
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchAndBuild = async () => {
      setLoading(true);
      setFetchError(null);
      setReplayData(null);
      setTimeline(null);
      setCurrentStep(0);
      setIsPlaying(false);
      setInspectedCard(null);
      try {
        const res = await fetch(apiUrl(`/api/replay/${encodeURIComponent(gameId)}`));
        if (!res.ok) {
          if (!cancelled) {
            setFetchError(
              res.status === 404
                ? '未找到对应已结束对局的回放记录（进行中对局不开放回放）。'
                : `加载回放失败 (HTTP ${res.status})`
            );
          }
          return;
        }
        const json = await res.json();
        if (!json?.success || !json.data) {
          if (!cancelled) setFetchError(json?.error || '回放数据格式无效');
          return;
        }
        const data = json.data as ReplayDataPayload;
        if (cancelled) return;
        setReplayData(data);

        const built = await buildReplayTimeline(data);
        if (!cancelled) {
          setTimeline(built);
        }
      } catch (err) {
        if (!cancelled) {
          setFetchError(err instanceof Error ? err.message : '网络请求失败，无法加载回放');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchAndBuild();
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const isSimulated = timeline?.mode === 'ENGINE_SIMULATED' && timeline.steps.length > 0;
  const totalSteps = isSimulated
    ? timeline!.steps.length
    : replayData?.events?.length ?? 0;

  useEffect(() => {
    if (isPlaying && totalSteps > 1) {
      const intervalMs = Math.max(250, 1000 / playSpeed);
      timerRef.current = setInterval(() => {
        setCurrentStep((prev) => {
          if (prev >= totalSteps - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, intervalMs);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isPlaying, playSpeed, totalSteps]);

  const sortedPlayers = useMemo(
    () => [...(replayData?.players ?? [])].sort((a, b) => a.seatOrder - b.seatOrder),
    [replayData?.players]
  );
  const p1Record = sortedPlayers[0];
  const p2Record = sortedPlayers[1];

  const activeSimStep = useMemo(() => {
    if (!isSimulated || !timeline) return null;
    return timeline.steps[Math.min(currentStep, timeline.steps.length - 1)] ?? null;
  }, [isSimulated, timeline, currentStep]);

  const boardPerspective = useMemo(() => {
    if (!activeSimStep || !timeline) return null;
    return projectReplayBoardPerspective(
      activeSimStep.rawState,
      pov,
      timeline.p1Id,
      timeline.p2Id,
      timeline.sanitizeStateForPlayer
    );
  }, [activeSimStep, timeline, pov]);

  const activeInspectedCard = useMemo(
    () => resolveVisibleInspectedCard(inspectedCard, boardPerspective, pov),
    [inspectedCard, boardPerspective, pov]
  );

  const playerNamesMap = useMemo(() => {
    const map: Record<string, string> = {};
    if (p1Record?.userId) map[p1Record.userId] = `P1(${p1Record.userId.slice(0, 8)})`;
    if (p2Record?.userId) map[p2Record.userId] = `P2(${p2Record.userId.slice(0, 8)})`;
    return map;
  }, [p1Record, p2Record]);

  const cardLookupForStep = useMemo(() => {
    const cards = activeSimStep?.rawState.cards;
    return (idOrNum: string) => {
      const c = cards?.[idOrNum];
      if (c) return findCardByNumberOrId(c.cardNumber || c.cardId)?.name;
      return findCardByNumberOrId(idOrNum)?.name;
    };
  }, [activeSimStep]);

  const stepEventsSummary = useMemo(() => {
    if (isSimulated && activeSimStep) {
      return activeSimStep.events.map((evt) =>
        formatCombatLogEvent(evt, {
          playerNames: playerNamesMap,
          cardNameLookup: cardLookupForStep,
        })
      );
    }
    const evt = replayData?.events?.[currentStep];
    if (!evt) return [];
    return [
      formatCombatLogEvent(evt.payload, {
        playerNames: playerNamesMap,
        cardNameLookup: cardLookupForStep,
      }),
    ];
  }, [isSimulated, activeSimStep, replayData?.events, currentStep, playerNamesMap, cardLookupForStep]);

  const handleStepForward = () => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.min(Math.max(0, totalSteps - 1), prev + 1));
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const handleReset = () => {
    setIsPlaying(false);
    setCurrentStep(0);
  };

  if (loading) {
    return (
      <AppShell className="flex flex-col items-center justify-center py-24 text-center">
        <Activity className="w-8 h-8 text-crimson-500 animate-spin mb-4" />
        <h2 className="text-title-sm font-semibold text-fg">正在加载真实引擎回放推演...</h2>
        <p className="text-caption text-fg-muted mt-1">
          读取对局 RNG Seed、双方卡表与行动序列并重建逐帧状态
        </p>
      </AppShell>
    );
  }

  if (!replayData) {
    return (
      <AppShell className="flex flex-col items-center justify-center py-24 text-center">
        <Info className="w-12 h-12 text-crimson-400 mb-4" />
        <h2 className="text-title font-bold text-fg mb-2">未找到回放档案</h2>
        <p className="text-body-sm text-fg-secondary max-w-md mb-6">
          {fetchError || `无法检视对局 ID 为 ${gameId} 的录像。`}
        </p>
        <Link href="/history">
          <Button variant="secondary" size="md">
            <ArrowLeft className="w-4 h-4" />
            <span>返回战局记录列表</span>
          </Button>
        </Link>
      </AppShell>
    );
  }

  const isAtFinalStep = currentStep >= Math.max(0, totalSteps - 1);
  const simState = boardPerspective?.publicState;

  return (
    <AppShell wide className="space-y-5">
      {/* 顶栏 */}
      <header className="border-b border-line pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pgr-enter">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-caption text-fg-muted">
            <Link href="/history" className="hover:text-fg transition-colors inline-flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回战局归档</span>
            </Link>
            <span>/</span>
            <span className="font-num text-fg-secondary">{replayData.game.id}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-title font-bold text-fg">确定性战局全景回放器</h1>
            <Badge variant="neutral" className="font-num">
              SEED: {replayData.game.rngSeed}
            </Badge>
            {isSimulated ? (
              <Badge variant="teal">真实引擎逐帧重演</Badge>
            ) : (
              <Badge variant="gold">真实事件时间线模式</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSimulated && (
            <div
              role="group"
              aria-label="回放观察视角"
              className="flex items-center border border-line bg-ink-900 text-caption"
            >
              {(
                [
                  { key: 'GOD', label: '上帝视角' },
                  { key: 'P0', label: 'P1 视角' },
                  { key: 'P1', label: 'P2 视角' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={pov === item.key}
                  onClick={() => {
                    setPov(item.key);
                    setInspectedCard(null);
                  }}
                  className={`px-2.5 py-1.5 flex items-center gap-1 cursor-pointer transition-colors ${
                    pov === item.key
                      ? 'bg-teal-400/20 text-teal-400 font-semibold'
                      : 'text-fg-secondary hover:text-fg'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          )}

          <Link href={`/game/${encodeURIComponent(replayData.game.id)}`}>
            <Button variant="secondary" size="sm">
              <span>前往对局地址</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </header>

      {/* 降级提示条（历史无 deckCardNumbers 的自定义卡组对局） */}
      {!isSimulated && timeline?.fallbackReason && (
        <div
          role="status"
          className="px-4 py-3 border border-gold-300/60 bg-gold-300/10 text-gold-300 text-caption flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{timeline.fallbackReason}</span>
        </div>
      )}

      {/* 终局结果横幅 */}
      {(isAtFinalStep || !isSimulated) && (replayData.game.winnerUserId || replayData.game.isDraw) && (
        <div className="px-4 py-2.5 border border-crimson-500/60 bg-crimson-500/10 flex flex-wrap items-center justify-between gap-2 text-caption">
          <div className="flex items-center gap-2 text-fg font-semibold">
            <Trophy className="w-4 h-4 text-gold-300" />
            <span>
              {replayData.game.isDraw
                ? '终局结果：双方平局 (1.2.3)'
                : `终局胜者：${replayData.game.winnerUserId}`}
            </span>
          </div>
          {replayData.game.finishReason && (
            <span className="text-fg-secondary">{replayData.game.finishReason}</span>
          )}
        </div>
      )}

      {/* 主控台 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 左侧真实战场与播放控制 */}
        <section className="lg:col-span-8 space-y-4">
          {/* 对局回合/阶段/步骤摘要条 */}
          <div className="border border-line bg-ink-850 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-caption">
              {simState ? (
                <>
                  <span className="px-2 py-0.5 bg-ink-950 border border-line font-num font-bold text-teal-400">
                    回合 {simState.turnNumber}
                  </span>
                  <span className="px-2 py-0.5 bg-ink-950 border border-line text-fg font-semibold">
                    {formatPhaseLabel(simState.phase)}
                  </span>
                  <span className="text-fg-muted">
                    当前行动：{playerNamesMap[simState.activePlayerId] || simState.activePlayerId}
                  </span>
                </>
              ) : (
                <span className="text-fg-secondary">
                  {p1Record?.userId || 'P1'} ({p1Record?.deckId || '-'}) VS{' '}
                  {p2Record?.userId || 'P2'} ({p2Record?.deckId || '-'})
                </span>
              )}
            </div>
            <HudCounter
              current={totalSteps > 0 ? currentStep + 1 : 0}
              total={totalSteps}
              prefix="STEP"
            />
          </div>

          {isSimulated && boardPerspective && simState ? (
            <div className="relative border border-line bg-arena-surface p-4 space-y-3 overflow-hidden">
              <HudBrackets color="steel" />
              <div aria-hidden="true" className="absolute top-0 inset-x-0 h-px bg-crimson-500/30" />
              <div aria-hidden="true" className="absolute bottom-0 inset-x-0 h-px bg-teal-400/30" />

              {/* 上半区玩家 */}
              <div className="space-y-2">
                <ReplaySideHeader
                  side={boardPerspective.topSide}
                  label={boardPerspective.topSide.seatOrder === 0 ? 'P1' : 'P2'}
                  isActive={simState.activePlayerId === boardPerspective.topSide.playerId}
                  isWinner={replayData.game.winnerUserId === boardPerspective.topSide.playerId}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <ErosionBar
                    current={boardPerspective.topSide.playerState?.erosionCount ?? 0}
                    playerName={boardPerspective.topSide.seatOrder === 0 ? 'P1' : 'P2'}
                    isOpponent={boardPerspective.topSide.seatOrder === 1}
                    compact
                  />
                  <SignalOrbQueueView
                    orbs={boardPerspective.topSide.orbCards}
                    selectedOrbIds={[]}
                    isOpponent={pov !== 'GOD'}
                    compact
                    onInspectCard={setInspectedCard}
                  />
                </div>
                <ReplayHandStrip side={boardPerspective.topSide} onSelectCard={setInspectedCard} />
                <ReplayBattlefieldRow
                  side={boardPerspective.topSide}
                  publicState={simState}
                  selectedCardId={activeInspectedCard?.instanceId}
                  onSelectCard={setInspectedCard}
                />
              </div>

              {/* 中场当前步行动与产出事件摘要 */}
              <div className="px-4 py-2.5 bg-ink-900/95 border border-line-strong text-caption space-y-1">
                <div className="flex items-center justify-between gap-2 text-hud text-crimson-400 font-num">
                  <span className="flex items-center gap-1">
                    <Zap className="w-3 h-3" />
                    {activeSimStep?.action
                      ? `STEP ${activeSimStep.step} · ${activeSimStep.action.actionType} (${
                          playerNamesMap[activeSimStep.action.playerId] || activeSimStep.action.playerId
                        })`
                      : 'STEP 0 · 开局初始状态'}
                  </span>
                  {simState.currentCombat && (
                    <span className="text-gold-300">
                      交战步骤：{formatPhaseLabel(simState.phase)}
                    </span>
                  )}
                </div>
                {stepEventsSummary.length === 0 ? (
                  <div className="text-fg-muted">无状态变更事件</div>
                ) : (
                  <div className="space-y-0.5 text-fg-secondary">
                    {stepEventsSummary.slice(0, 4).map((line, i) => (
                      <div key={i} className="truncate">
                        {line}
                      </div>
                    ))}
                    {stepEventsSummary.length > 4 && (
                      <div className="text-hud text-fg-muted">
                        另有 {stepEventsSummary.length - 4} 条关联事件…
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 下半区玩家 */}
              <div className="space-y-2">
                <ReplayBattlefieldRow
                  side={boardPerspective.bottomSide}
                  publicState={simState}
                  selectedCardId={activeInspectedCard?.instanceId}
                  onSelectCard={setInspectedCard}
                />
                <ReplayHandStrip side={boardPerspective.bottomSide} onSelectCard={setInspectedCard} />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <ErosionBar
                    current={boardPerspective.bottomSide.playerState?.erosionCount ?? 0}
                    playerName={boardPerspective.bottomSide.seatOrder === 0 ? 'P1' : 'P2'}
                    isOpponent={boardPerspective.bottomSide.seatOrder === 1}
                    compact
                  />
                  <SignalOrbQueueView
                    orbs={boardPerspective.bottomSide.orbCards}
                    selectedOrbIds={[]}
                    isOpponent={false}
                    compact
                    onInspectCard={setInspectedCard}
                  />
                </div>
                <ReplaySideHeader
                  side={boardPerspective.bottomSide}
                  label={boardPerspective.bottomSide.seatOrder === 0 ? 'P1' : 'P2'}
                  isActive={simState.activePlayerId === boardPerspective.bottomSide.playerId}
                  isWinner={replayData.game.winnerUserId === boardPerspective.bottomSide.playerId}
                />
              </div>
            </div>
          ) : (
            /* 降级：仅展示真实记录事件聚焦卡（绝不虚构棋盘） */
            <Panel title="真实记录事件聚焦" subtitle="RECORDED EVENT DETAIL">
              <div className="space-y-2 text-caption">
                <div className="font-num text-crimson-400">
                  {replayData.events[currentStep]
                    ? `EVENT #${replayData.events[currentStep]!.seq} // ${
                        replayData.events[currentStep]!.eventType
                      }`
                    : '暂无事件记录'}
                </div>
                <div className="text-body-sm text-fg">
                  {stepEventsSummary[0] || '当前步骤无可展示事件'}
                </div>
              </div>
            </Panel>
          )}

          {/* 播放控制条 */}
          <Panel className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="font-num tabular-nums text-caption text-fg-muted">00</span>
              <input
                type="range"
                min="0"
                max={Math.max(0, totalSteps - 1)}
                value={currentStep}
                aria-label="回放时间轴"
                onChange={(e) => {
                  setIsPlaying(false);
                  setCurrentStep(Number(e.target.value));
                }}
                className="flex-1 accent-crimson-500 cursor-pointer"
              />
              <span className="font-num tabular-nums text-caption text-fg">
                {String(Math.max(0, totalSteps - 1)).padStart(2, '0')}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  variant="icon"
                  size="md"
                  onClick={handleReset}
                  aria-label="回到开局"
                  title="回到开局"
                >
                  <RotateCcw className="w-4 h-4" />
                </Button>
                <Button
                  variant="icon"
                  size="md"
                  onClick={handleStepBack}
                  disabled={currentStep <= 0}
                  aria-label="上一步"
                  title="上一步"
                >
                  <SkipBack className="w-4 h-4" />
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  disabled={totalSteps <= 1}
                  onClick={() => setIsPlaying(!isPlaying)}
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>{isPlaying ? '暂停' : '播放'}</span>
                </Button>
                <Button
                  variant="icon"
                  size="md"
                  onClick={handleStepForward}
                  disabled={currentStep >= totalSteps - 1}
                  aria-label="下一步"
                  title="下一步"
                >
                  <SkipForward className="w-4 h-4" />
                </Button>
              </div>

              <div className="flex items-center gap-1 font-num text-caption">
                {[0.5, 1, 2, 4].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setPlaySpeed(spd)}
                    className={`h-7 px-2.5 border transition-colors cursor-pointer ${
                      playSpeed === spd
                        ? 'border-crimson-500 bg-crimson-500/20 text-fg font-semibold'
                        : 'border-line bg-ink-900 text-fg-muted hover:text-fg'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </Panel>
        </section>

        {/* 右侧：卡牌检视器 + 步进时间线 */}
        <div className="lg:col-span-4 space-y-4">
          {isSimulated && (
            <CardDetailPanel
              card={activeInspectedCard}
              publicCards={simState?.publicCards}
            />
          )}

          <Panel
            title={isSimulated ? '行动与重演步骤流' : '真实事件审计流'}
            subtitle={isSimulated ? 'REPLAY TIMELINE' : 'AUDIT EVENT STREAM'}
            headerRight={
              <span className="font-num tabular-nums text-caption text-fg-muted">
                {currentStep + (totalSteps > 0 ? 1 : 0)} / {totalSteps}
              </span>
            }
            padded={false}
          >
            <div className="h-[420px] overflow-y-auto divide-y divide-line">
              {isSimulated && timeline
                ? timeline.steps.map((stepEntry, idx) => {
                    const isCurrent = idx === currentStep;
                    const primarySummary =
                      stepEntry.events.length > 0
                        ? formatCombatLogEvent(stepEntry.events[0]!, {
                            playerNames: playerNamesMap,
                            cardNameLookup: cardLookupForStep,
                          })
                        : '无附加事件';
                    return (
                      <button
                        key={stepEntry.step}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setCurrentStep(idx);
                        }}
                        className={`w-full text-left px-4 py-2.5 border-l-2 transition-colors duration-fast cursor-pointer ${
                          isCurrent
                            ? 'border-crimson-500 bg-ink-700 text-fg'
                            : 'border-transparent bg-ink-850 text-fg-secondary hover:bg-ink-800 hover:text-fg'
                        }`}
                      >
                        <div className="flex items-center justify-between text-caption mb-0.5">
                          <span className="font-num font-semibold text-crimson-400 flex items-center gap-1.5">
                            <Terminal className="w-3 h-3" />
                            #{String(stepEntry.step).padStart(2, '0')}
                          </span>
                          <span className="font-display text-hud uppercase text-fg-muted">
                            {stepEntry.action ? stepEntry.action.actionType : 'INIT'}
                          </span>
                        </div>
                        <div className="text-caption text-fg-muted truncate">
                          {primarySummary}
                        </div>
                      </button>
                    );
                  })
                : (replayData.events || []).map((evt, idx) => {
                    const isCurrent = idx === currentStep;
                    return (
                      <button
                        key={evt.seq}
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          setCurrentStep(idx);
                        }}
                        className={`w-full text-left px-4 py-2.5 border-l-2 transition-colors duration-fast cursor-pointer ${
                          isCurrent
                            ? 'border-crimson-500 bg-ink-700 text-fg'
                            : 'border-transparent bg-ink-850 text-fg-secondary hover:bg-ink-800 hover:text-fg'
                        }`}
                      >
                        <div className="flex items-center justify-between text-caption mb-0.5">
                          <span className="font-num font-semibold text-crimson-400 flex items-center gap-1.5">
                            <Terminal className="w-3 h-3" />
                            #{String(evt.seq).padStart(2, '0')}
                          </span>
                          <span className="font-display text-hud uppercase text-fg-muted">
                            {evt.eventType}
                          </span>
                        </div>
                        <div className="text-caption text-fg-muted truncate">
                          {formatCombatLogEvent(evt.payload, {
                            playerNames: playerNamesMap,
                          })}
                        </div>
                      </button>
                    );
                  })}
            </div>
          </Panel>
        </div>
      </div>
    </AppShell>
  );
}
