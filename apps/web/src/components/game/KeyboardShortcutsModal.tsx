'use client';

import React from 'react';
import { Button, Dialog } from '@/components/ui';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { key: '点选手牌', action: '查看可用行动和费用' },
  { key: '长按', action: '检视卡牌大图与技能' },
  { key: '向上拖动', action: '拖至卡位出牌，或拖入费用区充费' },
  { key: '双击', action: '打出手牌或让场上角色直接攻击' },
  { key: '右键', action: '打开卡牌动作菜单' },
  { key: 'Esc', action: '取消选择或关闭弹窗' },
  { key: '空格 / Enter', action: '放弃时点、结束阶段或放弃阻挡' },
  { key: 'Q W E R T Y', action: '依次对应前六颗信号球' },
  { key: 'X', action: '消除已选信号球' },
  { key: 'Tab', action: '展开或收起战术面板' },
  { key: 'F', action: '放大检视当前卡牌' },
  { key: 'M', action: '静音或恢复音效' },
  { key: 'D', action: '切换昼夜主题' },
  { key: 'H', action: '打开规则手册' },
  { key: '?', action: '打开操作指南' },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="桌面级战术快捷键指南"
      subtitle="鼠标、触控与键盘"
      size="lg"
      blurBackdrop
      footer={
        <Button variant="cobalt" size="sm" onClick={onClose}>
          我知道了 (Esc)
        </Button>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 select-none">
        {SHORTCUTS.map((sc) => (
          <div
            key={sc.key}
            className="flex flex-row-reverse items-center justify-between gap-3 py-3 border-b border-hairline-subtle"
          >
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="font-semibold text-fg text-caption">{sc.action}</span>
            </div>

            <kbd className="px-2 py-1 rounded-md bg-cobalt-soft border border-cobalt-border text-cobalt-ink font-num font-semibold text-hud flex-shrink-0">
              {sc.key}
            </kbd>
          </div>
        ))}
      </div>
    </Dialog>
  );
};
