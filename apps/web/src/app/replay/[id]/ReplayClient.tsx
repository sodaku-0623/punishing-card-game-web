'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouteId } from '@/lib/route-id';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Info,
  Trophy,
} from 'lucide-react';
import type { CardInstance } from '@zhanshuang/shared';
import { apiUrl } from '@/lib/api';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { formatCombatLogEvent, formatPhaseLabel } from '@/lib/combat-log';
import {
  buildReplayTimeline,
  projectReplayBoardPerspective,
  resolveVisibleInspectedCard,
  type ReplayDataPayload,
  type ReplayPov,
  type ReplayTimelineResult,
} from '@/lib/replay-engine';
import {
  extractReplayKeyMoments,
  groupReplayTurns,
} from '@/lib/replay-analysis';
import { useReplayHotkeys } from '@/hooks/useReplayHotkeys';
import { useTheme } from '@/lib/theme-context';
import { ReplayTopBar } from '@/components/replay/ReplayTopBar';
import { ReplayArenaBoard } from '@/components/replay/ReplayArenaBoard';
import { ReplayTransportBar } from '@/components/replay/ReplayTransportBar';
import { ReplayAnalysisDock } from '@/components/replay/ReplayAnalysisDock';
import {
  AppShell,
  Button,
  HudCounter,
  Panel,
} from '@/components/ui';

const POV_CYCLE: ReplayPov[] = ['GOD', 'P0', 'P1'];

