'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, Copy, Eye } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { copyText } from '@/lib/clipboard';
import type { ReplayPov } from '@/lib/replay-engine';

interface ReplayTopBarProps {
  gameId: string;
  rngSeed: string;
  isSimulated: boolean;
  pov: ReplayPov;
  onChangePov: (nextPov: ReplayPov) => void;
}

const POV_OPTIONS: Array<{ key: ReplayPov; label: string }> = [
  { key: 'GOD', label: '上帝视角' },
  { key: 'P0', label: 'P1 视角' },
  { key: 'P1', label: 'P2 视角' },
];

export const ReplayTopBar: React.FC<ReplayTopBarProps> = React.memo(
  ({ gameId, rngSeed, isSimulated, pov, onChangePov }) => {
    const [copied, setCopied] = useState(false);

    const handleCopyLink = async () => {
      if (typeof window === 'undefined') return;
      const ok = await copyText(window.location.href);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    };

    return (
      <header className="border-b border-line pb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 pgr-enter">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-caption text-fg-muted flex-wrap">
            <Link
              href="/history"
              className="hover:text-fg transition-colors inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回战局归档</span>
            </Link>
            <span>/</span>
            <span className="font-num text-fg-secondary truncate">{gameId}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-title font-bold text-fg">战术回放工作室</h1>
            <Badge variant="neutral" className="font-num">
              SEED: {rngSeed}
            </Badge>
            {isSimulated ? (
              <Badge variant="teal">真实引擎逐帧重演</Badge>
            ) : (
              <Badge variant="gold">真实事件时间线模式</Badge>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSimulated && (
            <div
              role="group"
              aria-label="回放观察视角"
              className="flex items-center border border-line bg-ink-900 text-caption"
            >
              {POV_OPTIONS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={pov === item.key}
                  onClick={() => onChangePov(item.key)}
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
              <span className="hidden sm:inline px-1.5 text-hud font-num text-fg-disabled border-l border-line">
                [V]
              </span>
            </div>
          )}

          <Button
            variant="secondary"
            size="sm"
            onClick={handleCopyLink}
            title="复制当前回放链接"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-success" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>分享回放</span>
              </>
            )}
          </Button>

          <Link href={`/game/${encodeURIComponent(gameId)}`}>
            <Button variant="secondary" size="sm">
              <span>前往对局地址</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </Link>
        </div>
      </header>
    );
  }
);

ReplayTopBar.displayName = 'ReplayTopBar';
