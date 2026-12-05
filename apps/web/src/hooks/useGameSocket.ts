'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { GameAction, GameEvent, PendingChoice, PublicGameState } from '@zhanshuang/shared';
import { useGameStore } from '@/stores/game-store';
import { getSocket, getSocketUserId, getSocketUsername } from '@/lib/socket';
import { sfx } from '@/lib/audio';

export interface UseGameSocketOptions {
  gameId: string;
  userId: string | null;
  userDisplayName: string | null;
  authLoading: boolean;
  onSessionReset?: () => void;
}

export interface UseGameSocketResult {
  socketConnected: boolean;
  isOpponentDisconnected: boolean;
  handleExitGame: (isSurrender?: boolean) => void;
  sendAction: (action: GameAction) => void;
  sendChoice: (pendingChoiceId: string, selectedIds: string[]) => void;
}

/**
 * 对局 WebSocket 生命周期与事件同步 Hook。
 * 仅依赖原始标量字段 (gameId / userId / authLoading)，并通过 Ref 保存最新显示名称，
 * 避免后台鉴权刷新 user 对象引用或修改昵称时误触发 store reset 清空对局。
 */
export function useGameSocket({
  gameId,
  userId,
  userDisplayName,
  authLoading,
  onSessionReset,
}: UseGameSocketOptions): UseGameSocketResult {
  const router = useRouter();
  const [socketConnected, setSocketConnected] = useState(false);
  const [isOpponentDisconnected, setIsOpponentDisconnected] = useState(false);

  const userDisplayNameRef = useRef(userDisplayName);
  userDisplayNameRef.current = userDisplayName;
  const onSessionResetRef = useRef(onSessionReset);
  onSessionResetRef.current = onSessionReset;

  useEffect(() => {
    if (authLoading) return;

    const store = useGameStore.getState();
    store.reset();
    setIsOpponentDisconnected(false);
    onSessionResetRef.current?.();

    const authId = userId || getSocketUserId();
    const authName = userDisplayNameRef.current || getSocketUsername();
    const socket = getSocket(authId, authName);

    store.setMyUserId(authId);

    let errorTimer: ReturnType<typeof setTimeout> | null = null;
    const handleConnect = () => {
      setSocketConnected(true);
      socket.emit('game:reconnect', { gameId });
    };
    const handleDisconnect = () => {
      setSocketConnected(false);
    };
    const handleSyncState = (state: PublicGameState) => {
      useGameStore.getState().updateGameState(state);
      setIsOpponentDisconnected(false);
    };
    const handleChoiceRequired = (choice: PendingChoice) => {
      useGameStore.getState().setPendingChoice(choice);
      sfx.playPhaseChange();
    };
    const handleEvents = (events: GameEvent[]) => {
      useGameStore.getState().appendEvents(events);
    };
    const handlePlayerDisconnected = (payload: { userId: string; message?: string }) => {
      if (payload.userId !== authId) {
        setIsOpponentDisconnected(true);
      }
    };
    const handlePlayerReconnected = (payload: { userId: string; message?: string }) => {
      if (payload.userId !== authId) {
        setIsOpponentDisconnected(false);
      }
    };
    const handleError = (err: { code?: string; message?: string }) => {
      useGameStore.getState().setLastError(err.message || err.code || '操作失败');
      sfx.playClick();
      if (errorTimer) clearTimeout(errorTimer);
      errorTimer = setTimeout(() => {
        useGameStore.getState().setLastError(null);
      }, 4000);
    };
    const handleEnded = (result: { winnerId?: string; isDraw: boolean; reason: string }) => {
      useGameStore.getState().setGameOverResult(result);
      if (result.winnerId === authId) {
        sfx.playCardPlay();
      } else {
        sfx.playClick();
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('game:sync_state', handleSyncState);
    socket.on('game:choice_required', handleChoiceRequired);
    socket.on('game:events', handleEvents);
    socket.on('game:player_disconnected', handlePlayerDisconnected);
    socket.on('game:player_reconnected', handlePlayerReconnected);
    socket.on('game:error', handleError);
    socket.on('game:ended', handleEnded);

    setSocketConnected(Boolean(socket.connected));
    if (socket.connected) {
      handleConnect();
    }

    return () => {
      useGameStore.getState().reset();
      if (errorTimer) clearTimeout(errorTimer);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('game:sync_state', handleSyncState);
      socket.off('game:choice_required', handleChoiceRequired);
      socket.off('game:events', handleEvents);
      socket.off('game:player_disconnected', handlePlayerDisconnected);
      socket.off('game:player_reconnected', handlePlayerReconnected);
      socket.off('game:error', handleError);
      socket.off('game:ended', handleEnded);
    };
  }, [gameId, userId, authLoading]);

  const sendAction = useCallback(
    (action: GameAction) => {
      const socket = getSocket();
      socket.emit('game:action', { gameId, action });
    },
    [gameId]
  );

  const sendChoice = useCallback(
    (pendingChoiceId: string, selectedIds: string[]) => {
      const socket = getSocket();
      socket.emit('game:choice', { gameId, pendingChoiceId, selectedIds });
    },
    [gameId]
  );

  const handleExitGame = useCallback(
    (isSurrender = false) => {
      const authId = userId || getSocketUserId();
      const authName = userDisplayNameRef.current || getSocketUsername();
      const socket = getSocket(authId, authName);
      socket.emit('game:leave', { gameId, isSurrender });
      const roomId = useGameStore.getState().gameState?.roomId;
      if (roomId) {
        socket.emit('room:leave', { roomId });
      }
      useGameStore.getState().reset();
      router.push('/rooms');
    },
    [gameId, userId, router]
  );

  return {
    socketConnected,
    isOpponentDisconnected,
    handleExitGame,
    sendAction,
    sendChoice,
  };
}
