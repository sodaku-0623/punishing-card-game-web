'use client';

import React, { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { Button, HudBrackets } from '@/components/ui';

/**
 * 移动端竖屏游玩横屏提示浮层 (docs/design/design-spec.md §9)
 * 仅在视口宽度 < 768px 且处于竖屏方向时显示，允许玩家手动关闭并继续竖屏查看
 */
export const LandscapePromptOverlay: React.FC = () => {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div
      role="status"
      aria-label="横屏游玩建议"
      className="fixed inset-0 z-banner hidden portrait:flex md:hidden items-center justify-center p-6 bg-ink-950/90 backdrop-blur-md"
    >
      <div className="relative max-w-sm w-full p-6 bg-ink-900 border border-line-strong clip-corner-md shadow-overlay flex flex-col items-center text-center gap-4">
        <HudBrackets size="sm" color="teal" />
        <div className="w-12 h-12 border border-gold-300/60 bg-gold-300/10 flex items-center justify-center text-gold-300">
          <RotateCw className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <div className="font-display text-hud uppercase tracking-widest text-teal-400">
            ORIENTATION ADVISORY
          </div>
          <h2 className="text-title-sm font-semibold text-fg">建议横屏进行对局</h2>
          <p className="text-caption text-fg-secondary leading-relaxed">
            为完整呈现 5×2 战术战场、信号球队列与手牌托盘，建议将设备旋转至横屏方向（横屏最小支持 667×375 分辨率）。
          </p>
        </div>
        <Button
          variant="secondary"
          size="md"
          onClick={() => setDismissed(true)}
          className="w-full"
        >
          继续竖屏查看
        </Button>
      </div>
    </div>
  );
};
