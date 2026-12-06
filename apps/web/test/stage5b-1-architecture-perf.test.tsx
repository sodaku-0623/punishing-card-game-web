import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { CardInstance, PublicGameState } from '@zhanshuang/shared';
import { isSameUser, type User } from '@/lib/auth-context';
import { HandTrayView } from '@/components/game/HandTrayView';
import { BattlefieldArenaView } from '@/components/game/BattlefieldArenaView';
import { useGameStore } from '@/stores/game-store';
import type { GameHotkeyContext } from '@/lib/game-hotkeys';

const mockRouter = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

const mockSocket = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  emit: vi.fn(),
  connect: vi.fn(),
  connected: true,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'game-5b1' }),
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/socket', () => ({
  getSocket: () => mockSocket,
  getSocketUserId: () => 'p1',
  getSocketUsername: () => '指挥官',
  ensureGuestSession: vi.fn().mockResolvedValue(null),
  resetSocket: vi.fn(),
}));

function makeCard(
  overrides: Partial<CardInstance> & { instanceId: string; cardNumber: string }
): CardInstance {
  return {
    cardId: `c-${overrides.cardNumber.toLowerCase()}`,
    ownerPlayerId: 'p1',
    controllerPlayerId: 'p1',
    zone: 'HAND',
    underneathCardIds: [],
    isFaceUp: true,
    isReady: true,
    turnEnteredZone: 1,
    ...overrides,
  };
}

function makeBaseGameState(overrides?: Partial<PublicGameState>): PublicGameState {
  return {
    gameId: 'game-5b1',
    roomId: 'room-5b1',
    status: 'PLAYING',
    isDraw: false,
    turnNumber: 2,
    activePlayerId: 'p1',
    nonActivePlayerId: 'p2',
    phase: 'MAIN_PHASE',
    priorityPlayerId: 'p1',
    players: {
      p1: {
        playerId: 'p1',
        seatOrder: 0,
        isFirstPlayer: true,
        erosionCount: 0,
        hasMulliganed: true,
        surrendered: false,
        totalCostCount: 4,
        openCostCount: 4,
        availableOpenCostCount: 4,
        exhaustedOpenCostCount: 0,
        hiddenCostCount: 0,
        turnAbilityUsage: {},
        gameAbilityUsage: {},
      },
      p2: {
        playerId: 'p2',
        seatOrder: 1,
        isFirstPlayer: false,
        erosionCount: 0,
        hasMulliganed: true,
        surrendered: false,
        totalCostCount: 4,
        openCostCount: 4,
        availableOpenCostCount: 4,
        exhaustedOpenCostCount: 0,
        hiddenCostCount: 0,
        turnAbilityUsage: {},
        gameAbilityUsage: {},
      },
    },
    battlefields: {
      p1: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
      p2: [0, 1, 2, 3, 4].map((slotIndex) => ({ slotIndex })),
    },
    myHandCards: [],
    opponentHandCount: 4,
    myDeckCount: 32,
    opponentDeckCount: 32,
    publicCards: {},
    ...overrides,
  };
}

