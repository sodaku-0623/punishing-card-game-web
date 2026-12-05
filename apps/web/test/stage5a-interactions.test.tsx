import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import type { CardInstance, GameEvent, PendingChoice, PublicGameState } from '@zhanshuang/shared';
import { useGameStore } from '@/stores/game-store';
import { PendingChoiceModal } from '@/components/game/PendingChoiceModal';
import { CardDetailModal } from '@/components/game/CardDetailModal';
import { RuleGuideModal } from '@/components/game/RuleGuideModal';
import { KeyboardShortcutsModal } from '@/components/game/KeyboardShortcutsModal';
import { SignalOrbQueueView } from '@/components/game/SignalOrbQueueView';
import {
  resolveOrbDisplayInfo,
  validateOrbElimination,
  findAvailableOrbTriple,
} from '@/lib/signal-orbs';
import { NativeWebSocketClient, getSocket, resetSocket } from '@/lib/socket';
import {
  dispatchGameHotkey,
  isEditableHotkeyTarget,
  type GameHotkeyContext,
  type HotkeyEventLike,
} from '@/lib/game-hotkeys';

function makeCard(
  overrides: Partial<CardInstance> & { instanceId: string; cardNumber: string }
): CardInstance {
  return {
    cardId: `c-${overrides.cardNumber.toLowerCase()}`,
    ownerPlayerId: 'p1',
    controllerPlayerId: 'p1',
    zone: 'SIGNAL_ORB',
    underneathCardIds: [],
    isFaceUp: true,
    isReady: true,
    turnEnteredZone: 1,
    ...overrides,
  };
}

