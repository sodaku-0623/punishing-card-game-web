'use client';

import React, { useEffect, useState, useRef } from 'react';
import { GamePhase } from '@zhanshuang/shared';
import { sfx } from '@/lib/audio';

interface PhaseBannerViewProps {
  phase: GamePhase;
  turnNumber: number;
  activePlayerId: string;
  myUserId: string;
}

interface BannerData {
  id: string;
  title: string;
  accent: 'teal' | 'crimson' | 'gold';
}

/** 阶段变化仅在桌面上沿短暂提示，不遮挡场上卡位。 */
export const PhaseBannerView: React.FC<PhaseBannerViewProps> = React.memo(({
  phase,
  turnNumber,
  activePlayerId,
  myUserId,
}) => {
  const [currentBanner, setCurrentBanner] = useState<BannerData | null>(null);
  const prevPhaseRef = useRef<GamePhase | null>(null);
  const prevTurnRef = useRef<number | null>(null);
  const prevActivePlayerRef = useRef<string | null>(null);
  const bannerTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (prevPhaseRef.current === null && prevTurnRef.current === null) {
      prevPhaseRef.current = phase;
      prevTurnRef.current = turnNumber;
      prevActivePlayerRef.current = activePlayerId;
      return;
    }

    const isNewTurn =
      prevTurnRef.current !== turnNumber ||
      (prevActivePlayerRef.current !== activePlayerId && activePlayerId !== '');
    const isNewPhase = prevPhaseRef.current !== phase;

    let nextBanner: BannerData | null = null;

    if (isNewTurn) {
      const isMyTurn = activePlayerId === myUserId;
      nextBanner = {
        id: `turn-${turnNumber}-${activePlayerId}-${Date.now()}`,
        title: isMyTurn ? '我方回合' : '对手回合',
        accent: isMyTurn ? 'teal' : 'crimson',
      };
    } else if (isNewPhase) {
      switch (phase) {
        case 'MULLIGAN_PHASE':
          nextBanner = {
            id: `phase-mulligan-${Date.now()}`,
            title: '手牌调度',
            accent: 'teal',
          };
          break;
        case 'STAND_PHASE':
          nextBanner = {
            id: `phase-stand-${Date.now()}`,
            title: '竖直阶段',
            accent: 'teal',
          };
          break;
        case 'DRAW_CHARGE_PHASE':
          nextBanner = {
            id: `phase-draw-${Date.now()}`,
            title: '抽牌充能',
            accent: 'gold',
          };
          break;
        case 'MAIN_PHASE':
          nextBanner = {
            id: `phase-main-${Date.now()}`,
            title: '主要阶段',
            accent: 'teal',
          };
          break;
        case 'COMBAT_ATTACK_DECLARATION':
        case 'COMBAT_FREE_TIMING':
        case 'COMBAT_CHARGE':
        case 'COMBAT_DAMAGE':
        case 'COMBAT_BATTLE':
          if (
            prevPhaseRef.current !== 'COMBAT_ATTACK_DECLARATION' &&
            prevPhaseRef.current !== 'COMBAT_FREE_TIMING' &&
            prevPhaseRef.current !== 'COMBAT_CHARGE' &&
            prevPhaseRef.current !== 'COMBAT_DAMAGE' &&
            prevPhaseRef.current !== 'COMBAT_BATTLE'
          ) {
            nextBanner = {
              id: `phase-battle-${Date.now()}`,
              title: '战斗阶段',
              accent: 'crimson',
            };
          }
          break;
        case 'END_PHASE':
          nextBanner = {
            id: `phase-end-${Date.now()}`,
            title: '结束阶段',
            accent: 'crimson',
          };
          break;
        default:
          break;
      }
    }

    prevPhaseRef.current = phase;
    prevTurnRef.current = turnNumber;
    prevActivePlayerRef.current = activePlayerId;

    if (nextBanner) {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      setCurrentBanner(nextBanner);

      if (nextBanner.accent === 'crimson') {
        sfx.playAttack();
      } else {
        sfx.playPhaseChange();
      }

      bannerTimerRef.current = setTimeout(() => {
        setCurrentBanner(null);
      }, 950);
    }

  }, [phase, turnNumber, activePlayerId, myUserId]);

  useEffect(() => () => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
  }, []);

  if (!currentBanner) return null;

  const subColor =
    currentBanner.accent === 'crimson'
      ? 'text-vermilion-ink'
      : currentBanner.accent === 'gold'
        ? 'text-amber-ink'
        : 'text-cobalt-ink';

  return (
    <div key={currentBanner.id} role="status" className="orbit-phase-banner fixed inset-x-0 z-banner pointer-events-none flex justify-center">
      <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-caption font-semibold bg-elevated border border-hairline-primary shadow-float ${subColor}`}>
        <span className="w-2 h-2 rounded-full bg-current" aria-hidden="true" />
        第 {turnNumber} 回合 · {currentBanner.title}
      </div>
    </div>
  );
});

PhaseBannerView.displayName = 'PhaseBannerView';
