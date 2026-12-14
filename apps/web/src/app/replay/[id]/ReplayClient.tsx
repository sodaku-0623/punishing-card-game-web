'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CircleAlert, LoaderCircle, RefreshCw, Trophy } from 'lucide-react';
import type { CardInstance } from '@zhanshuang/shared';
import { apiUrl } from '@/lib/api';
import { useRouteId } from '@/lib/route-id';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { formatCombatLogEvent } from '@/lib/combat-log';
import {
  buildReplayTimeline, projectReplayBoardPerspective, resolveVisibleInspectedCard,
  type ReplayDataPayload, type ReplayPov, type ReplayTimelineResult,
} from '@/lib/replay-engine';
import { extractReplayKeyMoments, groupReplayTurns } from '@/lib/replay-analysis';
import { useReplayHotkeys } from '@/hooks/useReplayHotkeys';
import { useTheme } from '@/lib/theme-context';
import { ReplayTopBar } from '@/components/replay/ReplayTopBar';
import { ReplayArenaBoard } from '@/components/replay/ReplayArenaBoard';
import { ReplayTransportBar } from '@/components/replay/ReplayTransportBar';
import { ReplayAnalysisDock } from '@/components/replay/ReplayAnalysisDock';
import { CardDetailModal } from '@/components/game/CardDetailModal';
import { AppShell, Button, Dialog } from '@/components/ui';
import '@/styles/replay.css';

const POV_CYCLE: ReplayPov[] = ['GOD', 'P0', 'P1'];
type Timeline = ReplayTimelineResult & {
  sanitizeEvents?: typeof import('@zhanshuang/game-engine').sanitizeGameEventsForPlayer;
};

