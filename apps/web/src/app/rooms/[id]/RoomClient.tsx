'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRouteId } from '@/lib/route-id';
import Link from 'next/link';
import { getSocket, getSocketUserId, getSocketUsername } from '@/lib/socket';
import { useAuth } from '@/lib/auth-context';
import { useGameStore } from '@/stores/game-store';
import {
  PublicRoomState,
  RoomStatus,
  ErrorCode,
} from '@zhanshuang/shared';
import { apiUrl } from '@/lib/api';
import { takePendingRoomPassword } from '@/lib/room-password';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { cn } from '@/lib/cn';
import {
  Link2,
  WifiOff,
  UserPlus,
  Crown,
  CheckCircle2,
  Clock,
  ArrowLeft,
  Play,
  Layers,
  AlertCircle,
  Copy,
  Check,
  Lock,
} from 'lucide-react';
import { OFFICIAL_STARTER_DECKS, findOfficialStarterDeck } from '@/lib/starter-decks';
import { copyText } from '@/lib/clipboard';
import {
  AppShell,
  Button,
  Badge,
  Input,
  Dialog,
} from '@/components/ui';
import '@/styles/lobby.css';

interface DeckOption {
  id: string;
  name: string;
  cardCount: number;
  isOfficial: boolean;
  coverImage?: string;
}

const DEFAULT_DECKS: DeckOption[] = OFFICIAL_STARTER_DECKS.map((d) => ({
  id: d.id,
  name: d.name,
  cardCount: d.cards.reduce((sum, c) => sum + c.count, 0),
  isOfficial: true,
  coverImage: d.coverImage,
}));

function resolveSeatCoverImage(deckId?: string, deckName?: string): string | undefined {
  const official =
    (deckId ? findOfficialStarterDeck(deckId) : undefined) ||
    OFFICIAL_STARTER_DECKS.find((d) => d.name === deckName);
  return official?.coverImage;
}

function RoomWaitingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const roomId = useRouteId();
  const titleParam = searchParams.get('title') || '';

  const { user, isLoading: authLoading = false, socketEpoch = 0 } = useAuth();
  const userId = user?.id ?? null;
  const userDisplayName = user?.nickname || user?.username || null;
  const userDisplayNameRef = React.useRef<string | null>(userDisplayName);
  userDisplayNameRef.current = userDisplayName;

  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [availableDecks, setAvailableDecks] = useState<DeckOption[]>(DEFAULT_DECKS);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(OFFICIAL_STARTER_DECKS[0].id);
  const [copied, setCopied] = useState<'id' | 'code' | 'link' | 'failed' | null>(null);
  const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [connection, setConnection] = useState<'joining' | 'online' | 'offline' | 'rejected'>('joining');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [passwordPrompt, setPasswordPrompt] = useState<{ open: boolean; error?: string }>({
    open: false,
  });
  const [passwordInput, setPasswordInput] = useState('');
  const roomPasswordRef = React.useRef<string | undefined>(undefined);
  const passwordLoadedRef = React.useRef(false);
  const errorTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigatingToGameRef = React.useRef(false);
  const roomRef = React.useRef<PublicRoomState | null>(null);
  roomRef.current = room;

  const myUserId = userId || getSocketUserId();
  const myNickname = userDisplayName || getSocketUsername();

  useEffect(() => {
    useGameStore.getState().reset();
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    // 工坊在另一标签页打开，保存后同步备选卡组，避免离房重进。
    function loadDecks() {
      try {
        const parsed = JSON.parse(localStorage.getItem('zhanshuang_user_decks') || '[]');
        if (!Array.isArray(parsed)) return;
        const custom = parsed.map((deck): DeckOption => {
          const cards = Array.isArray(deck.cards) ? deck.cards : [];
          const first = cards[0];
          const def = first ? findCardByNumberOrId(first.cardNumber || first.cardId) : undefined;
          return {
            id: deck.id,
            name: deck.name,
            cardCount: cards.reduce((sum: number, card: { count: number }) => sum + card.count, 0),
            isOfficial: false,
            coverImage: deck.coverImage || first?.imageUrl || def?.imageUrl ||
              (def ? `/cards/${def.cardNumber}.png` : undefined),
          };
        });
        setAvailableDecks([...DEFAULT_DECKS, ...custom]);
      } catch {
        setAvailableDecks(DEFAULT_DECKS);
      }
    }
    function syncDecks(event: StorageEvent) {
      if (event.key === 'zhanshuang_user_decks' || event.key === null) loadDecks();
    }
    loadDecks();
    window.addEventListener('storage', syncDecks);
    return () => window.removeEventListener('storage', syncDecks);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    const currentUserId = userId || getSocketUserId();
    const currentUsername = userDisplayNameRef.current || getSocketUsername();
    const socket = getSocket(currentUserId, currentUsername);

    if (!passwordLoadedRef.current) {
      passwordLoadedRef.current = true;
      roomPasswordRef.current = takePendingRoomPassword(roomId);
    }

    const doJoin = () => {
      setConnection('joining');
      socket.emit('room:join', {
        roomId,
        title: titleParam || undefined,
        password: roomPasswordRef.current,
        username: userDisplayNameRef.current || getSocketUsername(),
      });
    };

    const handleRoomState = (updatedRoom: PublicRoomState) => {
      if (updatedRoom.roomId !== roomId && updatedRoom.roomCode !== roomId.toUpperCase()) return;
      if (!updatedRoom.players.some((p) => p.userId === currentUserId)) return;
      setConnection('online');
      setErrorMessage(null);
      setRoom(updatedRoom);
      roomRef.current = updatedRoom;
      setPasswordPrompt({ open: false });
      setPasswordInput('');
      const selected = updatedRoom.players.find((p) => p.userId === currentUserId);
      if (selected?.deckId && selected.isReady) setSelectedDeckId(selected.deckId);
      if (updatedRoom.status === RoomStatus.PLAYING && updatedRoom.currentGameId) {
        navigatingToGameRef.current = true;
        router.push(`/game/${updatedRoom.currentGameId}`);
      }
    };

    const handleRoomClosed = (payload: any) => {
      if (!payload || payload.roomId === roomId) {
        setErrorMessage(payload?.reason || '房间已自动关闭（玩家已全部离开）');
        setTimeout(() => {
          router.push('/rooms');
        }, 1200);
      }
    };

    const handleSyncState = (gameState: any) => {
      if (gameState?.gameId) {
        navigatingToGameRef.current = true;
        router.push(`/game/${gameState.gameId}`);
      }
    };

    const handleError = (err: { code: string; message: string }) => {
      if (
        err.code === ErrorCode.ROOM_PASSWORD_REQUIRED ||
        err.code === ErrorCode.ROOM_PASSWORD_INVALID
      ) {
        setPasswordPrompt({
          open: true,
          error: err.code === ErrorCode.ROOM_PASSWORD_INVALID ? err.message : undefined,
        });
        return;
      }
      setErrorMessage(err.message);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
      if (!roomRef.current?.players.some((p) => p.userId === currentUserId)) {
        setConnection('rejected');
        return;
      }
      errorTimerRef.current = setTimeout(() => setErrorMessage(null), 5000);
    };

    const markOffline = () => setConnection('offline');
    socket.on('disconnect', markOffline);
    socket.on('connect_error', markOffline);
    socket.on('connect', doJoin);
    socket.on('room:state_updated', handleRoomState);
    socket.on('room:closed', handleRoomClosed);
    socket.on('game:sync_state', handleSyncState);
    socket.on('game:error', handleError);
    if (socket.connected) doJoin();
    else socket.connect();

    const handleBeforeUnload = () => {
      if (
        !navigatingToGameRef.current &&
        roomRef.current?.status !== RoomStatus.PLAYING &&
        socket.connected
      ) {
        socket.emit('room:leave', { roomId });
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    // 新房经 WebSocket 首次加入后才存在，不在此之前发起房间查询。
    const request = new AbortController();
    if (!titleParam) {
      fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomId)}`), { signal: request.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          // 联机消息先返回时，不覆盖更新的席位和准备状态。
          if (!request.signal.aborted && !roomRef.current && json?.success && json?.data) {
            setRoom(json.data);
            roomRef.current = json.data;
          }
        })
        .catch(() => {});
    }

    return () => {
      request.abort();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (
        !navigatingToGameRef.current &&
        roomRef.current?.status !== RoomStatus.PLAYING &&
        socket.connected
      ) {
        socket.emit('room:leave', { roomId });
      }
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
      socket.off('disconnect', markOffline);
      socket.off('connect_error', markOffline);
      socket.off('connect', doJoin);
      socket.off('room:state_updated', handleRoomState);
      socket.off('room:closed', handleRoomClosed);
      socket.off('game:sync_state', handleSyncState);
      socket.off('game:error', handleError);
    };
  }, [roomId, titleParam, router, authLoading, userId, socketEpoch]);

  function handleSubmitPassword(e: React.FormEvent) {
    e.preventDefault();
    const pw = passwordInput.trim();
    if (!pw) {
      setPasswordPrompt({ open: true, error: '请输入房间密码' });
      return;
    }
    roomPasswordRef.current = pw;
    getSocket(myUserId, myNickname).emit('room:join', {
      roomId,
      title: titleParam || undefined,
      password: pw,
      username: myNickname,
    });
  }

  async function copyInvite(type: 'id' | 'code' | 'link') {
    const value = type === 'link'
      ? window.location.origin + '/rooms/' + encodeURIComponent(room?.roomId ?? roomId)
      : type === 'id' ? room?.roomId ?? roomId : room?.roomCode;
    if (!value) return;
    const success = await copyText(value);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    setCopied(success ? type : 'failed');
    copyTimer.current = setTimeout(() => setCopied(null), 2500);
  }

  const me = room?.players.find((p) => p.userId === myUserId);
  const isReady = me?.isReady ?? false;
  const isHost = room?.creatorId === myUserId;
  const opponent = room?.players.find((p) => p.userId !== myUserId);
  const connected = connection === 'online' && Boolean(me);
  const canStart = connected && isHost && isReady && Boolean(opponent?.isReady);

  function getCustomDeckPayload(deckId: string) {
    const official = findOfficialStarterDeck(deckId);
    if (official) return official;
    try {
      const rawUserDecks = localStorage.getItem('zhanshuang_user_decks');
      if (rawUserDecks) {
        const list = JSON.parse(rawUserDecks);
        if (Array.isArray(list)) {
          return list.find((d: any) => d.id === deckId);
        }
      }
    } catch {}
    return undefined;
  }

  function handleSelectDeck(newDeckId: string) {
    setSelectedDeckId(newDeckId);
    const socket = getSocket(myUserId, myNickname);
    const customDeck = getCustomDeckPayload(newDeckId);
    socket.emit('room:select_deck', {
      roomId,
      deckId: newDeckId,
      customDeck,
    });
  }

  function handleToggleReady() {
    const nextReady = !isReady;
    const socket = getSocket(myUserId, myNickname);
    const customDeck = getCustomDeckPayload(selectedDeckId);
    socket.emit('room:ready', {
      roomId,
      isReady: nextReady,
      deckId: selectedDeckId,
      customDeck,
    });
  }

  function handleStartGame() {
    if (!canStart) return;
    const socket = getSocket(myUserId, myNickname);
    socket.emit('room:start', { roomId });
  }

  // 卸载时统一离开房间，避免主动退出后再次向同一连接发送离开事件。
  const handleLeaveRoom = React.useCallback(() => router.push('/rooms'), [router]);

  const displayRoomTitle = room?.title || titleParam || '对战准备';
  const selectedDeck = availableDecks.find((deck) => deck.id === selectedDeckId);
  const confirmedDeckName = me?.deckId === selectedDeckId ? me.deckName : undefined;
  const deckName = selectedDeck?.name || confirmedDeckName;
  const deckCover = selectedDeck?.coverImage || resolveSeatCoverImage(selectedDeckId, confirmedDeckName);
  const opponentCover = resolveSeatCoverImage(opponent?.deckId, opponent?.deckName);
  const usableDeck = selectedDeck?.cardCount === 50 || isReady;
  function getReadyHint() {
    if (connection === 'rejected') return '未能加入此房间，请返回大厅。';
    if (connection === 'offline') return '连接已断开，正在自动重连…';
    if (!connected) return '正在加入房间…';
    if (!usableDeck) return '当前卡组已修改或删除，请重新选择。';
    if (!isReady) return '选择卡组后，点击「准备出战」。';
    if (!opponent) return '你已准备好，等待对手加入。';
    if (!opponent.isReady) return '你已准备好，等待对手确认。';
    return isHost ? '双方已就绪，可以开始作战。' : '双方已就绪，等待房主开局。';
  }

  return (
    <AppShell className="space-y-5">
      <header className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="icon" className="shrink-0" aria-label="返回大厅" title="离开房间，返回大厅" onClick={handleLeaveRoom}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 title={displayRoomTitle} className="text-title-md sm:text-display-lg font-bold truncate">{displayRoomTitle}</h1>
          {room?.hasPassword && <Lock aria-label="密码房" className="w-4 h-4 shrink-0 text-fg-secondary" />}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="secondary" className="font-num" aria-label="复制房间号" title="复制房间号" onClick={() => copyInvite('id')}>
            {copied === 'id' ? <Check className="w-4 h-4 text-emerald-ink" /> : <Copy className="w-4 h-4" />}
            <span className="max-w-36 truncate">#{room?.roomId || roomId}</span>
          </Button>
          {room?.roomCode && room.roomCode !== room.roomId && (
            <Button variant="secondary" className="font-num" aria-label="复制房间代码" title="复制房间代码" onClick={() => copyInvite('code')}>
              {copied === 'code' ? <Check className="w-4 h-4 text-emerald-ink" /> : <Copy className="w-4 h-4" />}
              {room.roomCode}
            </Button>
          )}
          <Button variant="teal" onClick={() => copyInvite('link')} disabled={!connected}>
            <Link2 className="w-4 h-4" />{copied === 'link' ? '链接已复制' : '复制邀请链接'}
          </Button>
        </div>
      </header>

      {copied && (
        <p role="status" className={cn('text-body-sm text-right', copied === 'failed' ? 'text-vermilion-ink' : 'text-emerald-ink')}>
          {copied === 'failed' ? '复制失败，请手动分享房间号。' :
            (copied === 'link' ? '邀请链接' : copied === 'code' ? '房间代码' : '房间号') + '已复制。' +
            (room?.hasPassword ? '请单独告知好友密码。' : '')}
        </p>
      )}
      {errorMessage && (
        <div role="alert" className="rounded-panel border border-vermilion-border bg-vermilion-soft px-4 py-3 text-body-sm text-vermilion-ink flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />{errorMessage}
        </div>
      )}

      <section aria-label="对战双方" className="orbit-duel-seats grid grid-cols-1 md:grid-cols-11 items-center gap-1 sm:gap-3 p-4 sm:p-7 border border-hairline-primary rounded-dialog">
        {[
          { player: me, mine: true, cover: deckCover, name: deckName },
          { player: opponent, mine: false, cover: opponentCover, name: opponent?.deckName },
        ].map(({ player, mine, cover, name }) => (
          <React.Fragment key={mine ? 'self' : 'opponent'}>
            {!mine && (
              <div aria-hidden="true" className="flex items-center gap-3 justify-center">
                <div className="h-px flex-1 bg-hairline-primary md:hidden" />
                <span className="font-display text-title-sm sm:text-title-md font-bold italic text-cobalt-ink">VS</span>
                <div className="h-px flex-1 bg-hairline-primary md:hidden" />
              </div>
            )}
            <div className={cn('md:col-span-5 min-w-0 flex items-center gap-4 sm:gap-6 py-2', !mine && 'md:flex-row-reverse md:text-right')}>
              <div className={cn('aspect-card w-16 sm:w-24 shrink-0 overflow-hidden rounded-md bg-surface flex items-center justify-center border',
                player ? 'shadow-card-physical border-hairline-primary' : 'border-dashed border-cobalt-border')}>
                {player && cover ? (
                  <img key={cover} src={getCardThumbnailUrl(cover)} alt="" className="w-full h-full object-cover" onError={(e) => handleThumbnailError(e, cover)} />
                ) : player || mine ? <Layers className="w-6 h-6 text-cobalt-ink" /> : <UserPlus className="w-6 h-6 text-cobalt-ink" />}
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                {player ? (
                  <>
                    <div className={cn('flex items-center gap-2 flex-wrap text-label-sm', !mine && 'md:justify-end')}>
                      <span className={mine ? 'text-cobalt-ink' : 'text-emerald-ink'}>{mine ? '我方' : '对手'}</span>
                      {player.userId === room?.creatorId && <span className="text-fg-secondary inline-flex items-center gap-1"><Crown className="w-3.5 h-3.5" />房主</span>}
                      {!player.isOnline || (mine && !connected)
                        ? <Badge variant="neutral"><WifiOff className="h-3 w-3" />离线</Badge>
                        : <Badge variant={player.isReady ? 'emerald' : 'neutral'} dot>{player.isReady ? '已准备' : '选择卡组中'}</Badge>}
                    </div>
                    <h2 className="font-bold text-title-md sm:text-display-lg truncate">{player.nickname || player.username}</h2>
                    <p className="text-body-sm text-fg-secondary truncate" title={name}>{name || '尚未确认卡组'}</p>
                  </>
                ) : mine ? (
                  <span className="text-fg-secondary text-body-md">{connection === 'offline' ? '正在重连…' : connection === 'rejected' ? '未加入房间' : '正在加入房间…'}</span>
                ) : (
                  <>
                    <h2 className="text-title-sm font-semibold">等待对手加入</h2>
                    <p className="text-body-sm text-fg-secondary">{room?.hasPassword ? '请将房号和密码发给好友。' : '可复制邀请链接发给好友。'}</p>
                  </>
                )}
              </div>
            </div>
          </React.Fragment>
        ))}
      </section>

      <section className="rounded-dialog border border-hairline-primary bg-surface px-4 py-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-title-md font-bold">选择出战卡组</h2>
            <p className="text-body-sm mt-1 text-fg-secondary">{isReady ? '卡组已锁定，取消准备后可以更换。' : '标准构筑为 50 张卡。'}</p>
          </div>
          <Link href="/decks" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 shrink-0 text-body-sm font-medium text-cobalt-ink hover:underline">
            <Layers className="w-4 h-4" />卡组工坊
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {availableDecks.map((deck) => {
            const active = selectedDeckId === deck.id;
            const wrongSize = deck.cardCount !== 50;
            return (
              <button key={deck.id} type="button" aria-pressed={active} title={deck.name}
                disabled={isReady || !connected || wrongSize}
                onClick={() => handleSelectDeck(deck.id)}
                className={cn('min-w-0 flex items-center rounded-panel gap-3 border p-3 text-left transition-colors disabled:cursor-not-allowed',
                  active ? 'ring-1 ring-cobalt bg-cobalt-soft border-cobalt' :
                    'border-hairline-primary bg-surface enabled:hover:bg-surface-2 enabled:hover:border-cobalt-border disabled:opacity-60')}>
                <span className="shrink-0 w-11 aspect-card rounded-sm overflow-hidden bg-sunken flex items-center justify-center">
                  {deck.coverImage ? (
                    <img src={getCardThumbnailUrl(deck.coverImage)} onError={(e) => handleThumbnailError(e, deck.coverImage)} alt="" className="w-full h-full object-cover" />
                  ) : <Layers className="w-4 h-4 text-fg-muted" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-body-md">{deck.name}</span>
                  <span className={cn('block text-label-sm mt-1.5', wrongSize ? 'text-vermilion-ink' : 'text-fg-secondary')}>
                    {deck.isOfficial ? '官方预组' : '自定义'} · {deck.cardCount}/50 张{wrongSize ? ' · 数量不符' : ''}
                  </span>
                </span>
                {active && <CheckCircle2 className="w-5 h-5 shrink-0 text-cobalt-ink" />}
              </button>
            );
          })}
        </div>
      </section>

      <div className="lg:sticky lg:bottom-2 lg:z-sticky rounded-dialog p-4 sm:p-5 flex flex-wrap items-center gap-3 justify-between shadow-float bg-elevated border border-hairline-primary">
        <div role="status" className="inline-flex gap-2 items-center text-body-sm text-fg-secondary">
          {isReady && opponent?.isReady ? <CheckCircle2 className="w-4 h-4 text-emerald-ink shrink-0" /> :
            <Clock className="w-4 h-4 text-cobalt-ink shrink-0" />}
          {getReadyHint()}
        </div>
        <div className="flex gap-2 flex-wrap w-full sm:w-auto">
          {connection === 'rejected' ? <Button size="lg" onClick={handleLeaveRoom}>返回大厅</Button> : (
            <Button size="lg" variant={isReady ? 'secondary' : 'primary'} disabled={!connected || !usableDeck}
              className="flex-1 sm:flex-none" onClick={handleToggleReady}>
              <CheckCircle2 className="w-4 h-4" />{isReady ? '取消准备' : '准备出战'}
            </Button>
          )}
          {isHost && (
            <Button size="lg" variant="primary" disabled={!canStart}
              className="flex-1 sm:flex-none" onClick={handleStartGame}>
              <Play className="w-4 h-4 fill-current" />开始作战
            </Button>
          )}
        </div>
      </div>

      <Dialog open={passwordPrompt.open} onClose={handleLeaveRoom} closeOnBackdrop={false} title="输入房间密码" size="sm"
        footer={
          <>
            <Button onClick={handleLeaveRoom}>返回大厅</Button>
            <Button variant="primary" type="submit" form="room-password-form">进入房间</Button>
          </>
        }>
        <form id="room-password-form" onSubmit={handleSubmitPassword} className="space-y-4">
          <p className="text-body-sm text-fg-secondary break-all">房间 #{roomId} 需要密码，请向房主索取。</p>
          <Input type="password" autoFocus autoComplete="off" maxLength={128} value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)} placeholder="请输入房间密码" aria-label="房间密码"
            leftSlot={<Lock className="w-4 h-4" />} error={passwordPrompt.error} />
        </form>
      </Dialog>
    </AppShell>
  );
}

export default function RoomWaitingPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center p-6 text-fg-secondary">
        <Clock className="w-7 h-7 mb-3 text-cobalt" />
        <p className="text-body-sm">正在进入房间…</p>
      </div>
    }>
      <RoomWaitingContent />
    </Suspense>
  );
}