function depsEqual(a: unknown[] | undefined, b: unknown[] | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

/**
 * 轻量 React Hook 调度器，用于在 Node Vitest 环境中真实执行 Hooks 的挂载、更新、Effect 依赖追踪与卸载清理。
 */
async function createHookHarness() {
  const actualReact = await vi.importActual<typeof import('react')>('react');
  const states: unknown[] = [];
  const stateSetters: Array<(v: unknown) => void> = [];
  const refs: Array<{ current: unknown }> = [];
  const memos: Array<{ value: unknown; deps: unknown[] | undefined }> = [];
  const effects: Array<{
    effect: () => void | (() => void);
    deps: unknown[] | undefined;
    cleanup: void | (() => void);
  }> = [];
  let pendingEffects: number[] = [];
  let cursor = 0;
  let stateSetCalls = 0;
  let stateValueChanges = 0;

  const hookOverrides = {
    useState: (init: unknown) => {
      const idx = cursor++;
      if (!(idx in states)) {
        states[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
        stateSetters[idx] = (nextOrUpdater: unknown) => {
          stateSetCalls++;
          const prev = states[idx];
          const next =
            typeof nextOrUpdater === 'function'
              ? (nextOrUpdater as (p: unknown) => unknown)(prev)
              : nextOrUpdater;
          if (!Object.is(prev, next)) {
            states[idx] = next;
            stateValueChanges++;
          }
        };
      }
      return [states[idx], stateSetters[idx]];
    },
    useRef: (init: unknown) => {
      const idx = cursor++;
      if (!(idx in refs)) {
        refs[idx] = { current: init };
      }
      return refs[idx];
    },
    useMemo: (factory: () => unknown, deps?: unknown[]) => {
      const idx = cursor++;
      const prev = memos[idx];
      if (!prev || !depsEqual(prev.deps, deps)) {
        memos[idx] = { value: factory(), deps };
      }
      return memos[idx]!.value;
    },
    useCallback: (fn: unknown, deps?: unknown[]) => {
      const idx = cursor++;
      const prev = memos[idx];
      if (!prev || !depsEqual(prev.deps, deps)) {
        memos[idx] = { value: fn, deps };
      }
      return memos[idx]!.value;
    },
    useEffect: (effect: () => void | (() => void), deps?: unknown[]) => {
      const idx = cursor++;
      const prev = effects[idx];
      const shouldRun = !prev || deps === undefined || !depsEqual(prev.deps, deps);
      effects[idx] = { effect, deps, cleanup: prev?.cleanup };
      if (shouldRun) {
        pendingEffects.push(idx);
      }
    },
  };

  vi.doMock('react', () => ({
    ...actualReact,
    ...hookOverrides,
    default: {
      ...actualReact,
      ...hookOverrides,
    },
  }));

  function render<T>(fn: () => T): T {
    cursor = 0;
    pendingEffects = [];
    const out = fn();
    const toRun = pendingEffects;
    pendingEffects = [];
    for (const idx of toRun) {
      const entry = effects[idx];
      if (!entry) continue;
      if (typeof entry.cleanup === 'function') {
        entry.cleanup();
      }
      entry.cleanup = entry.effect();
    }
    return out;
  }

  function unmount() {
    for (const entry of effects) {
      if (typeof entry?.cleanup === 'function') {
        entry.cleanup();
        entry.cleanup = undefined;
      }
    }
  }

  return {
    render,
    unmount,
    getMetrics: () => ({ stateSetCalls, stateValueChanges }),
  };
}

describe('Stage 5B-1 前端架构拆分与重渲染治理测试', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock('react');
    vi.resetModules();
  });

  describe('1. useLongPress 定时器泄漏与指针取消修复', () => {
    it('组件卸载、onPointerLeave 与 onPointerCancel 均立即清理定时器并阻止触发 onLongPress', async () => {
      vi.useFakeTimers();
      vi.resetModules();
      const harness = await createHookHarness();
      const { useLongPress } = await import('@/hooks/useLongPress');

      const onLongPress = vi.fn();
      const onClick = vi.fn();

      let handlers = harness.render(() =>
        useLongPress({ onLongPress, onClick, thresholdMs: 400 })
      );

      // 场景 A：按下后未到 400ms 组件卸载
      handlers.onPointerDown({ button: 0, pointerType: 'touch', clientX: 10, clientY: 10 } as React.PointerEvent);
      await vi.advanceTimersByTimeAsync(250);
      harness.unmount();
      await vi.advanceTimersByTimeAsync(300);
      expect(onLongPress).not.toHaveBeenCalled();

      // 场景 B：重新挂载，按下后在 300ms 时指针离开元素 (onPointerLeave)
      handlers = harness.render(() =>
        useLongPress({ onLongPress, onClick, thresholdMs: 400 })
      );
      handlers.onPointerDown({ button: 0, pointerType: 'mouse', clientX: 20, clientY: 20 } as React.PointerEvent);
      await vi.advanceTimersByTimeAsync(300);
      handlers.onPointerLeave();
      await vi.advanceTimersByTimeAsync(300);
      expect(onLongPress).not.toHaveBeenCalled();

      // 场景 C：按下后触发 onPointerCancel
      handlers.onPointerDown({ button: 0, pointerType: 'touch', clientX: 20, clientY: 20 } as React.PointerEvent);
      await vi.advanceTimersByTimeAsync(150);
      handlers.onPointerCancel();
      await vi.advanceTimersByTimeAsync(400);
      expect(onLongPress).not.toHaveBeenCalled();

      // 场景 D：按住满 400ms 且父级更新了 onLongPress 回调时，触发最新回调并抑制后续 click
      const latestLongPress = vi.fn();
      handlers = harness.render(() =>
        useLongPress({ onLongPress: latestLongPress, onClick, thresholdMs: 400 })
      );
      handlers.onPointerDown({ button: 0, pointerType: 'touch', clientX: 30, clientY: 30 } as React.PointerEvent);
      await vi.advanceTimersByTimeAsync(400);
      expect(latestLongPress).toHaveBeenCalledTimes(1);

      const preventDefault = vi.fn();
      const stopPropagation = vi.fn();
      handlers.onClick({ preventDefault, stopPropagation } as unknown as React.MouseEvent);
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(onClick).not.toHaveBeenCalled();

      harness.unmount();
    });
  });

  describe('2. isSameUser 与 AuthProvider 身份稳定性保护', () => {
    it('isSameUser 精确比较 id / username / nickname / role', () => {
      const a: User = { id: 'u1', username: 'alice', nickname: '艾丽丝', role: 'USER' };
      const b: User = { id: 'u1', username: 'alice', nickname: '艾丽丝', role: 'USER' };
      expect(isSameUser(null, null)).toBe(true);
      expect(isSameUser(a, null)).toBe(false);
      expect(isSameUser(null, a)).toBe(false);
      expect(isSameUser(a, a)).toBe(true);
      expect(isSameUser(a, b)).toBe(true);
      expect(isSameUser(a, { ...b, nickname: '改名' })).toBe(false);
      expect(isSameUser(a, { ...b, username: 'alice2' })).toBe(false);
      expect(isSameUser(a, { ...b, id: 'u2' })).toBe(false);
      expect(isSameUser(a, { ...b, role: 'ADMIN' })).toBe(false);
    });

    it('AuthProvider 后台 /api/auth/me 返回等价用户时保留 user 对象引用且不重复写 localStorage', async () => {
      vi.resetModules();
      const cachedUser: User = { id: 'u1', username: 'alice', nickname: '艾丽丝', role: 'USER' };
      const storeMap = new Map<string, string>([
        ['zhanshuang_auth_token', 'tok-123'],
        ['zhanshuang_auth_user', JSON.stringify(cachedUser)],
      ]);
      const setItemSpy = vi.fn((k: string, v: string) => storeMap.set(k, v));
      const removeItemSpy = vi.fn((k: string) => storeMap.delete(k));
      (globalThis as Record<string, unknown>).localStorage = {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: setItemSpy,
        removeItem: removeItemSpy,
      };
      let resolveFetch!: (res: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
      (globalThis as Record<string, unknown>).fetch = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      );

      try {
        const harness = await createHookHarness();
        const { AuthProvider } = await import('@/lib/auth-context');

        // 首次 render 触发 mount useEffect 从 localStorage 读取 cachedUser
        harness.render(() => AuthProvider({ children: null }));

        // 第二次 render 读取已同步的 user 对象引用，此时 socketEpoch 为 0
        const el2 = harness.render(() => AuthProvider({ children: null })) as React.ReactElement<{
          value: { user: User | null; socketEpoch: number };
        }>;
        const firstUser = el2.props.value.user;
        expect(firstUser).toEqual(cachedUser);
        expect(el2.props.value.socketEpoch).toBe(0);
        const beforeMeCount = harness.getMetrics().stateValueChanges;

        // /api/auth/me 返回新对象但字段完全一致：不更新 user，也不递增 socketEpoch
        resolveFetch({
          ok: true,
          status: 200,
          json: async () => ({ user: { ...cachedUser } }),
        });
        await Promise.resolve();
        await Promise.resolve();

        expect(harness.getMetrics().stateValueChanges).toBe(beforeMeCount);
        expect(setItemSpy).not.toHaveBeenCalled();

        const el3 = harness.render(() => AuthProvider({ children: null })) as React.ReactElement<{
          value: { user: User | null; socketEpoch: number };
        }>;
        expect(el3.props.value.user).toBe(firstUser);
        expect(el3.props.value.socketEpoch).toBe(0);

        harness.unmount();
      } finally {
        delete (globalThis as Record<string, unknown>).localStorage;
        delete (globalThis as Record<string, unknown>).fetch;
      }
    });

    it('AuthProvider 后台 /api/auth/me 返回不同用户信息时正确更新，且卸载后不触发状态更新或 logout', async () => {
      vi.resetModules();
      const cachedUser: User = { id: 'u1', username: 'alice', nickname: '旧昵称', role: 'USER' };
      const storeMap = new Map<string, string>([
        ['zhanshuang_auth_token', 'tok-123'],
        ['zhanshuang_auth_user', JSON.stringify(cachedUser)],
      ]);
      const setItemSpy = vi.fn((k: string, v: string) => storeMap.set(k, v));
      const removeItemSpy = vi.fn((k: string) => storeMap.delete(k));
      (globalThis as Record<string, unknown>).localStorage = {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: setItemSpy,
        removeItem: removeItemSpy,
      };
      let resolveFetch!: (res: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
      (globalThis as Record<string, unknown>).fetch = vi.fn(
        () =>
          new Promise((resolve) => {
            resolveFetch = resolve;
          })
      );

      try {
        const harness = await createHookHarness();
        const { AuthProvider } = await import('@/lib/auth-context');

        // 1. 正常收到新昵称时更新 user 与 localStorage
        harness.render(() => AuthProvider({ children: null }));
        harness.render(() => AuthProvider({ children: null }));
        const updatedUser: User = { ...cachedUser, nickname: '新昵称' };
        resolveFetch({
          ok: true,
          status: 200,
          json: async () => ({ user: updatedUser }),
        });
        await Promise.resolve();
        await Promise.resolve();

        const elUpdated = harness.render(() => AuthProvider({ children: null })) as React.ReactElement<{
          value: {
            user: User | null;
            socketEpoch: number;
            updateNickname: (nickname: string) => Promise<{ success: boolean; error?: string }>;
          };
        }>;
        expect(elUpdated.props.value.user).toEqual(updatedUser);
        expect(elUpdated.props.value.socketEpoch).toBe(0);
        expect(setItemSpy).toHaveBeenCalledWith('zhanshuang_auth_user', JSON.stringify(updatedUser));

        // 2. 主动调用 updateNickname 触发 resetSocket() 时，socketEpoch 必须递增
        const renamedUser: User = { ...updatedUser, nickname: '指挥官改名' };
        (globalThis as Record<string, unknown>).fetch = vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({ success: true, user: renamedUser, token: 'tok-456' }),
        }));
        const renameRes = await elUpdated.props.value.updateNickname('指挥官改名');
        expect(renameRes.success).toBe(true);

        const elAfterRename = harness.render(() => AuthProvider({ children: null })) as React.ReactElement<{
          value: { user: User | null; socketEpoch: number };
        }>;
        expect(elAfterRename.props.value.user).toEqual(renamedUser);
        expect(elAfterRename.props.value.socketEpoch).toBe(1);
        harness.unmount();

        // 3. 卸载后才收到 401 时，因 cancelled 为 true 不应调用 logout()
        vi.resetModules();
        const harness2 = await createHookHarness();
        let resolve401!: (res: { ok: boolean; status: number; json: () => Promise<unknown> }) => void;
        (globalThis as Record<string, unknown>).fetch = vi.fn(
          () =>
            new Promise((resolve) => {
              resolve401 = resolve;
            })
        );
        const { AuthProvider: AuthProvider2 } = await import('@/lib/auth-context');
        harness2.render(() => AuthProvider2({ children: null }));
        harness2.unmount();

        resolve401({ ok: false, status: 401, json: async () => ({}) });
        await Promise.resolve();
        await Promise.resolve();
        expect(removeItemSpy).not.toHaveBeenCalled();
      } finally {
        delete (globalThis as Record<string, unknown>).localStorage;
        delete (globalThis as Record<string, unknown>).fetch;
      }
    });
  });

  describe('3. useGameHotkeys 单次监听绑定与 Ref 实时读取', () => {
    it('上下文多次变化时 keydown 仅绑定一次，且始终读取最新 Ref 上下文', async () => {
      vi.resetModules();
      const listeners = new Map<string, Set<(e: KeyboardEvent) => void>>();
      const addEventListener = vi.fn((type: string, fn: EventListenerOrEventListenerObject) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn as (e: KeyboardEvent) => void);
      });
      const removeEventListener = vi.fn((type: string, fn: EventListenerOrEventListenerObject) => {
        listeners.get(type)?.delete(fn as (e: KeyboardEvent) => void);
      });

      (globalThis as Record<string, unknown>).window = {
        addEventListener,
        removeEventListener,
      };
      (globalThis as Record<string, unknown>).document = {
        querySelector: vi.fn(() => null),
      };

      try {
        const harness = await createHookHarness();
        const { useGameHotkeys } = await import('@/hooks/useGameHotkeys');

        const passSpy1 = vi.fn();
        const passSpy2 = vi.fn();
        const makeCtx = (onPassTiming: () => void): GameHotkeyContext => ({
          hasBlockingOverlay: false,
          hasInspectableCard: false,
          myOrbs: [],
          selectedOrbIds: [],
          onPassTiming,
          onClearSelectionsAndModals: vi.fn(),
          onToggleHud: vi.fn(),
          onToggleDetailModal: vi.fn(),
          onToggleRuleGuideModal: vi.fn(),
          onToggleShortcutsModal: vi.fn(),
          onToggleSound: vi.fn(),
          onToggleOrbSelection: vi.fn(),
          onEliminateOrbs: vi.fn(),
        });

        harness.render(() => useGameHotkeys(makeCtx(passSpy1)));
        expect(addEventListener).toHaveBeenCalledTimes(1);
        expect(removeEventListener).not.toHaveBeenCalled();

        // 更新上下文回调与状态多次，监听不得解绑重建
        harness.render(() => useGameHotkeys(makeCtx(passSpy2)));
        harness.render(() =>
          useGameHotkeys({
            ...makeCtx(passSpy2),
            selectedOrbIds: ['o1'],
          })
        );
        expect(addEventListener).toHaveBeenCalledTimes(1);
        expect(removeEventListener).not.toHaveBeenCalled();

        const registered = Array.from(listeners.get('keydown') || [])[0];
        expect(registered).toBeDefined();
        registered!({ key: ' ', preventDefault: vi.fn() } as unknown as KeyboardEvent);

        expect(passSpy1).not.toHaveBeenCalled();
        expect(passSpy2).toHaveBeenCalledTimes(1);

        harness.unmount();
        expect(removeEventListener).toHaveBeenCalledTimes(1);
        expect(removeEventListener).toHaveBeenCalledWith('keydown', registered);
      } finally {
        delete (globalThis as Record<string, unknown>).window;
        delete (globalThis as Record<string, unknown>).document;
      }
    });
  });

  describe('4. useGameSocket 标量依赖防误重置保护', () => {
    it('相同标量 userId/userDisplayName 重渲染时不重置对局状态，卸载时正确退订', async () => {
      vi.resetModules();
      mockSocket.on.mockClear();
      mockSocket.off.mockClear();
      mockSocket.emit.mockClear();
      mockRouter.push.mockClear();

      const harness = await createHookHarness();
      const { useGameStore: store } = await import('@/stores/game-store');
      const { useGameSocket } = await import('@/hooks/useGameSocket');

      const onReset1 = vi.fn();
      const onReset2 = vi.fn();

      const res1 = harness.render(() =>
        useGameSocket({
          gameId: 'g-1',
          userId: 'p1',
          userDisplayName: '指挥官',
          authLoading: false,
          onSessionReset: onReset1,
        })
      );
      expect(onReset1).toHaveBeenCalledTimes(1);
      expect(mockSocket.emit).toHaveBeenCalledWith('game:reconnect', { gameId: 'g-1' });

      // 模拟服务端同步对局状态进入进行中
      store.getState().updateGameState(makeBaseGameState({ gameId: 'g-1' }));
      expect(store.getState().gameState?.gameId).toBe('g-1');

      // 模拟父级收到新引用 user 但 userId/userDisplayName 标量不变且传入新 onSessionReset
      const res2 = harness.render(() =>
        useGameSocket({
          gameId: 'g-1',
          userId: 'p1',
          userDisplayName: '指挥官',
          authLoading: false,
          onSessionReset: onReset2,
        })
      );

      // 绝不重置对局状态，也不反复 off/on
      expect(store.getState().gameState?.gameId).toBe('g-1');
      expect(mockSocket.off).not.toHaveBeenCalled();
      expect(onReset2).not.toHaveBeenCalled();
      expect(res2.handleExitGame).toBe(res1.handleExitGame);

      // 模拟 /api/auth/me 或改名导致 userDisplayName 变化而 userId 不变：不重置对局、不重发 game:reconnect
      const res3 = harness.render(() =>
        useGameSocket({
          gameId: 'g-1',
          userId: 'p1',
          userDisplayName: '指挥官新昵称',
          authLoading: false,
          onSessionReset: onReset2,
        })
      );
      expect(store.getState().gameState?.gameId).toBe('g-1');
      expect(mockSocket.off).not.toHaveBeenCalled();
      expect(onReset2).not.toHaveBeenCalled();
      expect(mockSocket.emit).toHaveBeenCalledTimes(1); // 仅首次挂载的 1 次 game:reconnect
      expect(res3.handleExitGame).toBe(res1.handleExitGame);
      expect(res3.socketConnected).toBe(true);

      // 主动退出时正确发出 game:leave 与 room:leave
      res3.handleExitGame(true);
      expect(mockSocket.emit).toHaveBeenCalledWith('game:leave', { gameId: 'g-1', isSurrender: true });
      expect(mockSocket.emit).toHaveBeenCalledWith('room:leave', { roomId: 'room-5b1' });
      expect(mockRouter.push).toHaveBeenCalledWith('/rooms');

      harness.unmount();
      expect(mockSocket.off).toHaveBeenCalled();
    });

    it('NativeWebSocketClient 在 disconnect() 后调用 emit() 不会重新 connect()，RoomClient 清理在 !socket.connected 时不误发 room:leave', async () => {
      vi.resetModules();

      class MockWs {
        static CONNECTING = 0;
        static OPEN = 1;
        static CLOSING = 2;
        static CLOSED = 3;
        static instances: MockWs[] = [];
        readyState = MockWs.OPEN;
        sent: string[] = [];
        onopen: (() => void) | null = null;
        onmessage: ((e: { data: string }) => void) | null = null;
        onclose: (() => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        constructor(public url: string) {
          MockWs.instances.push(this);
        }
        send(data: string) {
          this.sent.push(data);
        }
        close() {
          this.readyState = MockWs.CLOSED;
          this.onclose?.();
        }
      }

      const origWs = (globalThis as Record<string, unknown>).WebSocket;
      (globalThis as Record<string, unknown>).WebSocket = MockWs;

      try {
        // 1. 验证 NativeWebSocketClient 手动 disconnect() 后再 emit() 不会复活连接
        const { NativeWebSocketClient } = await vi.importActual<typeof import('@/lib/socket')>('@/lib/socket');
        const client = new NativeWebSocketClient('wss://test.worker/ws/rooms/123', 'p1');
        expect(MockWs.instances).toHaveLength(1);
        client.disconnect();
        expect(client.connected).toBe(false);

        client.emit('room:leave', { roomId: '123' });
        client.emit('room:join', { roomId: '456' });
        expect(MockWs.instances).toHaveLength(1);
        expect(client.connected).toBe(false);

        // 2. 验证 RoomClient cleanup 在 !socket.connected 时不发 room:leave，且 socketEpoch 递增时会重建监听并 room:join
        mockSocket.on.mockClear();
        mockSocket.off.mockClear();
        mockSocket.emit.mockClear();
        mockSocket.connected = true;

        let currentEpoch = 0;
        let currentNickname = '初始昵称';
        (globalThis as Record<string, unknown>).window = {
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        };
        (globalThis as Record<string, unknown>).localStorage = {
          getItem: vi.fn(() => null),
          setItem: vi.fn(),
          removeItem: vi.fn(),
        };
        (globalThis as Record<string, unknown>).fetch = vi.fn(async () => ({
          ok: false,
          json: async () => null,
        }));

        vi.doMock('@/lib/route-id', () => ({
          useRouteId: () => 'room-5b1',
        }));
        vi.doMock('@/lib/auth-context', async () => {
          const actual = await vi.importActual<typeof import('@/lib/auth-context')>('@/lib/auth-context');
          return {
            ...actual,
            useAuth: () => ({
              user: { id: 'p1', username: 'player1', nickname: currentNickname, role: 'USER' as const },
              isLoading: false,
              socketEpoch: currentEpoch,
            }),
          };
        });

        const harness = await createHookHarness();
        const { default: RoomWaitingPage } = await import('@/app/rooms/[id]/RoomClient');
        const wrapperEl = RoomWaitingPage() as React.ReactElement<{
          children: React.ReactElement<Record<string, unknown>> & { type: React.FC };
        }>;
        const RoomWaitingContentFn = wrapperEl.props.children.type;

        harness.render(() => RoomWaitingContentFn({}));
        expect(mockSocket.emit).toHaveBeenCalledWith('room:join', expect.objectContaining({ roomId: 'room-5b1' }));

        // 模拟 resetSocket() 已断开旧连接，随后因 socketEpoch 递增触发 cleanup 与重建
        mockSocket.emit.mockClear();
        mockSocket.connect.mockClear();
        mockSocket.connected = false;
        currentEpoch = 1;
        currentNickname = '改名后昵称';

        harness.render(() => RoomWaitingContentFn({}));
        // 旧连接已断开，cleanup 绝不能向已关闭连接发送 room:leave
        expect(mockSocket.emit).not.toHaveBeenCalledWith('room:leave', expect.anything());
        expect(mockSocket.off).toHaveBeenCalled();
        expect(mockSocket.connect).toHaveBeenCalledTimes(1);

        // 若新连接处于已连接状态且主动卸载，则正常发一次 room:leave
        mockSocket.connected = true;
        mockSocket.emit.mockClear();
        harness.unmount();
        expect(mockSocket.emit).toHaveBeenCalledWith('room:leave', { roomId: 'room-5b1' });
      } finally {
        vi.doUnmock('@/lib/route-id');
        vi.doUnmock('@/lib/auth-context');
        delete (globalThis as Record<string, unknown>).window;
        delete (globalThis as Record<string, unknown>).localStorage;
        delete (globalThis as Record<string, unknown>).fetch;
        (globalThis as Record<string, unknown>).WebSocket = origWs;
      }
    });
  });

  describe('5. TargetingArrowOverlay 布局测量外移与帧去重', () => {
    it('measureAttacker 仅在挂载/视口变化时执行，flushFrame 不触发布局回流且去重相同坐标', async () => {
      vi.resetModules();
      const listeners = new Map<string, Set<(e: unknown) => void>>();
      const rafCallbacks: Array<() => void> = [];
      const addEventListener = vi.fn((type: string, fn: (e: unknown) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      });
      const removeEventListener = vi.fn((type: string, fn: (e: unknown) => void) => {
        listeners.get(type)?.delete(fn);
      });

      let attackerLeft = 100;
      const querySelector = vi.fn((sel: string) => {
        if (sel === '[data-card-instance-id="atk-1"]') {
          return {
            getBoundingClientRect: () => ({ left: attackerLeft, top: 200, width: 80, height: 112 }),
          };
        }
        return null;
      });
      const elementFromPoint = vi.fn(() => null);

      (globalThis as Record<string, unknown>).window = {
        addEventListener,
        removeEventListener,
        requestAnimationFrame: vi.fn((cb: () => void) => {
          rafCallbacks.push(cb);
          return rafCallbacks.length;
        }),
        cancelAnimationFrame: vi.fn(),
      };
      (globalThis as Record<string, unknown>).document = {
        querySelector,
        elementFromPoint,
      };

      try {
        const harness = await createHookHarness();
        const { TargetingArrowOverlay } = await import('@/components/game/TargetingArrowOverlay');
        const OverlayFn = (TargetingArrowOverlay as unknown as { type: React.FC<{ attackerCardId: string | null; onCancel?: () => void }> }).type;

        const cancel1 = vi.fn();
        const cancel2 = vi.fn();

        harness.render(() => OverlayFn({ attackerCardId: 'atk-1', onCancel: cancel1 }));
        expect(querySelector).toHaveBeenCalledTimes(1);
        expect(addEventListener).toHaveBeenCalledTimes(5); // mousemove, contextmenu, keydown, resize, scroll

        // 重渲染传入新 onCancel，监听不应重绑
        harness.render(() => OverlayFn({ attackerCardId: 'atk-1', onCancel: cancel2 }));
        expect(addEventListener).toHaveBeenCalledTimes(5);

        // 触发第一次 mousemove 并刷帧
        const moveHandler = Array.from(listeners.get('mousemove') || [])[0]!;
        moveHandler({ clientX: 300, clientY: 150 });
        expect(rafCallbacks).toHaveLength(1);
        rafCallbacks.shift()!();
        // flushFrame 绝对不调用 querySelector 测量攻击者
        expect(querySelector).toHaveBeenCalledTimes(1);
        const setCallsAfterFirstMove = harness.getMetrics().stateSetCalls;

        // 微小移动 (<0.5px) 且目标同为 null -> 零 setState
        moveHandler({ clientX: 300.2, clientY: 150.1 });
        expect(rafCallbacks).toHaveLength(1);
        rafCallbacks.shift()!();
        expect(harness.getMetrics().stateSetCalls).toBe(setCallsAfterFirstMove);
        expect(querySelector).toHaveBeenCalledTimes(1);

        // resize 时按 rAF 节流重新测量一次攻击者坐标
        attackerLeft = 140;
        const resizeHandler = Array.from(listeners.get('resize') || [])[0]!;
        resizeHandler({});
        expect(rafCallbacks).toHaveLength(1);
        rafCallbacks.shift()!();
        expect(querySelector).toHaveBeenCalledTimes(2);

        // Esc 调用最新 onCancelRef
        const keyHandler = Array.from(listeners.get('keydown') || [])[0]!;
        keyHandler({ key: 'Escape' });
        expect(cancel1).not.toHaveBeenCalled();
        expect(cancel2).toHaveBeenCalledTimes(1);

        harness.unmount();
        expect(removeEventListener).toHaveBeenCalledTimes(5);
      } finally {
        delete (globalThis as Record<string, unknown>).window;
        delete (globalThis as Record<string, unknown>).document;
      }
    });
  });

  describe('6. HandTrayView、BattlefieldArenaView 与 GameClient SSR 与架构回归检查', () => {
    beforeEach(() => {
      useGameStore.getState().reset();
      useGameStore.getState().setMyUserId('p1');
    });

    it('HandTrayView 使用 React.memo 且能无异常完成服务端渲染 (含选中手牌行动栏)', () => {
      const hand1 = makeCard({ instanceId: 'h1', cardNumber: 'ST01-001', zone: 'HAND' });
      const hand2 = makeCard({ instanceId: 'h2', cardNumber: 'ST01-011', zone: 'HAND' });
      const state = makeBaseGameState({ myHandCards: [hand1, hand2] });

      // React.memo 组件具备 REACT_MEMO_TYPE (Symbol(react.memo))
      expect((HandTrayView as unknown as { $$typeof?: symbol }).$$typeof).toBe(
        Symbol.for('react.memo')
      );

      const html = renderToString(
        <HandTrayView
          gameState={state}
          resolvedMyUserId="p1"
          isMyTurn={true}
          myHandCards={[hand1, hand2]}
          mySlots={state.battlefields.p1}
          selectedHandCardId="h1"
          usableInstantCardIds={new Set()}
          zoneAbilityMap={{}}
          selectedHandAscensionPlan={null}
          selectedHandActivateOptions={[]}
          onSelectHandCard={() => {}}
          onClearSelectedHandCard={() => {}}
          onDoubleClickHandCard={() => {}}
          onContextMenuCard={() => {}}
          onHoverCard={() => {}}
          onLongPressCard={() => {}}
          onDropCardToSlot={() => {}}
          onPlayTactics={() => {}}
          onPlayEquipment={() => {}}
          onPlayAssist={() => {}}
          onActivateAbility={() => {}}
          onUseInstant={() => {}}
          onOpenAscensionModal={() => {}}
          onChargeCostFromHand={() => {}}
        />
      ).replace(/<!-- -->/g, '');

      expect(html).toContain('手牌 2 / 7');
      expect(html).toContain('露西亚·红莲');
      expect(html).toContain('取消 [Esc]');
      expect(html).not.toContain('1~7');
      expect(html).toContain('data-hand-cost-badge="true"');
      expect(html).toContain('费用 4');
    });

    it('GameClient 在含手牌/信号球/费用区/战场角色的完整对局态下正常完成 SSR 渲染', async () => {
      const role1 = makeCard({ instanceId: 'bf-1', cardNumber: 'ST01-001', zone: 'BATTLEFIELD', slotIndex: 0 });
      const hand1 = makeCard({ instanceId: 'h-1', cardNumber: 'ST01-003', zone: 'HAND' });
      const orb1 = makeCard({
        instanceId: 'o-1',
        cardNumber: 'ST01-012',
        zone: 'SIGNAL_ORB',
        effectiveOrbColors: ['RED'],
        effectiveOrbValue: 1,
      });
      const cost1 = makeCard({ instanceId: 'c-1', cardNumber: 'ST01-004', zone: 'COST' });
      const activeState = makeBaseGameState({
        battlefields: {
          p1: [{ slotIndex: 0, roleCardId: 'bf-1' }, { slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }, { slotIndex: 4 }],
          p2: [{ slotIndex: 0 }, { slotIndex: 1 }, { slotIndex: 2 }, { slotIndex: 3 }, { slotIndex: 4 }],
        },
        myHandCards: [hand1],
        publicCards: {
          'bf-1': role1,
          'o-1': orb1,
          'c-1': cost1,
        },
      });

      vi.resetModules();
      vi.doMock('@/lib/auth-context', async () => {
        const actual = await vi.importActual<typeof import('@/lib/auth-context')>('@/lib/auth-context');
        return {
          ...actual,
          useAuth: () => ({
            user: { id: 'p1', username: 'player1', nickname: '指挥官', role: 'USER' as const },
            isLoading: false,
          }),
        };
      });
      vi.doMock('@/stores/game-store', async () => {
        const actual = await vi.importActual<typeof import('@/stores/game-store')>('@/stores/game-store');
        const { create } = await import('zustand');
        const seeded = { ...actual.useGameStore.getState(), gameState: activeState, myUserId: 'p1' };
        return { ...actual, useGameStore: create(() => seeded) };
      });
      try {
        const { default: GameTabletopPage } = await import('@/app/game/[id]/GameClient');
        const html = renderToString(<GameTabletopPage />).replace(/<!-- -->/g, '');
        expect(html).toContain('战术交战区');
        expect(html).toContain('手牌 1 / 7');
        expect(html).toContain('信号球');
      } finally {
        vi.doUnmock('@/stores/game-store');
        vi.doUnmock('@/lib/auth-context');
      }

      // BattlefieldArenaView 亦正常渲染
      const arenaHtml = renderToString(
        <BattlefieldArenaView
          gameState={activeState}
          resolvedMyUserId="p1"
          opponentUserId="p2"
          isMyTurn={true}
          selectedHandCardId={null}
          selectedBattlefieldCardId={null}
          attackAnim={null}
          myGraveyardCards={[]}
          opponentGraveyardCards={[]}
          onRoleClick={() => {}}
          onRoleDoubleClick={() => {}}
          onRoleContextMenu={() => {}}
          onRoleLongPress={() => {}}
          onRoleHover={() => {}}
          onSlotClick={() => {}}
          onActivateAbility={() => {}}
          onAttackClick={() => {}}
          onBlockClick={() => {}}
          onPassTiming={() => {}}
          onDropCardToSlot={() => {}}
          onDropAttackTarget={() => {}}
          onInspectCard={() => {}}
          onOpenGraveyard={() => {}}
        />
      );
      expect(arenaHtml).toContain('战术交战区');
    });

    it('BattlefieldArenaView 仅将 attackDirection 传递给实际攻击中的槽位', async () => {
      vi.resetModules();
      const capturedSlots: Array<{
        slotIndex: number;
        isOpponent?: boolean;
        roleId?: string;
        isAttacking?: boolean;
        attackDirection?: 'UP' | 'DOWN';
      }> = [];

      vi.doMock('@/components/game/BattlefieldSlotView', () => ({
        BattlefieldSlotView: (props: {
          slotIndex: number;
          isOpponent?: boolean;
          roleCard?: CardInstance;
          isAttacking?: boolean;
          attackDirection?: 'UP' | 'DOWN';
        }) => {
          capturedSlots.push({
            slotIndex: props.slotIndex,
            isOpponent: props.isOpponent,
            roleId: props.roleCard?.instanceId,
            isAttacking: props.isAttacking,
            attackDirection: props.attackDirection,
          });
          return null;
        },
      }));

      try {
        const { BattlefieldArenaView: MockedArena } = await import(
          '@/components/game/BattlefieldArenaView'
        );
        const myAttacker = makeCard({
          instanceId: 'my-atk-0',
          cardNumber: 'ST01-001',
          zone: 'BATTLEFIELD',
          slotIndex: 0,
        });
        const myOther = makeCard({
          instanceId: 'my-other-1',
          cardNumber: 'ST01-002',
          zone: 'BATTLEFIELD',
          slotIndex: 1,
        });
        const oppRole = makeCard({
          instanceId: 'opp-def-0',
          cardNumber: 'ST02-001',
          ownerPlayerId: 'p2',
          controllerPlayerId: 'p2',
          zone: 'BATTLEFIELD',
          slotIndex: 0,
        });
        const state = makeBaseGameState({
          battlefields: {
            p1: [
              { slotIndex: 0, roleCardId: 'my-atk-0' },
              { slotIndex: 1, roleCardId: 'my-other-1' },
              { slotIndex: 2 },
              { slotIndex: 3 },
              { slotIndex: 4 },
            ],
            p2: [
              { slotIndex: 0, roleCardId: 'opp-def-0' },
              { slotIndex: 1 },
              { slotIndex: 2 },
              { slotIndex: 3 },
              { slotIndex: 4 },
            ],
          },
          publicCards: {
            'my-atk-0': myAttacker,
            'my-other-1': myOther,
            'opp-def-0': oppRole,
          },
        });

        renderToString(
          <MockedArena
            gameState={state}
            resolvedMyUserId="p1"
            opponentUserId="p2"
            isMyTurn={true}
            selectedHandCardId={null}
            selectedBattlefieldCardId={null}
            attackAnim={{
              attackerCardId: 'my-atk-0',
              targetCardId: 'opp-def-0',
              targetType: 'CHARACTER',
              direction: 'UP',
              isClashing: false,
            }}
            myGraveyardCards={[]}
            opponentGraveyardCards={[]}
            onRoleClick={() => {}}
            onRoleDoubleClick={() => {}}
            onRoleContextMenu={() => {}}
            onRoleLongPress={() => {}}
            onRoleHover={() => {}}
            onSlotClick={() => {}}
            onActivateAbility={() => {}}
            onAttackClick={() => {}}
            onBlockClick={() => {}}
            onPassTiming={() => {}}
            onDropCardToSlot={() => {}}
            onDropAttackTarget={() => {}}
            onInspectCard={() => {}}
            onOpenGraveyard={() => {}}
          />
        );

        expect(capturedSlots).toHaveLength(10);
        const attackingSlots = capturedSlots.filter((s) => s.isAttacking);
        expect(attackingSlots).toHaveLength(1);
        expect(attackingSlots[0]).toMatchObject({
          roleId: 'my-atk-0',
          isAttacking: true,
          attackDirection: 'UP',
        });

        const nonAttackingSlots = capturedSlots.filter((s) => !s.isAttacking);
        expect(nonAttackingSlots).toHaveLength(9);
        for (const slot of nonAttackingSlots) {
          expect(slot.attackDirection).toBeUndefined();
        }
      } finally {
        vi.doUnmock('@/components/game/BattlefieldSlotView');
      }
    });

    it('静态守卫：新抽取文件符合设计规范 Token 且无 Hooks 乱序与内联回调回归', () => {
      const srcRoot = path.resolve(__dirname, '../src');
      const newFiles = [
        'components/game/HandTrayView.tsx',
        'hooks/useGameSocket.ts',
        'hooks/useGameHotkeys.ts',
        'hooks/useLongPress.ts',
      ];
      for (const rel of newFiles) {
        const content = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
        expect(content, `${rel} 不得含裸色值`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(content, `${rel} 不得含 rgb()/rgba()`).not.toMatch(/\brgba?\(/);
        expect(content, `${rel} 不得含 arbitrary text-[Npx]`).not.toMatch(/text-\[\d+px\]/);
        expect(content, `${rel} 不得含 arbitrary shadow-[...]`).not.toMatch(/shadow-\[/);
        expect(content, `${rel} 不得含 rounded-lg/xl/2xl`).not.toMatch(/rounded-(?:lg|xl|2xl)/);
      }

      const handTraySrc = fs.readFileSync(path.join(srcRoot, 'components/game/HandTrayView.tsx'), 'utf8');
      expect(handTraySrc).toContain('onTouchCancel');
      expect(handTraySrc).toContain('requestAnimationFrame');
      expect(handTraySrc).toContain('cancelAnimationFrame');
      expect(handTraySrc).toContain('HandCardItem');

      const gameClientSrc = fs.readFileSync(path.join(srcRoot, 'app/game/[id]/GameClient.tsx'), 'utf8');
      const earlyReturnIdx = gameClientSrc.indexOf('if (!gameState) {');
      expect(earlyReturnIdx).toBeGreaterThan(0);
      const afterEarlyReturn = gameClientSrc.slice(earlyReturnIdx);
      expect(afterEarlyReturn).not.toMatch(/\buse(?:State|Effect|Memo|Callback|Ref)\s*\(/);
      expect(gameClientSrc).toContain('EMPTY_STRING_ARRAY');
      expect(gameClientSrc).not.toContain('selectedOrbIds={[]}');
      expect(gameClientSrc).not.toContain('onTargetSelected=');

      const overlaySrc = fs.readFileSync(path.join(srcRoot, 'components/game/TargetingArrowOverlay.tsx'), 'utf8');
      expect(overlaySrc).not.toContain('onTargetSelected');
    });
  });
});