export default function GameReplayPage() {
  const gameId = useRouteId();
  const { toggleTheme } = useTheme();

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

  const prevSimStep = useMemo(() => {
    if (!isSimulated || !timeline || currentStep <= 0) return null;
    return timeline.steps[Math.min(currentStep - 1, timeline.steps.length - 1)] ?? null;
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

  const cardLookupForStep = useCallback(
    (idOrNum: string) => {
      const c = activeSimStep?.rawState.cards?.[idOrNum];
      if (c) return findCardByNumberOrId(c.cardNumber || c.cardId)?.name;
      return findCardByNumberOrId(idOrNum)?.name;
    },
    [activeSimStep]
  );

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

  const keyMoments = useMemo(
    () =>
      isSimulated && timeline
        ? extractReplayKeyMoments(timeline.steps, playerNamesMap)
        : [],
    [isSimulated, timeline, playerNamesMap]
  );

  const turnSummaries = useMemo(
    () => (isSimulated && timeline ? groupReplayTurns(timeline.steps) : []),
    [isSimulated, timeline]
  );

  const currentTurnIdx = useMemo(
    () =>
      turnSummaries.findIndex(
        (t) => currentStep >= t.startStep && currentStep <= t.endStep
      ),
    [turnSummaries, currentStep]
  );

  const handleSeekStep = useCallback((step: number) => {
    setIsPlaying(false);
    setCurrentStep(Math.max(0, step));
  }, []);

  const handleStepForward = useCallback(() => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.min(Math.max(0, totalSteps - 1), prev + 1));
  }, [totalSteps]);

  const handleStepBack = useCallback(() => {
    setIsPlaying(false);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  }, []);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    setCurrentStep(0);
  }, []);

  const handleJumpEnd = useCallback(() => {
    setIsPlaying(false);
    setCurrentStep(Math.max(0, totalSteps - 1));
  }, [totalSteps]);

  const handleTurnPrev = useCallback(() => {
    if (turnSummaries.length === 0) return;
    setIsPlaying(false);
    const curTurn = turnSummaries[currentTurnIdx];
    if (curTurn && currentStep > curTurn.startStep) {
      setCurrentStep(curTurn.startStep);
    } else if (currentTurnIdx > 0) {
      setCurrentStep(turnSummaries[currentTurnIdx - 1]!.startStep);
    }
  }, [turnSummaries, currentTurnIdx, currentStep]);

  const handleTurnNext = useCallback(() => {
    if (turnSummaries.length === 0) return;
    setIsPlaying(false);
    if (currentTurnIdx >= 0 && currentTurnIdx < turnSummaries.length - 1) {
      setCurrentStep(turnSummaries[currentTurnIdx + 1]!.startStep);
    }
  }, [turnSummaries, currentTurnIdx]);

  const handleChangePov = useCallback((nextPov: ReplayPov) => {
    setPov(nextPov);
    setInspectedCard(null);
  }, []);

  const handleCyclePov = useCallback(() => {
    if (!isSimulated) return;
    const idx = POV_CYCLE.indexOf(pov);
    const next = POV_CYCLE[(idx + 1) % POV_CYCLE.length]!;
    handleChangePov(next);
  }, [isSimulated, pov, handleChangePov]);

  const handleTogglePlay = useCallback(() => {
    if (totalSteps <= 1) return;
    setIsPlaying((prev) => !prev);
  }, [totalSteps]);

  useReplayHotkeys({
    enabled: Boolean(replayData),
    onTogglePlay: handleTogglePlay,
    onStepPrev: handleStepBack,
    onStepNext: handleStepForward,
    onJumpStart: handleReset,
    onJumpEnd: handleJumpEnd,
    onTurnPrev: handleTurnPrev,
    onTurnNext: handleTurnNext,
    onCyclePov: handleCyclePov,
    onSetSpeed: setPlaySpeed,
    onToggleTheme: toggleTheme,
  });

  if (loading) {
    return (
      <AppShell className="flex flex-col items-center justify-center py-24 text-center">
        <Activity className="w-8 h-8 text-cobalt-ink animate-spin mb-4" />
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
        <Info className="w-12 h-12 text-vermilion-ink mb-4" />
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
  const canTurnPrev =
    turnSummaries.length > 0 &&
    (currentTurnIdx > 0 ||
      Boolean(turnSummaries[currentTurnIdx] && currentStep > turnSummaries[currentTurnIdx]!.startStep));
  const canTurnNext =
    currentTurnIdx >= 0 && currentTurnIdx < turnSummaries.length - 1;

  return (
    <div className="min-h-dvh bg-board bg-board-grid text-fg font-sans">
      <div className="max-w-shell-wide mx-auto px-3 sm:px-6 py-2.5 space-y-2.5">
        <ReplayTopBar
          gameId={replayData.game.id}
          rngSeed={replayData.game.rngSeed}
          isSimulated={isSimulated}
          pov={pov}
          onChangePov={handleChangePov}
        />

        {/* 降级提示条（历史无 deckCardNumbers 的自定义卡组对局） */}
        {!isSimulated && timeline?.fallbackReason && (
          <div
            role="status"
            className="px-4 py-3 rounded-panel border border-amber-border bg-amber-soft text-amber-ink text-caption flex items-center gap-2.5 shadow-ceramic"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{timeline.fallbackReason}</span>
          </div>
        )}

        {/* 终局结果横幅 */}
        {(isAtFinalStep || !isSimulated) &&
          (replayData.game.winnerUserId || replayData.game.isDraw) && (
            <div className="px-4 py-2.5 rounded-panel border border-amber-border bg-amber-soft shadow-ceramic flex flex-wrap items-center justify-between gap-2 text-caption">
              <div className="flex items-center gap-2 text-fg font-semibold">
                <Trophy className="w-4 h-4 text-amber-ink" />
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

        {/* 回放工作室主体 */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <section className="lg:col-span-8 space-y-2">
            {/* 对局回合/阶段摘要条 */}
            <div className="rounded-panel border border-hairline-primary bg-surface/95 shadow-ceramic px-4 py-1.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-caption">
                {simState ? (
                  <>
                    <span className="px-2 py-0.5 rounded-xs bg-cobalt-soft border border-cobalt-border font-num font-bold text-cobalt-ink">
                      回合 {simState.turnNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded-xs bg-surface-2 border border-hairline-primary text-fg font-semibold">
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
              <div className="flex items-center gap-3">
                <span className="hidden sm:inline text-hud text-fg-disabled font-num">
                  Space 播放 · ←/→ 步进 · [/] 切回合 · V 切视角 · D 切主题
                </span>
                <HudCounter
                  current={totalSteps > 0 ? currentStep + 1 : 0}
                  total={totalSteps}
                  prefix="STEP"
                />
              </div>
            </div>

            {isSimulated && boardPerspective && simState ? (
              <ReplayArenaBoard
                boardPerspective={boardPerspective}
                simState={simState}
                winnerUserId={replayData.game.winnerUserId}
                selectedCardId={activeInspectedCard?.instanceId}
                pov={pov}
                prevStep={prevSimStep}
                currStep={activeSimStep}
                stepEventsSummary={stepEventsSummary}
                playerNamesMap={playerNamesMap}
                onSelectCard={setInspectedCard}
              />
            ) : (
              <Panel title="真实记录事件聚焦" subtitle="RECORDED EVENT DETAIL">
                <div className="space-y-2 text-caption">
                  <div className="font-num text-cobalt-ink">
                    {replayData.events[currentStep]
                      ? `EVENT NO.${replayData.events[currentStep]!.seq} // ${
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

            <ReplayTransportBar
              currentStep={currentStep}
              totalSteps={totalSteps}
              isPlaying={isPlaying}
              playSpeed={playSpeed}
              keyMoments={keyMoments}
              canTurnPrev={canTurnPrev}
              canTurnNext={canTurnNext}
              onSeekStep={handleSeekStep}
              onReset={handleReset}
              onStepBack={handleStepBack}
              onStepForward={handleStepForward}
              onTurnPrev={handleTurnPrev}
              onTurnNext={handleTurnNext}
              onTogglePlay={handleTogglePlay}
              onSetSpeed={setPlaySpeed}
            />
          </section>

          <div className="lg:col-span-4">
            <ReplayAnalysisDock
              isSimulated={isSimulated}
              inspectedCard={activeInspectedCard}
              publicCards={simState?.publicCards}
              steps={timeline?.steps ?? []}
              events={replayData.events || []}
              keyMoments={keyMoments}
              turnSummaries={turnSummaries}
              currentStep={currentStep}
              playerNamesMap={playerNamesMap}
              cardNameLookup={cardLookupForStep}
              onSelectStep={handleSeekStep}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