function makeBaseGameState(overrides?: Partial<PublicGameState>): PublicGameState {
  return {
    gameId: 'game~100001~1700000000',
    roomId: '100001',
    status: 'PLAYING',
    isDraw: false,
    turnNumber: 3,
    activePlayerId: 'p1',
    nonActivePlayerId: 'p2',
    phase: 'MAIN_PHASE',
    priorityPlayerId: 'p1',
    players: {
      p1: {
        playerId: 'p1',
        seatOrder: 0,
        isFirstPlayer: true,
        erosionCount: 1,
        hasMulliganed: true,
        surrendered: false,
        totalCostCount: 5,
        openCostCount: 5,
        availableOpenCostCount: 5,
        exhaustedOpenCostCount: 0,
        hiddenCostCount: 0,
        turnAbilityUsage: {},
        gameAbilityUsage: {},
      },
      p2: {
        playerId: 'p2',
        seatOrder: 1,
        isFirstPlayer: false,
        erosionCount: 2,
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
    myDeckCount: 30,
    opponentDeckCount: 28,
    publicCards: {},
    ...overrides,
  };
}

class MockReconnectWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: MockReconnectWebSocket[] = [];

  url: string;
  readyState = MockReconnectWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((err: unknown) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockReconnectWebSocket.instances.push(this);
    setTimeout(() => {
      if (this.readyState === MockReconnectWebSocket.CONNECTING) {
        this.readyState = MockReconnectWebSocket.OPEN;
        this.onopen?.();
      }
    }, 5);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockReconnectWebSocket.CLOSED;
    this.onclose?.();
  }

  receiveMessage(event: string, payload: unknown) {
    this.onmessage?.({ data: JSON.stringify({ event, payload }) });
  }
}

describe('Stage 5A (§5.3) 前端关键交互与互斥回归测试', () => {
  beforeEach(() => {
    useGameStore.getState().reset();
    useGameStore.getState().setMyUserId('p1');
  });

  describe('1. 弹窗连续切换、约束校验与 ARIA 互斥完整性', () => {
    it('连续两步不同 PendingChoice 切换渲染：选项计数、maxTotalCost、distinctTraits 与确认按钮禁用/启用状态准确', () => {
      const choice1: PendingChoice = {
        id: 'choice-step-1',
        playerId: 'p1',
        choiceType: 'SELECT_CARDS',
        effectType: 'SEARCH_TOP_CARDS',
        prompt: '步骤一：请选择 2 名不同小队成员（费用合计不超过 7）',
        minSelections: 2,
        maxSelections: 2,
        metadata: {
          maxTotalCost: 7,
          distinctTraits: ['灰鸦小队', '突击鹰小队'],
        },
        options: [
          {
            id: 'opt-1',
            label: '露西亚·红莲',
            payload: {
              cardNumber: 'ST01-001',
              name: '露西亚·红莲',
              cost: 5,
              traits: ['灰鸦小队', '露西亚'],
              eligible: true,
            },
          },
          {
            id: 'opt-2',
            label: '万事·明觉',
            payload: {
              cardNumber: 'ST04-002',
              name: '万事·明觉',
              cost: 2,
              traits: ['突击鹰小队', '万事'],
              eligible: true,
            },
          },
          {
            id: 'opt-3',
            label: '违规属性卡',
            payload: {
              cardNumber: 'ST02-001',
              name: '罗塞塔·凛冽',
              cost: 6,
              traits: ['守林人'],
              eligible: false,
              ineligibleReason: '特征不符',
            },
          },
        ],
      };

      const html1 = renderToString(
        <PendingChoiceModal
          key={choice1.id}
          choice={choice1}
          gameState={makeBaseGameState()}
          myUserId="p1"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      ).replace(/<!-- -->/g, '');

      expect(html1).toContain('role="dialog"');
      expect(html1).toContain('aria-modal="true"');
      expect(html1).toContain('可选卡牌 (3张)');
      expect(html1).toContain('0 / 2 已选');
      expect(html1).toContain('费用合计：0 / 7');
      expect(html1).toContain('特征要求：&lt;灰鸦小队&gt; + &lt;突击鹰小队&gt;');
      expect(html1).toContain('特征不符');
      // 尚未选满 2 个必选目标时确认按钮应禁用，且 minSelections > 0 时不显示跳过按钮
      expect(html1).toMatch(/<button[^>]*disabled=""[^>]*>.*确认选择 \(0\/2\)/);
      expect(html1).not.toContain('放弃 / 跳过');

      // 切换为第二步可选 0~1 张牌的决策窗口
      const choice2: PendingChoice = {
        id: 'choice-step-2',
        playerId: 'p1',
        choiceType: 'SELECT_OPTION',
        effectType: 'CHOOSE_TRIGGER_ORDER',
        prompt: '步骤二：请选择优先结算的自动能力',
        minSelections: 0,
        maxSelections: 1,
        options: [
          {
            id: 'trig-a',
            label: '【红莲爆发】抽 1 张牌',
            payload: { cardNumber: 'ST01-001', eligible: true },
          },
          {
            id: 'trig-b',
            label: '【冰霜援护】横置对手角色',
            payload: { cardNumber: 'ST04-002', eligible: true },
          },
        ],
      };

      const html2 = renderToString(
        <PendingChoiceModal
          key={choice2.id}
          choice={choice2}
          gameState={makeBaseGameState()}
          myUserId="p1"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      ).replace(/<!-- -->/g, '');

      expect(html2).toContain('待机自动能力顺序选择 (8.5.1)');
      expect(html2).toContain('请选择选项 (0 / 最多 1)');
      expect(html2).toContain('可跳过');
      expect(html2).toContain('放弃 / 跳过');
      // minSelections === 0 时，确认按钮不应带 disabled=""
      expect(html2).toContain('优先发动所选能力');
      expect(html2).not.toMatch(/<button[^>]*disabled=""[^>]*>.*优先发动所选能力/);
    });

    it('useGameStore.updateGameState 正确同步 currentPendingChoice 切换与清空，杜绝旧弹窗残留', () => {
      const choice1: PendingChoice = {
        id: 'ch-1',
        playerId: 'p1',
        choiceType: 'SELECT_CARDS',
        effectType: 'EFFECT_1',
        prompt: '旧决策',
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: 'a', label: 'A', payload: { eligible: true } }],
      };
      const choice2: PendingChoice = {
        id: 'ch-2',
        playerId: 'p1',
        choiceType: 'SELECT_CARDS',
        effectType: 'EFFECT_2',
        prompt: '新决策',
        minSelections: 1,
        maxSelections: 2,
        options: [
          { id: 'b', label: 'B', payload: { eligible: true } },
          { id: 'c', label: 'C', payload: { eligible: true } },
        ],
      };

      const store = useGameStore.getState();
      store.setPendingChoice(choice1);
      store.setLastError('临时错误');
      expect(useGameStore.getState().pendingChoice?.id).toBe('ch-1');

      // 服务端下发新状态（携带 choice2）应覆盖旧 pendingChoice 并清零 lastError
      store.updateGameState(makeBaseGameState({ currentPendingChoice: choice2 }));
      expect(useGameStore.getState().pendingChoice?.id).toBe('ch-2');
      expect(useGameStore.getState().lastError).toBeNull();

      // 服务端下发已无待决策的状态（如决策完成或重连后已结算）必须清空 pendingChoice
      store.updateGameState(makeBaseGameState({ currentPendingChoice: undefined }));
      expect(useGameStore.getState().pendingChoice).toBeNull();
    });

    it('详情/规则/快捷键弹窗均声明完整 role="dialog" 与 aria-modal="true" 属性以支撑互斥拦截', () => {
      const detailHtml = renderToString(
        <CardDetailModal
          isOpen={true}
          onClose={() => {}}
          card={{
            cardNumber: 'ST01-001',
            name: '露西亚·红莲',
            cardType: 'ROLE',
            attribute: 'PHYSICAL',
            cost: 5,
            basePP: 5000,
            baseDP: 1,
            traits: ['灰鸦小队', '露西亚'],
            rulesText: '【出】丢弃1张手牌：…',
          }}
        />
      );
      expect(detailHtml).toContain('role="dialog"');
      expect(detailHtml).toContain('aria-modal="true"');

      const guideHtml = renderToString(<RuleGuideModal isOpen={true} onClose={() => {}} />);
      expect(guideHtml).toContain('role="dialog"');
      expect(guideHtml).toContain('aria-modal="true"');

      const shortcutsHtml = renderToString(
        <KeyboardShortcutsModal isOpen={true} onClose={() => {}} />
      );
      expect(shortcutsHtml).toContain('role="dialog"');
      expect(shortcutsHtml).toContain('aria-modal="true"');
      expect(shortcutsHtml).toContain('桌面级战术快捷键指南');
    });
  });

  describe('2. 信号球三消交互、选满重置与规则校验', () => {
    it('选中第 1/2/3 颗球、反选取消、选满 3 颗后点第 4 颗重置', () => {
      const store = useGameStore.getState();

      store.toggleOrbSelection('o1');
      store.toggleOrbSelection('o2');
      store.toggleOrbSelection('o3');
      expect(useGameStore.getState().selectedOrbIds).toEqual(['o1', 'o2', 'o3']);

      // 反选取消中间球
      store.toggleOrbSelection('o2');
      expect(useGameStore.getState().selectedOrbIds).toEqual(['o1', 'o3']);

      // 补回 3 颗后点击第 4 颗自动重置为单选第 4 颗
      store.toggleOrbSelection('o2');
      expect(useGameStore.getState().selectedOrbIds).toEqual(['o1', 'o3', 'o2']);
      store.toggleOrbSelection('o4');
      expect(useGameStore.getState().selectedOrbIds).toEqual(['o4']);

      store.clearOrbSelection();
      expect(useGameStore.getState().selectedOrbIds).toEqual([]);
    });

    it('覆盖异色万能球等效三消、相邻异色三消、非相邻拒消与背面信号球屏蔽', () => {
      const orbs: CardInstance[] = [
        // 0: 背面信号球（不可参与消除）
        makeCard({ instanceId: 'orb-hidden', cardNumber: 'HIDDEN', isFaceUp: false }),
        // 1: 红球
        makeCard({
          instanceId: 'orb-red-1',
          cardNumber: 'ST01-012',
          effectiveOrbColors: ['RED'],
          effectiveOrbValue: 1,
        }),
        // 2: 异色「无」/多色万能「视为」球（视为红/蓝/黄）
        makeCard({
          instanceId: 'orb-wild',
          cardNumber: 'BP03-077',
          effectiveOrbColors: ['RED', 'BLUE', 'YELLOW'],
          effectiveOrbValue: 1,
        }),
        // 3: 红球（与 orb-red-1、orb-wild 构成红球同色物理相邻三消）
        makeCard({
          instanceId: 'orb-red-2',
          cardNumber: 'ST01-012',
          effectiveOrbColors: ['RED'],
          effectiveOrbValue: 1,
        }),
        // 4: 黄球
        makeCard({
          instanceId: 'orb-yellow',
          cardNumber: 'ST01-014',
          effectiveOrbColors: ['YELLOW'],
          effectiveOrbValue: 1,
        }),
      ];

      // 背面球不可消除
      const hiddenInfo = resolveOrbDisplayInfo(orbs[0]!, 0);
      expect(hiddenInfo.isEliminatable).toBe(false);
      expect(hiddenInfo.label).toBe('暗');
      expect(validateOrbElimination(orbs, ['orb-hidden', 'orb-red-1', 'orb-wild']).valid).toBe(
        false
      );

      // 多色万能球展示红蓝黄标签并可与红球凑成红球三消
      const wildInfo = resolveOrbDisplayInfo(orbs[2]!, 2);
      expect(wildInfo.isEliminatable).toBe(true);
      expect(wildInfo.label).toBe('红蓝黄');

      // 物理相邻 [orb-red-1, orb-wild, orb-red-2] 合法
      const validWildTriple = validateOrbElimination(orbs, [
        'orb-red-2',
        'orb-red-1',
        'orb-wild',
      ]);
      expect(validWildTriple.valid).toBe(true);
      expect(validWildTriple.sortedIds).toEqual(['orb-red-1', 'orb-wild', 'orb-red-2']);
      expect(validWildTriple.totalOrbValue).toBe(3);

      // 物理相邻异色 [orb-wild, orb-red-2, orb-yellow] 同样合法
      expect(validateOrbElimination(orbs, ['orb-wild', 'orb-red-2', 'orb-yellow']).valid).toBe(
        true
      );

      // 非相邻 3 颗 [orb-red-1, orb-red-2, orb-yellow] 必须拒消
      expect(validateOrbElimination(orbs, ['orb-red-1', 'orb-red-2', 'orb-yellow']).valid).toBe(
        false
      );

      // findAvailableOrbTriple 应优先识别红球同色相邻三消
      const autoTriple = findAvailableOrbTriple(orbs);
      expect(autoTriple).toEqual({
        type: 'RED',
        label: '红球三消',
        orbIds: ['orb-red-1', 'orb-wild', 'orb-red-2'],
      });

      // 非相邻选中时 SignalOrbQueueView 不渲染手动三消提交按钮，且背面球按钮禁用
      const invalidHtml = renderToString(
        <SignalOrbQueueView
          orbs={orbs}
          selectedOrbIds={['orb-red-1', 'orb-red-2', 'orb-yellow']}
          onEliminate={() => {}}
        />
      );
      expect(invalidHtml).not.toContain('三消抽牌 [X]');
      expect(invalidHtml).toContain('disabled=""');
      expect(invalidHtml).toContain('红蓝黄');

      // 合法选中时 SignalOrbQueueView 渲染三消抽牌 [X] 按钮
      const validHtml = renderToString(
        <SignalOrbQueueView
          orbs={orbs}
          selectedOrbIds={['orb-red-1', 'orb-wild', 'orb-red-2']}
          onEliminate={() => {}}
        />
      );
      expect(validHtml).toContain('三消抽牌 [X]');
    });
  });

  describe('3. 断线重连全流程恢复与 Store 同步', () => {
    const originalWebSocket = (globalThis as Record<string, unknown>).WebSocket;
    const originalWindow = (globalThis as Record<string, unknown>).window;
    const originalTransport = process.env.NEXT_PUBLIC_WS_TRANSPORT;

    afterEach(() => {
      vi.useRealTimers();
      resetSocket();
      MockReconnectWebSocket.instances = [];
      (globalThis as Record<string, unknown>).WebSocket = originalWebSocket;
      (globalThis as Record<string, unknown>).window = originalWindow;
      if (originalTransport === undefined) {
        delete process.env.NEXT_PUBLIC_WS_TRANSPORT;
      } else {
        process.env.NEXT_PUBLIC_WS_TRANSPORT = originalTransport;
      }
    });

    it('连接 -> game:reconnect -> 意外断线重连 -> 收到 game:bundle 同步恢复状态/待决策/事件日志 -> resetSocket 清理', async () => {
      vi.useFakeTimers();
      MockReconnectWebSocket.instances = [];
      (globalThis as Record<string, unknown>).WebSocket = MockReconnectWebSocket;
      (globalThis as Record<string, unknown>).window = {
        location: {
          pathname: '/game/game~100001~1700000000',
          origin: 'https://worker.example.com',
          port: '',
          hostname: 'worker.example.com',
        },
      };
      process.env.NEXT_PUBLIC_WS_TRANSPORT = 'native';

      // 先在 store 注入过时错误与旧决策，验证重连同步后被彻底覆盖/清理
      const staleChoice: PendingChoice = {
        id: 'stale-choice-old',
        playerId: 'p1',
        choiceType: 'SELECT_OPTION',
        effectType: 'OLD_EFFECT',
        prompt: '过期弹窗',
        minSelections: 1,
        maxSelections: 1,
        options: [{ id: 'old', label: '过期选项', payload: { eligible: true } }],
      };
      useGameStore.getState().setLastError('网络已断开，正在重连');
      useGameStore.getState().setPendingChoice(staleChoice);

      const gameId = 'game~100001~1700000000';
      const socket = getSocket('p1', '指挥官A');
      expect(socket).toBeInstanceOf(NativeWebSocketClient);

      const connectSpy = vi.fn(() => {
        socket.emit('game:reconnect', { gameId });
      });
      const disconnectSpy = vi.fn();

      socket.on('connect', connectSpy);
      socket.on('disconnect', disconnectSpy);
      socket.on('game:sync_state', (state: PublicGameState) => {
        useGameStore.getState().updateGameState(state);
      });
      socket.on('game:choice_required', (choice: PendingChoice) => {
        useGameStore.getState().setPendingChoice(choice);
      });
      socket.on('game:events', (events: GameEvent[]) => {
        useGameStore.getState().appendEvents(events);
      });

      // 1. 首次建立连接并自动发送 game:reconnect
      await vi.advanceTimersByTimeAsync(10);
      expect(MockReconnectWebSocket.instances).toHaveLength(1);
      const ws1 = MockReconnectWebSocket.instances[0]!;
      expect(connectSpy).toHaveBeenCalledTimes(1);
      expect(socket.connected).toBe(true);
      expect(JSON.parse(ws1.sent[0]!)).toEqual({
        event: 'game:reconnect',
        payload: { gameId },
      });

      // 2. 模拟网络意外中断，触发 disconnect 与指数退避重连
      ws1.close();
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(disconnectSpy).toHaveBeenCalledWith('io server disconnect');
      expect(socket.connected).toBe(false);

      // 首次退避时间为 1000 * 1.5 = 1500ms，随后新连接 5ms 后 open
      await vi.advanceTimersByTimeAsync(1510);
      expect(MockReconnectWebSocket.instances).toHaveLength(2);
      const ws2 = MockReconnectWebSocket.instances[1]!;
      expect(connectSpy).toHaveBeenCalledTimes(2);
      expect(socket.connected).toBe(true);
      expect(JSON.parse(ws2.sent[0]!)).toEqual({
        event: 'game:reconnect',
        payload: { gameId },
      });

      // 3. 重连后服务端下发完整 game:bundle（含事件、currentPendingChoice、timingWindow、modifiers）
      const recoveredChoice: PendingChoice = {
        id: 'recovered-choice-2',
        playerId: 'p1',
        choiceType: 'SELECT_CARDS',
        effectType: 'RESOLVE_REVEALED_SELECTION',
        prompt: '重连恢复：请选择 1 张目标角色',
        minSelections: 1,
        maxSelections: 1,
        options: [
          {
            id: 'role-1',
            label: '露西亚·红莲',
            payload: { cardNumber: 'ST01-001', eligible: true },
          },
        ],
      };
      const recoveredState = makeBaseGameState({
        phase: 'COMBAT_FREE_TIMING',
        timingWindow: {
          kind: 'FREE_TIMING',
          priorityPlayerId: 'p1',
          consecutivePasses: 0,
        },
        currentPendingChoice: recoveredChoice,
        publicCards: {
          'bf-role-1': makeCard({
            instanceId: 'bf-role-1',
            cardNumber: 'ST01-001',
            zone: 'BATTLEFIELD',
            slotIndex: 0,
            effectivePP: 7000,
            modifiers: [
              {
                pp: 2000,
                keywords: ['速攻'],
                untilTurn: 3,
                source: 'ST01-011',
              },
            ],
          }),
        },
      });
      const recoveredEvents: GameEvent[] = [
        {
          type: 'CARD_PLAYED',
          playerId: 'p1',
          cardInstanceId: 'bf-role-1',
          slotIndex: 0,
          isAscension: false,
        },
        {
          type: 'ORBS_ELIMINATED',
          playerId: 'p1',
          orbCardIds: ['o1', 'o2', 'o3'],
          cardDrawnCount: 1,
        },
      ];

      ws2.receiveMessage('game:bundle', {
        events: recoveredEvents,
        state: recoveredState,
      });

      const synced = useGameStore.getState();
      expect(synced.lastError).toBeNull();
      expect(synced.pendingChoice?.id).toBe('recovered-choice-2');
      expect(synced.gameState?.timingWindow).toEqual({
        kind: 'FREE_TIMING',
        priorityPlayerId: 'p1',
        consecutivePasses: 0,
      });
      expect(synced.gameState?.publicCards['bf-role-1']?.modifiers).toEqual([
        { pp: 2000, keywords: ['速攻'], untilTurn: 3, source: 'ST01-011' },
      ]);
      expect(synced.combatLogs).toEqual([
        '[出牌] 己方 使用了 《露西亚·红莲》至卡位 1',
        '[信号球] 己方 消除了 3 张信号球，抽 1 张牌',
      ]);

      // 4. 随后服务端完成决策并下发无待决策的新 bundle，store 应清空旧 pendingChoice 并追加日志
      ws2.receiveMessage('game:bundle', {
        events: [
          {
            type: 'ATTACK_DECLARED',
            attackerCardId: 'bf-role-1',
            targetType: 'PLAYER',
          },
        ],
        state: makeBaseGameState({
          phase: 'COMBAT_CHARGE',
          currentPendingChoice: undefined,
        }),
      });
      expect(useGameStore.getState().pendingChoice).toBeNull();
      expect(useGameStore.getState().combatLogs).toHaveLength(3);

      // 5. resetSocket 应主动断开并阻止后续自动重连
      resetSocket();
      expect(socket.connected).toBe(false);
      expect(disconnectSpy).toHaveBeenLastCalledWith('io client disconnect');
      await vi.advanceTimersByTimeAsync(15000);
      expect(MockReconnectWebSocket.instances).toHaveLength(2);
    });
  });

  describe('4. 快捷键纯函数分发与弹窗互斥屏蔽', () => {
    function makeHotkeyContext(
      overrides?: Partial<GameHotkeyContext>
    ): {
      ctx: GameHotkeyContext;
      spies: {
        onPassTiming: ReturnType<typeof vi.fn>;
        onClearSelectionsAndModals: ReturnType<typeof vi.fn>;
        onToggleHud: ReturnType<typeof vi.fn>;
        onToggleDetailModal: ReturnType<typeof vi.fn>;
        onToggleRuleGuideModal: ReturnType<typeof vi.fn>;
        onToggleShortcutsModal: ReturnType<typeof vi.fn>;
        onToggleSound: ReturnType<typeof vi.fn>;
        onSelectHandCard: ReturnType<typeof vi.fn>;
        onToggleOrbSelection: ReturnType<typeof vi.fn>;
        onEliminateOrbs: ReturnType<typeof vi.fn>;
      };
    } {
      const spies = {
        onPassTiming: vi.fn(),
        onClearSelectionsAndModals: vi.fn(),
        onToggleHud: vi.fn(),
        onToggleDetailModal: vi.fn(),
        onToggleRuleGuideModal: vi.fn(),
        onToggleShortcutsModal: vi.fn(),
        onToggleSound: vi.fn(),
        onSelectHandCard: vi.fn(),
        onToggleOrbSelection: vi.fn(),
        onEliminateOrbs: vi.fn(),
      };
      const ctx: GameHotkeyContext = {
        hasBlockingOverlay: false,
        hasDomOverlay: false,
        hasInspectableCard: true,
        myHandCards: [
          makeCard({ instanceId: 'h1', cardNumber: 'ST01-001', zone: 'HAND' }),
          makeCard({ instanceId: 'h2', cardNumber: 'ST01-002', zone: 'HAND' }),
        ],
        myOrbs: [
          makeCard({
            instanceId: 'o1',
            cardNumber: 'ST01-012',
            effectiveOrbColors: ['RED'],
            effectiveOrbValue: 1,
          }),
          makeCard({
            instanceId: 'o2',
            cardNumber: 'ST01-012',
            effectiveOrbColors: ['RED'],
            effectiveOrbValue: 1,
          }),
          makeCard({
            instanceId: 'o3',
            cardNumber: 'ST01-012',
            effectiveOrbColors: ['RED'],
            effectiveOrbValue: 1,
          }),
          makeCard({ instanceId: 'o4-hidden', cardNumber: 'HIDDEN', isFaceUp: false }),
        ],
        selectedOrbIds: ['o1', 'o2', 'o3'],
        ...spies,
        ...overrides,
      };
      return { ctx, spies };
    }

    function makeKeyEvent(
      key: string,
      overrides?: Partial<Omit<HotkeyEventLike, 'preventDefault'>>
    ): HotkeyEventLike & { preventDefault: ReturnType<typeof vi.fn> } {
      return {
        key,
        ...overrides,
        preventDefault: vi.fn(),
      };
    }

    it('聚焦输入框、文本域、下拉框或 contentEditable 时全部拦截', () => {
      expect(isEditableHotkeyTarget({ tagName: 'INPUT' })).toBe(true);
      expect(isEditableHotkeyTarget({ tagName: 'textarea' })).toBe(true);
      expect(isEditableHotkeyTarget({ tagName: 'SELECT' })).toBe(true);
      expect(isEditableHotkeyTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
      expect(isEditableHotkeyTarget({ tagName: 'BUTTON' })).toBe(false);

      const targets = [
        { tagName: 'INPUT' },
        { tagName: 'TEXTAREA' },
        { tagName: 'SELECT' },
        { tagName: 'DIV', isContentEditable: true },
      ];
      for (const target of targets) {
        const { ctx, spies } = makeHotkeyContext();
        const evt = makeKeyEvent(' ', { target });
        expect(dispatchGameHotkey(evt, ctx)).toBe(false);
        expect(evt.preventDefault).not.toHaveBeenCalled();
        expect(spies.onPassTiming).not.toHaveBeenCalled();
      }
    });

    it('按下 Ctrl / Meta / Alt 组合键时一律屏蔽不拦截浏览器快捷键', () => {
      const modifiers: Array<Partial<HotkeyEventLike>> = [
        { ctrlKey: true },
        { metaKey: true },
        { altKey: true },
      ];
      for (const mod of modifiers) {
        const { ctx, spies } = makeHotkeyContext();
        const evt = makeKeyEvent('f', mod);
        expect(dispatchGameHotkey(evt, ctx)).toBe(false);
        expect(evt.preventDefault).not.toHaveBeenCalled();
        expect(spies.onToggleDetailModal).not.toHaveBeenCalled();
      }
    });

    it('任意阻塞浮层开启 (hasBlockingOverlay 或 hasDomOverlay) 时所有快捷键严格互斥，全部返回未消费且不触发回调', () => {
      const allKeys: Array<{ key: string; extra?: Partial<HotkeyEventLike> }> = [
        { key: ' ' },
        { key: 'Enter' },
        { key: 'Escape' },
        { key: 'Tab' },
        { key: 'f' },
        { key: 'F' },
        { key: 'h' },
        { key: 'H' },
        { key: '?' },
        { key: '/', extra: { shiftKey: true } },
        { key: 'm' },
        { key: 'M' },
        { key: '1' },
        { key: '2' },
        { key: '3' },
        { key: '4' },
        { key: '5' },
        { key: '6' },
        { key: '7' },
        { key: 'q' },
        { key: 'w' },
        { key: 'e' },
        { key: 'r' },
        { key: 't' },
        { key: 'y' },
        { key: 'x' },
        { key: 'X' },
      ];

      for (const overlayFlags of [
        { hasBlockingOverlay: true, hasDomOverlay: false },
        { hasBlockingOverlay: false, hasDomOverlay: true },
      ]) {
        const { ctx, spies } = makeHotkeyContext(overlayFlags);
        for (const item of allKeys) {
          const evt = makeKeyEvent(item.key, item.extra);
          expect(dispatchGameHotkey(evt, ctx)).toBe(false);
          expect(evt.preventDefault).not.toHaveBeenCalled();
        }
        for (const fn of Object.values(spies)) {
          expect(fn).not.toHaveBeenCalled();
        }
      }
    });

    it('无遮挡局内按键准确触发对应动作与 preventDefault()', () => {
      // Space / Enter -> 时点让渡
      for (const key of [' ', 'Enter']) {
        const { ctx, spies } = makeHotkeyContext();
        const evt = makeKeyEvent(key);
        expect(dispatchGameHotkey(evt, ctx)).toBe(true);
        expect(evt.preventDefault).toHaveBeenCalledTimes(1);
        expect(spies.onPassTiming).toHaveBeenCalledTimes(1);
      }

      // Escape -> 全局取消选中与关闭辅助层
      {
        const { ctx, spies } = makeHotkeyContext();
        const evt = makeKeyEvent('Escape');
        expect(dispatchGameHotkey(evt, ctx)).toBe(true);
        expect(spies.onClearSelectionsAndModals).toHaveBeenCalledTimes(1);
      }

      // Tab / F / H / ? / M
      {
        const { ctx, spies } = makeHotkeyContext();
        const tabEvt = makeKeyEvent('Tab');
        expect(dispatchGameHotkey(tabEvt, ctx)).toBe(true);
        expect(tabEvt.preventDefault).toHaveBeenCalledTimes(1);
        expect(spies.onToggleHud).toHaveBeenCalledTimes(1);

        const fEvt = makeKeyEvent('F');
        expect(dispatchGameHotkey(fEvt, ctx)).toBe(true);
        expect(fEvt.preventDefault).toHaveBeenCalledTimes(1);
        expect(spies.onToggleDetailModal).toHaveBeenCalledTimes(1);

        const hEvt = makeKeyEvent('h');
        expect(dispatchGameHotkey(hEvt, ctx)).toBe(true);
        expect(hEvt.preventDefault).toHaveBeenCalledTimes(1);
        expect(spies.onToggleRuleGuideModal).toHaveBeenCalledTimes(1);

        const qmEvt = makeKeyEvent('/', { shiftKey: true });
        expect(dispatchGameHotkey(qmEvt, ctx)).toBe(true);
        expect(qmEvt.preventDefault).toHaveBeenCalledTimes(1);
        expect(spies.onToggleShortcutsModal).toHaveBeenCalledTimes(1);

        const mEvt = makeKeyEvent('M');
        expect(dispatchGameHotkey(mEvt, ctx)).toBe(true);
        expect(spies.onToggleSound).toHaveBeenCalledTimes(1);
      }

      // 1~7 选择手牌（存在手牌消费，空槽不消费）
      {
        const { ctx, spies } = makeHotkeyContext();
        expect(dispatchGameHotkey(makeKeyEvent('2'), ctx)).toBe(true);
        expect(spies.onSelectHandCard).toHaveBeenCalledWith(ctx.myHandCards[1]);
        expect(dispatchGameHotkey(makeKeyEvent('7'), ctx)).toBe(false);
        expect(spies.onSelectHandCard).toHaveBeenCalledTimes(1);
      }

      // Q~Y 选择信号球（正面可消球消费，背面球不消费）与 X 触发相邻三消
      {
        const { ctx, spies } = makeHotkeyContext();
        expect(dispatchGameHotkey(makeKeyEvent('q'), ctx)).toBe(true);
        expect(spies.onToggleOrbSelection).toHaveBeenCalledWith('o1');
        // 第 4 位为背面信号球，不允许按键选中
        expect(dispatchGameHotkey(makeKeyEvent('r'), ctx)).toBe(false);
        expect(spies.onToggleOrbSelection).toHaveBeenCalledTimes(1);

        // X 执行相邻三消
        expect(dispatchGameHotkey(makeKeyEvent('x'), ctx)).toBe(true);
        expect(spies.onEliminateOrbs).toHaveBeenCalledWith(['o1', 'o2', 'o3']);
      }
    });
  });
});
