import { create } from 'zustand';
import { PublicGameState, GameEvent, PendingChoice } from '@zhanshuang/shared';
import { formatCombatLogEvent } from '@/lib/combat-log';
import { findCardByNumberOrId } from '@/lib/cards-data';

const MAX_COMBAT_LOGS = 100;

export interface GameStoreState {
  gameState: PublicGameState | null;
  myUserId: string;
  selectedHandCardId: string | null;
  selectedSlotIndex: number | null;
  selectedOrbIds: string[];
  manualCostSelection: boolean;
  selectedCostCardIds: string[];
  pendingChoice: PendingChoice | null;
  combatLogs: string[];
  lastError: string | null;
  gameOverResult: { winnerId?: string; isDraw: boolean; reason: string } | null;

  setMyUserId: (id: string) => void;
  updateGameState: (state: PublicGameState) => void;
  appendEvents: (events: GameEvent[]) => void;
  setSelectedHandCard: (cardId: string | null) => void;
  setSelectedSlotIndex: (slotIndex: number | null) => void;
  toggleOrbSelection: (orbId: string) => void;
  clearOrbSelection: () => void;
  setManualCostSelection: (enabled: boolean) => void;
  toggleCostCardSelection: (cardId: string) => void;
  clearCostCardSelection: () => void;
  setPendingChoice: (choice: PendingChoice | null) => void;
  setLastError: (err: string | null) => void;
  setGameOverResult: (res: { winnerId?: string; isDraw: boolean; reason: string } | null) => void;
  reset: () => void;
}

export const useGameStore = create<GameStoreState>((set) => ({
  gameState: null,
  myUserId: '',
  selectedHandCardId: null,
  selectedSlotIndex: null,
  selectedOrbIds: [],
  manualCostSelection: false,
  selectedCostCardIds: [],
  pendingChoice: null,
  combatLogs: [],
  lastError: null,
  gameOverResult: null,

  setMyUserId: (id) => set({ myUserId: id }),

  updateGameState: (state) =>
    set((prev) => {
      // 状态变更后清理不再处于我方费用区或已不可用的预选费用卡
      const validPreselected = prev.selectedCostCardIds.filter((id) => {
        const card = state.publicCards?.[id];
        return Boolean(
          card &&
            card.zone === 'COST' &&
            (!prev.myUserId || card.controllerPlayerId === prev.myUserId) &&
            (!card.isFaceUp || card.isReady)
        );
      });
      return {
        gameState: state,
        // 同步服务端下发的最新待决策状态（含重连恢复与决策已完成后的清空），避免残留旧弹窗
        pendingChoice: state.currentPendingChoice ?? null,
        lastError: null,
        ...(validPreselected.length !== prev.selectedCostCardIds.length
          ? { selectedCostCardIds: validPreselected }
          : {}),
      };
    }),

  appendEvents: (events) => {
    if (!events.length) return;
    set((prev) => {
      const state = prev.gameState;
      const cardNameLookup = (idOrNumber: string): string | undefined => {
        const pub = state?.publicCards?.[idOrNumber];
        if (pub && pub.cardNumber !== 'HIDDEN_COST' && pub.cardNumber !== 'HIDDEN_ORB') {
          return findCardByNumberOrId(pub.cardNumber || pub.cardId)?.name;
        }
        const hand = state?.myHandCards?.find((c) => c.instanceId === idOrNumber);
        if (hand) {
          return findCardByNumberOrId(hand.cardNumber || hand.cardId)?.name;
        }
        return findCardByNumberOrId(idOrNumber)?.name;
      };
      const newLogs = events.map((evt) =>
        formatCombatLogEvent(evt, {
          myUserId: prev.myUserId || null,
          cardNameLookup,
        })
      );
      return {
        combatLogs: [...prev.combatLogs, ...newLogs].slice(-MAX_COMBAT_LOGS),
      };
    });
  },

  setSelectedHandCard: (cardId) =>
    set((prev) => ({
      selectedHandCardId: prev.selectedHandCardId === cardId ? null : cardId,
      selectedSlotIndex: null,
    })),

  setSelectedSlotIndex: (slotIndex) => set({ selectedSlotIndex: slotIndex }),

  toggleOrbSelection: (orbId) =>
    set((prev) => {
      if (prev.selectedOrbIds.includes(orbId)) {
        return { selectedOrbIds: prev.selectedOrbIds.filter((id) => id !== orbId) };
      }
      if (prev.selectedOrbIds.length >= 3) {
        return { selectedOrbIds: [orbId] }; // 重新选起
      }
      return { selectedOrbIds: [...prev.selectedOrbIds, orbId] };
    }),

  clearOrbSelection: () => set({ selectedOrbIds: [] }),

  setManualCostSelection: (enabled) =>
    set((prev) => ({
      manualCostSelection: enabled,
      selectedCostCardIds: enabled ? prev.selectedCostCardIds : [],
    })),

  toggleCostCardSelection: (cardId) =>
    set((prev) => {
      if (prev.selectedCostCardIds.includes(cardId)) {
        return {
          selectedCostCardIds: prev.selectedCostCardIds.filter((id) => id !== cardId),
        };
      }
      return {
        selectedCostCardIds: [...prev.selectedCostCardIds, cardId],
      };
    }),

  clearCostCardSelection: () => set({ selectedCostCardIds: [] }),

  setPendingChoice: (choice) => set({ pendingChoice: choice }),

  setLastError: (err) => set({ lastError: err }),

  setGameOverResult: (res) => set({ gameOverResult: res }),

  reset: () =>
    set({
      gameState: null,
      selectedHandCardId: null,
      selectedSlotIndex: null,
      selectedOrbIds: [],
      selectedCostCardIds: [],
      pendingChoice: null,
      combatLogs: [],
      lastError: null,
      gameOverResult: null,
    }),
}));
