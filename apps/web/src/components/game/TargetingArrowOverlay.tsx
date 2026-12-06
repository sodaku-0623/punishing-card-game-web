'use client';

import React, { useEffect, useRef, useState } from 'react';

interface TargetingArrowOverlayProps {
  attackerCardId: string | null;
  onCancel?: () => void;
}

interface Point {
  x: number;
  y: number;
}

interface HoveredTarget {
  type: 'PLAYER' | 'CHARACTER';
  cardId?: string;
  center: Point;
}

function isSamePoint(a: Point | null, b: Point | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
}

function isSameHoveredTarget(a: HoveredTarget | null, b: HoveredTarget | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.type === b.type &&
    a.cardId === b.cardId &&
    Math.abs(a.center.x - b.center.x) < 0.5 &&
    Math.abs(a.center.y - b.center.y) < 0.5
  );
}

export const TargetingArrowOverlay: React.FC<TargetingArrowOverlayProps> = React.memo(({
  attackerCardId,
  onCancel,
}) => {
  const [attackerCenter, setAttackerCenter] = useState<Point | null>(null);
  const [mousePos, setMousePos] = useState<Point | null>(null);
  const [hoveredTarget, setHoveredTarget] = useState<HoveredTarget | null>(null);
  const rafRef = useRef<number | null>(null);
  const measureRafRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<Point | null>(null);
  const attackerCenterRef = useRef<Point | null>(null);
  const lastMousePosRef = useRef<Point | null>(null);
  const lastHoveredTargetRef = useRef<HoveredTarget | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  // 监听全局鼠标移动 (使用 requestAnimationFrame 节流) 并检测合法攻击目标
  useEffect(() => {
    if (!attackerCardId) {
      attackerCenterRef.current = null;
      lastMousePosRef.current = null;
      lastHoveredTargetRef.current = null;
      pendingCoordsRef.current = null;
      setAttackerCenter(null);
      setMousePos(null);
      setHoveredTarget(null);
      return;
    }

    const measureAttacker = (): Point | null => {
      const el = document.querySelector(`[data-card-instance-id="${attackerCardId}"]`);
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    };

    const updateAttackerCenter = () => {
      const next = measureAttacker();
      if (!isSamePoint(attackerCenterRef.current, next)) {
        attackerCenterRef.current = next;
        setAttackerCenter(next);
      }
    };

    // 仅在 attackerCardId 变更或窗口尺寸/滚动变化时测量攻击者坐标，避免每帧触发布局回流
    updateAttackerCenter();

    const handleViewportChange = () => {
      if (measureRafRef.current !== null) return;
      measureRafRef.current = window.requestAnimationFrame(() => {
        measureRafRef.current = null;
        updateAttackerCenter();
      });
    };

    const flushFrame = () => {
      rafRef.current = null;
      const coords = pendingCoordsRef.current;
      if (!coords) return;

      if (!isSamePoint(lastMousePosRef.current, coords)) {
        lastMousePosRef.current = coords;
        setMousePos(coords);
      }

      let nextTarget: HoveredTarget | null = null;
      const targetElement = document.elementFromPoint(coords.x, coords.y);
      if (targetElement) {
        // 1. 检查是否悬停在敌方角色卡上
        const oppRoleEl = targetElement.closest('[data-opponent-role-id]');
        if (oppRoleEl) {
          const cardId = oppRoleEl.getAttribute('data-opponent-role-id');
          if (cardId) {
            const rect = oppRoleEl.getBoundingClientRect();
            nextTarget = {
              type: 'CHARACTER',
              cardId,
              center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
            };
          }
        }

        // 2. 检查是否悬停在敌方领袖/侵蚀区 (对手玩家)
        if (!nextTarget) {
          const oppPlayerEl = targetElement.closest('[data-opponent-player-target]');
          if (oppPlayerEl) {
            const rect = oppPlayerEl.getBoundingClientRect();
            nextTarget = {
              type: 'PLAYER',
              center: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
            };
          }
        }
      }

      if (!isSameHoveredTarget(lastHoveredTargetRef.current, nextTarget)) {
        lastHoveredTargetRef.current = nextTarget;
        setHoveredTarget(nextTarget);
      }
    };

    const handleMouseMove = (e: MouseEvent) => {
      pendingCoordsRef.current = { x: e.clientX, y: e.clientY };
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(flushFrame);
      }
    };

    // 右键取消指示线
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      onCancelRef.current?.();
    };

    // Esc 键快速取消
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancelRef.current?.();
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange, { passive: true });
    window.addEventListener('scroll', handleViewportChange, { passive: true, capture: true });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (measureRafRef.current !== null) {
        window.cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, { capture: true });
    };
  }, [attackerCardId]);

  if (!attackerCardId || !attackerCenter || !mousePos) {
    return null;
  }

  const endX = hoveredTarget ? hoveredTarget.center.x : mousePos.x;
  const endY = hoveredTarget ? hoveredTarget.center.y : mousePos.y;
  const startX = attackerCenter.x;
  const startY = attackerCenter.y;

  const dx = endX - startX;
  const dy = endY - startY;
  const distance = Math.hypot(dx, dy);

  const curvature = Math.min(Math.max(distance * 0.25, 40), 160);
  const cp1X = startX + dx * 0.25;
  const cp1Y = startY + dy * 0.25 - curvature;
  const cp2X = startX + dx * 0.75;
  const cp2Y = startY + dy * 0.75 - curvature;

  const pathD = `M ${startX} ${startY} C ${cp1X} ${cp1Y}, ${cp2X} ${cp2Y}, ${endX} ${endY}`;

  const angleRad = Math.atan2(endY - cp2Y, endX - cp2X);
  const angleDeg = (angleRad * 180) / Math.PI;

  const isLocked = !!hoveredTarget;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-50 overflow-hidden"
      style={{ width: '100vw', height: '100vh' }}
    >
      <svg className="w-full h-full">
        <defs>
          <filter id="pgr-glow-crimson" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>

          <linearGradient id="pgr-laser-gradient" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--color-crimson-500)" stopOpacity="0.45" />
            <stop offset="55%" stopColor="var(--color-crimson-400)" stopOpacity="0.9" />
            <stop offset="100%" stopColor="var(--color-fg)" stopOpacity="1" />
          </linearGradient>
        </defs>

        {/* 底层赤红弹道 */}
        <path
          d={pathD}
          fill="none"
          stroke={isLocked ? 'var(--color-crimson-500)' : 'var(--color-crimson-400)'}
          strokeWidth={isLocked ? 7 : 5}
          strokeOpacity={isLocked ? 0.55 : 0.3}
          strokeLinecap="square"
          filter="url(#pgr-glow-crimson)"
        />

        {/* 核心流光虚线 */}
        <path
          d={pathD}
          fill="none"
          stroke="url(#pgr-laser-gradient)"
          strokeWidth={isLocked ? 3.5 : 2.5}
          strokeLinecap="square"
          strokeDasharray={isLocked ? '8, 4' : '10, 5'}
          className="targeting-arrow-pulse"
        />

        {/* 起始锚点 */}
        <rect
          x={startX - 5}
          y={startY - 5}
          width="10"
          height="10"
          fill="var(--color-crimson-500)"
          fillOpacity="0.35"
          stroke="var(--color-fg)"
          strokeWidth="1.5"
          transform={`rotate(45 ${startX} ${startY})`}
        />
        <circle cx={startX} cy={startY} r="2.5" fill="var(--color-fg)" />

        {/* 终点尖锐箭头 */}
        <g transform={`translate(${endX}, ${endY}) rotate(${angleDeg})`}>
          <path
            d="M -18 -9 L 0 0 L -18 9 L -12 0 Z"
            fill={isLocked ? 'var(--color-fg)' : 'var(--color-crimson-500)'}
            stroke="var(--color-crimson-500)"
            strokeWidth="1.5"
            filter="url(#pgr-glow-crimson)"
          />
        </g>
      </svg>

      {/* 目标锁定方框准星 */}
      {isLocked && (
        <div
          className="fixed -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center gap-1.5 z-50"
          style={{ left: endX, top: endY }}
        >
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-2 border-vermilion/80" />
            <div className="absolute inset-3 border border-vermilion-border rotate-45" />
            <div className="w-2.5 h-2.5 rounded-full bg-vermilion shadow-float" />
          </div>

          <div className="px-2.5 py-0.5 rounded-full bg-elevated/95 border border-vermilion-border text-vermilion-ink shadow-float font-sans text-hud font-semibold uppercase tracking-wider">
            {hoveredTarget.type === 'PLAYER' ? '锁定 · 对手玩家（点击攻击）' : '锁定 · 目标角色（点击攻击）'}
          </div>
        </div>
      )}
    </div>
  );
});

TargetingArrowOverlay.displayName = 'TargetingArrowOverlay';
