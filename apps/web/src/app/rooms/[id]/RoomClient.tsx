'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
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
  Shield,
  Users,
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
  Panel,
} from '@/components/ui';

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
  if (official?.coverImage) return official.coverImage;
  return OFFICIAL_STARTER_DECKS[0]?.coverImage;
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
  const [copiedId, setCopiedId] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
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
  }, []);

  useEffect(() => {
    try {
      const rawUserDecks = localStorage.getItem('zhanshuang_user_decks');
      if (rawUserDecks) {
        const parsed = JSON.parse(rawUserDecks);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const userDeckOptions: DeckOption[] = parsed.map((d: any) => {
            const firstCard = Array.isArray(d.cards) ? d.cards[0] : undefined;
            const firstDef = firstCard
              ? findCardByNumberOrId(firstCard.cardNumber || firstCard.cardId)
              : undefined;
            const fallbackCover =
              d.coverImage ||
              firstCard?.imageUrl ||
              firstDef?.imageUrl ||
              (firstDef ? `/cards/${firstDef.cardNumber}.png` : undefined);
            return {
              id: d.id,
              name: d.name,
              cardCount: Array.isArray(d.cards)
                ? d.cards.reduce((sum: number, c: any) => sum + (c.count || 1), 0)
                : 50,
              isOfficial: false,
              coverImage: fallbackCover,
            };
          });
          setAvailableDecks([...DEFAULT_DECKS, ...userDeckOptions]);
        }
      }
    } catch {}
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
      socket.emit('room:join', {
        roomId,
        title: titleParam || undefined,
        password: roomPasswordRef.current,
        username: userDisplayNameRef.current || getSocketUsername(),
      });
    };

    if (socket.connected) {
      doJoin();
    } else {
      socket.connect();
    }

    const handleRoomState = (updatedRoom: PublicRoomState) => {
      setRoom(updatedRoom);
      roomRef.current = updatedRoom;
      setPasswordPrompt({ open: false });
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
      errorTimerRef.current = setTimeout(() => setErrorMessage(null), 5000);
    };

    socket.on('connect', doJoin);
    socket.on('room:state_updated', handleRoomState);
    socket.on('room:closed', handleRoomClosed);
    socket.on('game:sync_state', handleSyncState);
    socket.on('game:error', handleError);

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

    fetch(apiUrl(`/api/rooms/${encodeURIComponent(roomId)}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.success && json?.data) {
          setRoom(json.data);
          roomRef.current = json.data;
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (
        !navigatingToGameRef.current &&
        roomRef.current?.status !== RoomStatus.PLAYING &&
        socket.connected
      ) {
        socket.emit('room:leave', { roomId });
      }
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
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

  async function handleCopyRoomId() {
    if (!(await copyText(roomId))) return;
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  async function handleCopyCode() {
    if (!room?.roomCode) return;
    if (!(await copyText(room.roomCode))) return;
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  const me =
    room?.players.find((p) => p.userId === myUserId) ||
    (room &&
    room.players.length === 1 &&
    (room.creatorId === myUserId || room.players[0].userId === myUserId)
      ? room.players[0]
      : undefined);

  const isReady = me?.isReady ?? false;
  const isHost =
    room?.creatorId === myUserId ||
    (room && room.players.length > 0 && room.players[0]?.userId === myUserId);

  const canStart =
    Boolean(isHost) &&
    room?.players.length === 2 &&
    room.players.every((p) => p.isReady);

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
    navigatingToGameRef.current = true;
    const socket = getSocket(myUserId, myNickname);
    socket.emit('room:start', { roomId });
  }

  function handleLeaveRoom() {
    const socket = getSocket(myUserId, myNickname);
    socket.emit('room:leave', { roomId });
    router.push('/rooms');
  }

  const seat0 = room?.players.find((p) => p.seatIndex === 0);
  const seat1 = room?.players.find((p) => p.seatIndex === 1);
  const displayRoomTitle = room?.title || titleParam || `作战演习室 ${roomId}`;

  const seat0IsMe = seat0?.userId === myUserId;
  const seat1IsMe = seat1?.userId === myUserId;
  const bothJoined = Boolean(seat0 && seat1);
  const bothReady = Boolean(seat0?.isReady && seat1?.isReady);

  const deckCoverMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of availableDecks) {
      if (d.coverImage) m.set(d.id, d.coverImage);
    }
    return m;
  }, [availableDecks]);

  const seat0Cover = seat0
    ? deckCoverMap.get(seat0.deckId || '') || resolveSeatCoverImage(seat0.deckId, seat0.deckName)
    : undefined;
  const seat1Cover = seat1
    ? deckCoverMap.get(seat1.deckId || '') || resolveSeatCoverImage(seat1.deckId, seat1.deckName)
    : undefined;

  const startDisabledReason = !bothJoined
    ? '等待挑战者加入后方可开战'
    : !bothReady
      ? '等待双方确认卡组并点击准备'
      : '';

  return (
    <AppShell className="space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-sm border border-vermilion-border bg-vermilion-soft px-4 py-3 text-body-sm text-vermilion-ink flex items-center gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* 顶部房间指令条 */}
      <Panel padded={false} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <Button variant="secondary" size="md" onClick={handleLeaveRoom} className="shrink-0">
            <ArrowLeft className="w-4 h-4" />
            <span>返回大厅</span>
          </Button>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-title-md font-bold text-fg truncate">
                {displayRoomTitle}
              </h1>

              <button
                type="button"
                onClick={handleCopyRoomId}
                title="点击复制 Room ID 分享给对手"
                className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full border border-cobalt-border bg-cobalt-soft text-cobalt-ink text-label-sm font-mono hover:bg-cobalt hover:text-fg-on-accent transition-colors cursor-pointer"
              >
                <span>ID {roomId}</span>
                {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>

              {room?.roomCode && room.roomCode !== roomId && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="点击复制房间代码"
                  className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full border border-hairline-primary bg-surface-2 text-fg-secondary text-label-sm font-mono hover:border-hairline-strong hover:text-fg transition-colors cursor-pointer"
                >
                  <span>CODE {room.roomCode}</span>
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
            <p className="font-mono text-micro uppercase text-fg-muted">
              PRE-BATTLE STAGING · DUAL-SEAT CONFIGURATION
            </p>
          </div>
        </div>

        {/* 三步整备指示条 */}
        <div className="flex flex-wrap items-center gap-2 text-label-sm">
          {[
            { step: '01', label: '双方入座', done: bothJoined },
            { step: '02', label: '确认准备', done: bothReady },
            { step: '03', label: '房主开局', done: false },
          ].map((s, idx) => {
            const isCurrent = idx === (bothReady ? 2 : bothJoined ? 1 : 0);
            return (
              <React.Fragment key={s.step}>
                <div
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 border',
                    s.done
                      ? 'border-emerald-border bg-emerald-soft text-emerald-ink font-medium'
                      : isCurrent
                        ? 'border-cobalt-border bg-cobalt-soft text-cobalt-ink font-medium'
                        : 'border-hairline-subtle bg-sunken text-fg-muted',
                  )}
                >
                  <span className="font-mono text-micro">{s.step}</span>
                  <span>{s.label}</span>
                </div>
                {idx < 2 && <span className="text-fg-subtle">→</span>}
              </React.Fragment>
            );
          })}
        </div>
      </Panel>

      {/* 对称双席位决战准备台 */}
      <div className="relative rounded-dialog border border-hairline-primary bg-surface shadow-ceramic overflow-hidden">
        {/* 中央 VS 建筑标尺徽标 */}
        <div
          aria-hidden="true"
          className={cn(
            'hidden md:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 h-12 w-12 rounded-full border items-center justify-center shadow-float transition-colors',
            bothReady
              ? 'bg-vermilion border-transparent text-fg-on-accent'
              : 'bg-surface border-hairline-strong text-vermilion-ink',
          )}
        >
          <span className="font-mono text-label-sm font-bold">VS</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-hairline-subtle">
          {/* SEAT 01 房主席 */}
          <div className="relative p-6 md:p-7 flex flex-col justify-between min-h-64 bg-surface">
            <span
              aria-hidden="true"
              className={cn(
                'absolute left-0 top-0 bottom-0 w-1',
                seat0IsMe ? 'bg-cobalt' : 'bg-vermilion',
              )}
            />

            <div className="flex items-center justify-between gap-2 pl-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn('h-2 w-2 rounded-full', seat0IsMe ? 'bg-cobalt' : 'bg-vermilion')}
                />
                <span className="font-mono text-eyebrow uppercase text-fg-muted">
                  SEAT 01 · {seat0IsMe ? '我方席位' : 'HOST'}
                </span>
              </div>
              {seat0?.isReady ? (
                <Badge variant="emerald" dot>
                  已就绪 READY
                </Badge>
              ) : (
                <Badge variant="neutral">整备中</Badge>
              )}
            </div>

            {seat0 ? (
              <div className="my-auto py-5 pl-2 flex items-center gap-4">
                <div className="w-16 shrink-0 aspect-card rounded-sm overflow-hidden border border-hairline-primary bg-sunken shadow-xs">
                  {seat0Cover ? (
                    <img
                      src={getCardThumbnailUrl(seat0Cover)}
                      onError={(e) => handleThumbnailError(e, seat0Cover)}
                      alt={seat0.deckName || 'P1 卡组'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-fg-muted font-mono font-bold">
                      P1
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-title-md font-bold text-fg truncate">
                      {seat0.nickname}
                    </h2>
                    {seat0IsMe && <Badge variant="cobalt">我方</Badge>}
                  </div>
                  <p className="font-mono tabular-nums text-micro text-fg-muted">
                    UID {seat0.userId.slice(-8)}
                  </p>
                  <div className="inline-flex items-center gap-1.5 rounded-sm border border-hairline-subtle bg-surface-2 px-2.5 py-1 text-label-sm text-fg-secondary max-w-full">
                    <Layers className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
                    <span className="truncate">
                      {seat0.deckName || '灰鸦特遣初始牌组 (ST01)'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="my-auto py-10 flex flex-col items-center text-fg-muted">
                <Clock className="w-7 h-7 animate-spin mb-2 text-cobalt-ink" />
                <span className="text-body-sm">正在连接房主席位...</span>
              </div>
            )}

            <div className="pt-3 pl-2 border-t border-hairline-subtle flex items-center justify-between text-label-sm text-fg-muted">
              <span>身份：房间房主</span>
              <span className="font-mono text-emerald-ink">● ONLINE</span>
            </div>
          </div>

          {/* SEAT 02 挑战者席 */}
          <div className="relative p-6 md:p-7 flex flex-col justify-between min-h-64 bg-surface">
            <span
              aria-hidden="true"
              className={cn(
                'absolute right-0 top-0 bottom-0 w-1',
                seat1IsMe ? 'bg-cobalt' : 'bg-vermilion',
              )}
            />

            <div className="flex items-center justify-between gap-2 pr-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn('h-2 w-2 rounded-full', seat1IsMe ? 'bg-cobalt' : 'bg-vermilion')}
                />
                <span className="font-mono text-eyebrow uppercase text-fg-muted">
                  SEAT 02 · {seat1IsMe ? '我方席位' : 'CHALLENGER'}
                </span>
              </div>
              {seat1?.isReady ? (
                <Badge variant="emerald" dot>
                  已就绪 READY
                </Badge>
              ) : seat1 ? (
                <Badge variant="neutral">整备中</Badge>
              ) : (
                <Badge variant="outline">空席位</Badge>
              )}
            </div>

            {seat1 ? (
              <div className="my-auto py-5 pr-2 flex items-center gap-4">
                <div className="w-16 shrink-0 aspect-card rounded-sm overflow-hidden border border-hairline-primary bg-sunken shadow-xs">
                  {seat1Cover ? (
                    <img
                      src={getCardThumbnailUrl(seat1Cover)}
                      onError={(e) => handleThumbnailError(e, seat1Cover)}
                      alt={seat1.deckName || 'P2 卡组'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-fg-muted font-mono font-bold">
                      P2
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-title-md font-bold text-fg truncate">
                      {seat1.nickname}
                    </h2>
                    {seat1IsMe && <Badge variant="cobalt">我方</Badge>}
                  </div>
                  <p className="font-mono tabular-nums text-micro text-fg-muted">
                    UID {seat1.userId.slice(-8)}
                  </p>
                  <div className="inline-flex items-center gap-1.5 rounded-sm border border-hairline-subtle bg-surface-2 px-2.5 py-1 text-label-sm text-fg-secondary max-w-full">
                    <Layers className="w-3.5 h-3.5 text-cobalt-ink shrink-0" />
                    <span className="truncate">
                      {seat1.deckName || '灰鸦特遣初始牌组 (ST01)'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="my-auto py-8 px-4 rounded-panel border border-dashed border-hairline-strong bg-vitrine-grid flex flex-col items-center text-center text-fg-muted">
                <div className="h-11 w-11 rounded-full border border-hairline-primary bg-surface flex items-center justify-center mb-3 shadow-xs">
                  <Users className="w-5 h-5 text-cobalt-ink" />
                </div>
                <span className="text-body-sm font-medium text-fg-secondary">
                  等待第二位指挥官接入对局...
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleCopyRoomId}
                  className="mt-3 font-mono"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5 text-emerald" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId ? '已复制房间号' : `复制并邀请对手 (${roomId})`}</span>
                </Button>
              </div>
            )}

            <div className="pt-3 pr-2 border-t border-hairline-subtle flex items-center justify-between text-label-sm text-fg-muted">
              <span>身份：挑战玩家</span>
              <span className="font-mono">
                {seat1 ? <span className="text-emerald-ink">● ONLINE</span> : '○ WAITING'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 底部出战卡组托盘 + 准备控制台 */}
      <Panel
        accentTop="cobalt"
        eyebrow="DECK SELECTION & STAGING"
        title="选择出战卡组（官方 5.1 标准 50 张）"
        headerRight={
          <div className="flex items-center gap-2">
            {isReady && <Badge variant="amber">已准备锁定 · 取消后可切换</Badge>}
            <Link href="/decks">
              <Button variant="ghost" size="xs">
                <Layers className="w-3.5 h-3.5" />
                <span>卡组工坊</span>
              </Button>
            </Link>
          </div>
        }
        className="space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {availableDecks.map((d) => {
            const active = selectedDeckId === d.id;
            return (
              <button
                key={d.id}
                type="button"
                disabled={isReady}
                onClick={() => handleSelectDeck(d.id)}
                className={cn(
                  'group flex items-center gap-3 p-2.5 rounded-sm border text-left transition-all duration-fast cursor-pointer disabled:cursor-not-allowed disabled:opacity-65',
                  active
                    ? 'border-cobalt bg-cobalt-soft/60 shadow-xs ring-1 ring-cobalt'
                    : 'border-hairline-primary bg-surface hover:border-hairline-strong hover:bg-surface-2',
                )}
              >
                <div className="w-9 aspect-card shrink-0 rounded-xs bg-sunken border border-hairline-subtle overflow-hidden">
                  {d.coverImage ? (
                    <img
                      src={getCardThumbnailUrl(d.coverImage)}
                      onError={(e) => handleThumbnailError(e, d.coverImage)}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-fg-disabled">
                      <Layers className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        'font-mono text-micro uppercase font-semibold',
                        d.isOfficial ? 'text-amber-ink' : 'text-cobalt-ink',
                      )}
                    >
                      {d.isOfficial ? 'OFFICIAL' : 'CUSTOM'}
                    </span>
                    <span className="font-mono tabular-nums text-micro text-fg-muted">
                      {d.cardCount}/50
                    </span>
                  </div>
                  <div className="text-label-sm font-semibold text-fg truncate mt-0.5">
                    {d.name}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="pt-4 border-t border-hairline-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-body-sm text-fg-secondary">
            {isHost && startDisabledReason ? (
              <span className="inline-flex items-center gap-1.5 text-amber-ink font-medium">
                <Clock className="w-4 h-4" />
                <span>{startDisabledReason}</span>
              </span>
            ) : !isHost ? (
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-cobalt-ink" />
                <span>选定出战卡组后点击「准备出战」，等待房主启动对战</span>
              </span>
            ) : (
              <span className="text-emerald-ink font-medium inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>双方已就绪，点击「开始作战」立即开局</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 justify-end">
            <Button
              variant={isReady ? 'secondary' : 'primary'}
              size="lg"
              onClick={handleToggleReady}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isReady ? '取消准备' : '准备出战'}</span>
            </Button>

            {isHost && (
              <Button
                variant="danger"
                size="lg"
                disabled={!canStart}
                onClick={handleStartGame}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>开始作战</span>
              </Button>
            )}
          </div>
        </div>
      </Panel>

      {/* 密码校验弹窗 */}
      <Dialog
        open={passwordPrompt.open}
        onClose={() => router.push('/rooms')}
        closeOnBackdrop={false}
        title="该房间已设置密码"
        subtitle="ENCRYPTED ROOM ACCESS"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => router.push('/rooms')}>
              返回大厅
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="room-password-form"
            >
              <span>进入房间</span>
            </Button>
          </>
        }
      >
        <form id="room-password-form" onSubmit={handleSubmitPassword} className="space-y-3">
          <div className="flex items-center gap-2 text-label-sm text-amber-ink">
            <Lock className="w-4 h-4 shrink-0" />
            <span>此房间为加密对局通道，需要输入房主设定的密码。</span>
          </div>
          <Input
            type="password"
            autoFocus
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="请输入房间密码"
            aria-label="房间密码"
            error={passwordPrompt.error}
          />
        </form>
      </Dialog>
    </AppShell>
  );
}

export default function RoomWaitingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-orbital-grid flex flex-col items-center justify-center p-6 text-fg-secondary">
          <Clock className="w-7 h-7 animate-spin mb-3 text-cobalt" />
          <p className="text-body-sm">正在同步作战房间状态...</p>
        </div>
      }
    >
      <RoomWaitingContent />
    </Suspense>
  );
}