export default function GameReplayPage() {
  const gameId = useRouteId();
  const { toggleTheme } = useTheme();
  const [replayData, setReplayData] = useState<ReplayDataPayload | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [pov, setPov] = useState<ReplayPov>('GOD');
  const [currentStep, setCurrentStep] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(1);
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  const [inspectionIndex, setInspectionIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [showEvents, setShowEvents] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function openReplay() {
      setLoading(true);
      setFetchError(null);
      setReplayData(null);
      setTimeline(null);
      setCurrentStep(0);
      setIsPlaying(false);
      setInspectedCard(null);
      setInspectionIndex(0);
      setShowEvents(false);
      setZoom(false);
      try {
        const res = await fetch(apiUrl(`/api/replay/${encodeURIComponent(gameId)}`), { signal });
        if (!res.ok) {
          setFetchError(res.status === 404
            ? '未找到回放。对局结束后才会生成回放记录。'
            : `读取回放失败（HTTP ${res.status}）`);
          return;
        }
        const json = await res.json();
        if (!json?.success || !json.data?.game?.id || !Array.isArray(json.data.events)) {
          setFetchError('回放数据不完整，请稍后重试。');
          return;
        }
        const data = json.data as ReplayDataPayload;
        if (signal.aborted) return;
        const built: Timeline = await buildReplayTimeline(data);
        // 复用引擎的私有事件过滤，观察席、操作记录和搜索必须采用同一个玩家视角。
        if (built.mode === 'ENGINE_SIMULATED') {
          built.sanitizeEvents = (await import('@zhanshuang/game-engine')).sanitizeGameEventsForPlayer;
        }
        if (signal.aborted) return;
        const params = new URLSearchParams(window.location.search);
        const point = Number(params.get('step'));
        const angle = params.get('pov');
        const length = built.steps.length || data.events.length;
        setPov(angle === 'P0' || angle === 'P1' ? angle : 'GOD');
        setCurrentStep(Number.isSafeInteger(point) ? Math.max(0, Math.min(point, length - 1)) : 0);
        setTimeline(built);
        setReplayData(data);
      } catch {
        if (!signal.aborted) setFetchError('暂时无法读取回放，请检查网络连接后重试。');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    openReplay();
    return () => controller.abort();
  }, [gameId, reload]);

  const steps = useMemo(() => {
    if (!timeline) return [];
    const { steps, sanitizeEvents, p1Id, p2Id } = timeline;
    if (pov === 'GOD' || !sanitizeEvents) return steps;
    return steps.map((entry) => ({
      ...entry,
      events: sanitizeEvents(entry.events, entry.rawState, pov === 'P0' ? p1Id : p2Id),
    }));
  }, [timeline, pov]);
  const isSimulated = steps.length > 0;
  const totalSteps = steps.length || replayData?.events.length || 0;
  const isAtFinalStep = currentStep >= Math.max(0, totalSteps - 1);

  useEffect(() => {
    if (!isPlaying) return;
    if (isAtFinalStep) {
      setIsPlaying(false);
      return;
    }
    const timer = setTimeout(() => setCurrentStep((step) => step + 1), 1000 / playSpeed);
    return () => clearTimeout(timer);
  }, [isPlaying, playSpeed, currentStep, isAtFinalStep]);

  const activeSimStep = steps[currentStep] ?? null;
  const prevSimStep = steps[currentStep - 1] ?? null;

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

  const playerNamesMap = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    if (timeline?.p1Id) map[timeline.p1Id] = 'P1';
    if (timeline?.p2Id) map[timeline.p2Id] = 'P2';
    return map;
  }, [timeline]);

  const cardLookup = useMemo(() => {
    // 卡牌实例 ID 在同一局内保持稳定，避免播放时为日志列表重复扫描全局。
    const names = new Map<string, string>();
    for (const card of Object.values(steps[0]?.rawState.cards ?? {})) {
      const name = findCardByNumberOrId(card.cardNumber || card.cardId)?.name;
      if (name) names.set(card.instanceId, name);
    }
    return (id: string) => names.get(id) || findCardByNumberOrId(id)?.name;
  }, [steps]);

  const recordedEvent = replayData?.events[currentStep];
  const stepEventsSummary = useMemo(() => {
    const events = activeSimStep?.events || (recordedEvent ? [recordedEvent.payload] : []);
    return events.map((evt) => formatCombatLogEvent(evt, {
      playerNames: playerNamesMap, cardNameLookup: cardLookup,
    }));
  }, [activeSimStep, recordedEvent, playerNamesMap, cardLookup]);

  const keyMoments = useMemo(() => extractReplayKeyMoments(steps, playerNamesMap), [steps, playerNamesMap]);
  const turnSummaries = useMemo(() => groupReplayTurns(steps), [steps]);
  const currentTurnIdx = turnSummaries.findIndex((t) => currentStep >= t.startStep && currentStep <= t.endStep);
  const handleSeekStep = useCallback((step: number) => {
    setIsPlaying(false);
    setCurrentStep(Math.max(0, Math.min(totalSteps - 1, step)));
  }, [totalSteps]);
  const handleStepBack = () => handleSeekStep(currentStep - 1);
  const handleStepForward = () => handleSeekStep(currentStep + 1);
  const handleReset = () => handleSeekStep(0);
  const handleTurnPrev = () => {
    const previous = turnSummaries[currentTurnIdx - 1];
    if (previous) handleSeekStep(previous.startStep);
  };
  const handleTurnNext = () => {
    const next = turnSummaries[currentTurnIdx + 1];
    if (next) handleSeekStep(next.startStep);
  };

  function handleChangePov(nextPov: ReplayPov) {
    setPov(nextPov);
    setInspectedCard(null);
    setZoom(false);
  }

  function handleTogglePlay() {
    if (totalSteps <= 1) return;
    if (isAtFinalStep) setCurrentStep(0);
    setIsPlaying(!isPlaying);
  }

  const openCard = useCallback((card: CardInstance) => {
    setIsPlaying(false);
    setInspectedCard(card);
    setInspectionIndex((value) => value + 1);
    setZoom(window.matchMedia('(max-width: 1023px)').matches);
  }, []);
  const closeZoom = useCallback(() => setZoom(false), []);
  const closeEvents = useCallback(() => setShowEvents(false), []);

  useReplayHotkeys({
    enabled: !!replayData && !zoom && !showEvents,
    onTogglePlay: handleTogglePlay,
    onStepPrev: handleStepBack,
    onStepNext: handleStepForward,
    onJumpStart: handleReset,
    onJumpEnd: () => handleSeekStep(totalSteps - 1),
    onTurnPrev: handleTurnPrev,
    onTurnNext: handleTurnNext,
    onCyclePov: () => {
      if (isSimulated) handleChangePov(POV_CYCLE[(POV_CYCLE.indexOf(pov) + 1) % POV_CYCLE.length]!);
    },
    onSetSpeed: setPlaySpeed,
    onToggleTheme: toggleTheme,
  });

  if (loading || !replayData) {
    return (
      <AppShell className="flex flex-col items-center justify-center py-24 text-center gap-3">
        {loading ? (
          <>
            <LoaderCircle size={32} className="animate-spin text-cobalt-ink" />
            <h1 role="status" className="text-title-sm font-semibold">正在加载真实引擎回放推演…</h1>
            <p className="text-fg-muted text-body-sm">正在还原双方的卡组和行动。</p>
          </>
        ) : (
          <>
            <CircleAlert size={34} className="text-vermilion-ink" />
            <h1 role="alert" className="text-title font-semibold">回放暂不可用</h1>
            <p className="text-fg-secondary text-body-sm">{fetchError}</p>
            <Button variant="secondary" onClick={() => setReload((n) => n + 1)}><RefreshCw size={16} />重新加载</Button>
          </>
        )}
        <Link href="/history" className="inline-flex items-center gap-1 text-cobalt-ink text-body-sm hover:underline">
          <ArrowLeft size={16} /> 返回对局历史
        </Link>
      </AppShell>
    );
  }

  const { game } = replayData;
  const simState = boardPerspective?.publicState;
  const result = game.isDraw ? '平局' : game.winnerUserId
    ? `${playerNamesMap[game.winnerUserId] || game.winnerUserId} 获胜` : '已结束';

  return (
    <main className="replay-studio text-fg">
      <ReplayTopBar gameId={game.id} rngSeed={game.rngSeed} isSimulated={isSimulated}
        pov={pov} onChangePov={handleChangePov} currentStep={currentStep} onPause={() => setIsPlaying(false)} />
      <div className="replay-main">
        <section className="replay-view">
          {isSimulated && boardPerspective && simState ? (
            <ReplayArenaBoard
              boardPerspective={boardPerspective} simState={simState}
              winnerUserId={isAtFinalStep ? game.winnerUserId : null}
              selectedCardId={activeInspectedCard?.instanceId} pov={pov}
              prevStep={prevSimStep} currStep={activeSimStep} stepEventsSummary={stepEventsSummary}
              playerNamesMap={playerNamesMap} onSelectCard={openCard}
              onShowEvents={() => { setIsPlaying(false); setShowEvents(true); }}
            />
          ) : (
            <div className="flex flex-col gap-5 px-5 sm:px-10 justify-center items-start h-full py-12">
              <p role="status" className="text-caption text-amber-ink">{timeline?.fallbackReason || '仅保留了对局事件。'}</p>
              <h2 className="text-title font-bold break-all">{stepEventsSummary[0] || '暂无事件记录'}</h2>
              {recordedEvent && <p className="text-caption text-fg-muted">事件编号 {recordedEvent.seq} · {recordedEvent.eventType}</p>}
              {replayData.players?.map((player, idx) => (
                <p key={player.userId} className="text-body-sm text-fg-secondary break-all">
                  P{idx + 1} · {player.userId} · {player.deckId}
                </p>
              ))}
            </div>
          )}
        </section>
        <aside aria-label="复盘分析" className="replay-dock">
          {isAtFinalStep && (
            <div role="status" className="bg-amber-soft text-amber-ink p-3 text-body-sm flex items-center gap-2 break-all">
              <Trophy size={18} className="shrink-0" />
              <strong className="shrink-0">{result}</strong>{game.finishReason}
            </div>
          )}
          <ReplayAnalysisDock isSimulated={isSimulated} steps={steps} events={replayData.events}
            inspectedCard={activeInspectedCard} publicCards={simState?.publicCards}
            keyMoments={keyMoments} turnSummaries={turnSummaries} currentStep={currentStep}
            playerNamesMap={playerNamesMap} cardNameLookup={cardLookup} onSelectStep={handleSeekStep}
            inspectionIndex={inspectionIndex} onZoom={() => { setIsPlaying(false); setZoom(true); }} />
        </aside>
      </div>
      <ReplayTransportBar currentStep={currentStep} totalSteps={totalSteps} isPlaying={isPlaying}
        playSpeed={playSpeed} keyMoments={keyMoments} turnSummaries={turnSummaries}
        canTurnPrev={currentTurnIdx > 0} canTurnNext={currentTurnIdx >= 0 && currentTurnIdx < turnSummaries.length - 1}
        onSeekStep={handleSeekStep} onReset={handleReset} onStepBack={handleStepBack}
        onStepForward={handleStepForward} onTurnPrev={handleTurnPrev} onTurnNext={handleTurnNext}
        onTogglePlay={handleTogglePlay} onSetSpeed={setPlaySpeed} />

      <Dialog open={showEvents} onClose={closeEvents} title={`第 ${currentStep + 1} 步 · 事件明细`}>
        <ul className="space-y-2 text-body-sm text-fg-secondary">
          {stepEventsSummary.length ? stepEventsSummary.map((line, i) => <li key={i}>{line}</li>) : <li>本步没有附加事件。</li>}
        </ul>
      </Dialog>
      {zoom && activeInspectedCard && (
        <CardDetailModal card={activeInspectedCard} publicCards={simState?.publicCards}
          isOpen={zoom} onClose={closeZoom} />
      )}
    </main>
  );
}
