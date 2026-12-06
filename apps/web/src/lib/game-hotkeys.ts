import type { CardInstance } from '@zhanshuang/shared';
import { resolveOrbDisplayInfo, validateOrbElimination } from '@/lib/signal-orbs';

/** 信号球序列快捷键映射（第 1 至第 6 颗） */
export const ORB_HOTKEYS = ['q', 'w', 'e', 'r', 't', 'y'] as const;

export interface HotkeyTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

export interface HotkeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: EventTarget | HotkeyTargetLike | null;
  preventDefault: () => void;
}

export interface GameHotkeyContext {
  /** 是否存在状态层阻塞浮层（调度、待决策、弹窗、右键菜单、结算等） */
  hasBlockingOverlay: boolean;
  /** 是否存在 DOM 层模态弹窗或菜单 */
  hasDomOverlay?: boolean;
  /** 当前是否存在悬停或固定检视中的卡牌 */
  hasInspectableCard: boolean;
  /** 己方当前手牌列表 */
  myHandCards: CardInstance[];
  /** 己方当前信号球区卡牌列表 */
  myOrbs: CardInstance[];
  /** 当前已选中的信号球实例 ID 列表 */
  selectedOrbIds: string[];
  onPassTiming: () => void;
  onClearSelectionsAndModals: () => void;
  onToggleHud: () => void;
  onToggleDetailModal: () => void;
  onToggleRuleGuideModal: () => void;
  onToggleShortcutsModal: () => void;
  onToggleSound: () => void;
  onToggleTheme?: () => void;
  onSelectHandCard: (card: CardInstance) => void;
  onToggleOrbSelection: (orbId: string) => void;
  onEliminateOrbs: (sortedOrbIds: string[]) => void;
}

/**
 * 判定按键目标是否为文本输入控件。
 * 兼容浏览器 DOM 实例与无 jsdom 测试环境下的轻量目标对象。
 */
export function isEditableHotkeyTarget(
  target: EventTarget | HotkeyTargetLike | null | undefined
): boolean {
  if (!target || typeof target !== 'object') {
    return false;
  }
  if (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement) {
    return true;
  }
  if (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement) {
    return true;
  }
  if (typeof HTMLSelectElement !== 'undefined' && target instanceof HTMLSelectElement) {
    return true;
  }

  const candidate = target as HotkeyTargetLike;
  if (candidate.isContentEditable) {
    return true;
  }
  const tagName = typeof candidate.tagName === 'string' ? candidate.tagName.toUpperCase() : '';
  return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';
}

/**
 * 对局全局快捷键纯函数分发器。
 * @returns 是否消费了该按键（被遮罩/输入控件/组合键拦截或未命中任何可用快捷键时返回 false）
 */
export function dispatchGameHotkey(
  event: HotkeyEventLike,
  ctx: GameHotkeyContext
): boolean {
  // 屏蔽表单元素与组合键
  if (isEditableHotkeyTarget(event.target)) {
    return false;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  // 只要有任一弹窗/菜单开启即直接退出，杜绝快捷键穿透并与弹窗自身 Esc 冲突
  if (ctx.hasBlockingOverlay || ctx.hasDomOverlay) {
    return false;
  }

  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault();
    ctx.onPassTiming();
    return true;
  }

  if (event.key === 'Escape') {
    ctx.onClearSelectionsAndModals();
    return true;
  }

  if (event.key === 'Tab') {
    event.preventDefault();
    ctx.onToggleHud();
    return true;
  }

  if (event.key === 'f' || event.key === 'F') {
    event.preventDefault();
    if (ctx.hasInspectableCard) {
      ctx.onToggleDetailModal();
    }
    return true;
  }

  if (event.key === 'h' || event.key === 'H') {
    event.preventDefault();
    ctx.onToggleRuleGuideModal();
    return true;
  }

  if (event.key === '?' || (event.shiftKey && event.key === '/')) {
    event.preventDefault();
    ctx.onToggleShortcutsModal();
    return true;
  }

  if (event.key === 'm' || event.key === 'M') {
    ctx.onToggleSound();
    return true;
  }

  if ((event.key === 'd' || event.key === 'D') && ctx.onToggleTheme) {
    ctx.onToggleTheme();
    return true;
  }

  if (/^[1-7]$/.test(event.key)) {
    const index = Number.parseInt(event.key, 10) - 1;
    const card = ctx.myHandCards[index];
    if (!card) {
      return false;
    }
    ctx.onSelectHandCard(card);
    return true;
  }

  const lowerKey = event.key.toLowerCase();
  const orbIdx = (ORB_HOTKEYS as readonly string[]).indexOf(lowerKey);
  if (orbIdx !== -1) {
    const targetOrb = ctx.myOrbs[orbIdx];
    if (targetOrb && resolveOrbDisplayInfo(targetOrb, orbIdx).isEliminatable) {
      ctx.onToggleOrbSelection(targetOrb.instanceId);
      return true;
    }
    return false;
  }

  if (lowerKey === 'x' && ctx.selectedOrbIds.length > 0 && ctx.myOrbs.length > 0) {
    const check = validateOrbElimination(ctx.myOrbs, ctx.selectedOrbIds);
    if (check.valid) {
      ctx.onEliminateOrbs(check.sortedIds);
      return true;
    }
  }

  return false;
}
