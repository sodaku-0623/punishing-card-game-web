'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CircleHelp, ExternalLink, Link2, Orbit, X } from 'lucide-react';
import { Dialog, ThemeToggle } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import type { ReplayPov } from '@/lib/replay-engine';

interface ReplayTopBarProps {
  gameId: string;
  rngSeed: string;
  isSimulated: boolean;
  pov: ReplayPov;
  onChangePov: (nextPov: ReplayPov) => void;
  currentStep?: number;
  onPause?: () => void;
}

const ANGLES = [
  ['GOD', '全局视角', '查看双方手牌'],
  ['P0', 'P1 视角', '从玩家 1 的座位观看，隐藏玩家 2 的手牌'],
  ['P1', 'P2 视角', '从玩家 2 的座位观看，隐藏玩家 1 的手牌'],
] as const;

export function ReplayTopBar({
  gameId, rngSeed, isSimulated, pov, onChangePov, currentStep = 0, onPause,
}: ReplayTopBarProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'ok' | 'failed'>('idle');
  const clearTimer = useRef<ReturnType<typeof setTimeout>>();
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  useEffect(() => () => clearTimeout(clearTimer.current), []);

  const share = async () => {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('step', String(currentStep));
    if (isSimulated) url.searchParams.set('pov', pov);
    const copied = await copyText(url.toString());
    setCopyStatus(copied ? 'ok' : 'failed');
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setCopyStatus('idle'), 2400);
  };
  const CopyIcon = copyStatus === 'ok' ? Check : copyStatus === 'failed' ? X : Link2;

  return (
    <header className="replay-header">
      <div className="flex items-center gap-2 min-w-0">
        <Link href="/history" aria-label="返回对局历史" title="返回对局历史" className="replay-icon">
          <ArrowLeft size={19} />
        </Link>
        <Orbit className="hidden sm:block text-cobalt-ink" size={26} />
        <div className="min-w-0">
          <h1 className="text-body-sm sm:text-title-sm font-bold truncate">战术回放工作室</h1>
          <p className="text-micro text-fg-muted truncate" title={gameId}>
            {isSimulated ? '逐步重演' : '事件回放'} · {gameId}
          </p>
        </div>
      </div>

      {isSimulated && (
        <nav className="replay-angle" aria-label="回放观察视角">
          {ANGLES.map(([key, label, hint]) => (
            <button key={key} type="button" title={hint} aria-pressed={pov === key} onClick={() => onChangePov(key)}>
              {label}
            </button>
          ))}
        </nav>
      )}

      <div className="replay-tools flex items-center gap-1 justify-end">
        <button type="button" className="replay-icon" aria-label="回放信息与快捷键" title="回放信息与快捷键"
          onClick={() => { onPause?.(); setHelpOpen(true); }}>
          <CircleHelp size={18} />
        </button>
        <ThemeToggle compact />
        <button type="button" onClick={share} title="复制包含当前步骤和视角的回放链接"
          className="flex items-center gap-2 rounded-full bg-cobalt-soft hover:bg-cobalt/20 p-2.5 sm:px-4 text-caption font-semibold text-cobalt-ink">
          <CopyIcon size={16} />
          <span className="hidden sm:inline">分享此刻</span>
          <span className="sr-only sm:hidden">分享此刻</span>
        </button>
        <span role="status" className={copyStatus === 'idle' ? 'sr-only' : 'absolute top-full right-2 text-caption bg-elevated text-fg px-3 py-2 shadow-float rounded-sm'}>
          {copyStatus === 'ok' ? '已复制当前步骤的链接' : copyStatus === 'failed' ? '复制失败，请允许访问剪贴板' : ''}
        </span>
      </div>

      <Dialog open={helpOpen} onClose={closeHelp} title="回放信息与快捷键">
        <dl className="space-y-2 text-body-sm">
          <dt className="text-fg-muted">对局编号</dt>
          <dd className="font-num break-all select-text">{gameId}</dd>
          <dt className="text-fg-muted">随机种子</dt>
          <dd className="font-num break-all select-text">{rngSeed || '未记录'}</dd>
        </dl>
        <Link className="inline-flex items-center gap-1 my-4 text-body-sm text-cobalt-ink hover:underline"
          href={`/game/${encodeURIComponent(gameId)}`}>打开原对局 <ExternalLink size={14} /></Link>
        <dl className="divide-y divide-hairline-subtle border-t border-hairline-primary text-body-sm">
          {[
            ['播放或暂停', '空格'], ['上一步或下一步', '←  →'], ['跳至开局或终局', 'Home  End'],
            ...(isSimulated ? [['切换回合', '[  ]'], ['切换观察视角', 'V']] : []),
            ['倍速 0.5 / 1 / 2 / 4', '1  2  3  4'], ['切换日夜', 'D'],
          ].map(([label, shortcut]) => (
            <div key={label} className="flex justify-between items-center py-2">
              <dt>{label}</dt><dd className="font-num text-cobalt-ink whitespace-pre">{shortcut}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </header>
  );
}
