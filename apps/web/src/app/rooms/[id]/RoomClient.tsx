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
  HudBrackets,
  HudRule,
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
  const displayRoomTitle = room?.title || titleParam || `作战推演室 ${roomId}`;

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
      {/* 错误警示 */}
      {errorMessage && (
        <div
          role="alert"
          className="border border-line-crimson bg-crimson-900/60 px-4 py-3 text-body-sm text-crimson-400 flex items-center gap-2.5 animate-in fade-in duration-fast"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* 顶部房间信息与三步整备进度条 */}
      <header className="border-b border-line pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 pgr-enter">
        <div className="flex items-start gap-3.5">
          <Button variant="secondary" size="md" onClick={handleLeaveRoom} className="shrink-0">
            <ArrowLeft className="w-4 h-4" />
            <span>返回大厅</span>
          </Button>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-title font-bold text-fg tracking-wide">
                {displayRoomTitle}
              </h1>

              <button
                type="button"
                onClick={handleCopyRoomId}
                title="点击复制 Room ID 分享给对手"
                className="inline-flex items-center gap-1.5 h-7 px-2.5 border border-line-teal bg-teal-900/50 text-teal-400 text-caption font-num hover:bg-teal-400/20 transition-colors cursor-pointer"
              >
                <span>ID: {roomId}</span>
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-success" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>

              {room?.roomCode && room.roomCode !== roomId && (
                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="点击复制房间代号"
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 border border-line bg-ink-850 text-fg-secondary text-caption font-num hover:border-line-strong hover:text-fg transition-colors cursor-pointer"
                >
                  <span>CODE: {room.roomCode}</span>
                  {copiedCode ? (
                    <Check className="w-3.5 h-3.5 text-success" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            <p className="font-display text-hud uppercase text-fg-muted">
              PRE-BATTLE STAGING ROOM // AUTHORITATIVE ENGINE READY
            </p>
          </div>
        </div>

        {/* 三步整备指示条 */}
        <div className="flex flex-wrap items-center gap-2 text-caption">
          {[
            { step: '01', label: '等待对手', done: bothJoined },
            { step: '02', label: '确认卡组准备', done: bothReady },
            { step: '03', label: '房主启动作战', done: false },
          ].map((s, idx) => (
            <React.Fragment key={s.step}>
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 border ${
                  s.done
                    ? 'border-line-teal bg-teal-900/50 text-teal-400'
                    : idx === (bothReady ? 2 : bothJoined ? 1 : 0)
                      ? 'border-line-crimson bg-crimson-900/50 text-fg'
                      : 'border-line bg-ink-900 text-fg-muted'
                }`}
              >
                <span className="font-num text-hud">{s.step}</span>
                <span>{s.label}</span>
              </div>
              {idx < 2 && <span className="text-fg-disabled">→</span>}
            </React.Fragment>
          ))}
        </div>
      </header>

      {/* 双指挥官 VS 决战舞台 */}
      <div className="relative pgr-chamfer-frame clip-corner-md shadow-overlay pgr-enter pgr-delay-1">
        <div className="relative pgr-chamfer-frame-inner bg-hero-atmosphere grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-line overflow-hidden">
          {/* 中央纵向光刃与切角 VS 徽标 (桌面端) */}
          <span
            aria-hidden="true"
            className="hidden md:block absolute left-1/2 top-4 bottom-4 w-0.5 -translate-x-1/2 pgr-vs-slash z-10 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className={`hidden md:flex absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 h-14 w-14 border clip-corner-sm items-center justify-center shadow-overlay transition-colors ${
              bothReady
                ? 'bg-crimson-500 border-crimson-400 text-fg'
                : 'bg-ink-950 border-line-strong text-crimson-400'
            }`}
          >
            <span className="font-display text-title-sm font-bold italic">VS</span>
          </div>

          {/* SEAT 01 房主席 */}
          <div className="relative p-6 md:p-8 flex flex-col justify-between min-h-72 overflow-hidden">
            <span
              aria-hidden="true"
              className={`absolute left-0 top-0 bottom-0 w-1 z-20 ${
                seat0IsMe ? 'bg-teal-400' : 'bg-crimson-500'
              }`}
            />

            {seat0Cover && (
              <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 bottom-0 w-2/5 opacity-25 overflow-hidden">
                <img
                  src={getCardThumbnailUrl(seat0Cover)}
                  onError={(e) => handleThumbnailError(e, seat0Cover)}
                  alt=""
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-ink-900 via-ink-900/70 to-transparent" />
              </div>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 ${seat0IsMe ? 'bg-teal-400' : 'bg-crimson-500'}`}
                />
                <span className="font-display text-hud uppercase text-fg-muted">
                  SEAT 01 // {seat0IsMe ? 'MY COMMAND' : 'HOST COMMANDER'}
                </span>
              </div>
              {seat0?.isReady ? (
                <span className="px-2.5 py-0.5 border border-success/70 bg-success/15 text-success font-display text-hud font-bold uppercase inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>READY // 已就绪</span>
                </span>
              ) : (
                <Badge variant="neutral">整备中</Badge>
              )}
            </div>

            {seat0 ? (
              <div className="relative z-10 my-auto py-6 flex items-center gap-4">
                <div
                  className={`h-16 w-16 shrink-0 border clip-corner-sm bg-ink-950/90 flex flex-col items-center justify-center ${
                    seat0IsMe ? 'border-teal-400 text-teal-400' : 'border-crimson-500 text-crimson-400'
                  }`}
                >
                  <span className="font-display text-hud text-fg-muted">P1</span>
                  <span className="text-title font-bold leading-none mt-0.5">
                    {seat0.nickname.substring(0, 1) || '01'}
                  </span>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-title font-bold text-fg truncate">{seat0.nickname}</h2>
                    {seat0IsMe && <Badge variant="teal">我方</Badge>}
                  </div>
                  <p className="font-num tabular-nums text-caption text-fg-muted">
                    UID {seat0.userId.slice(-8)}
                  </p>
                  <div className="inline-flex items-center gap-2 border border-line bg-ink-950/85 px-3 py-1 text-caption text-fg-secondary max-w-full">
                    <Layers className="w-3.5 h-3.5 text-gold-300 shrink-0" />
                    <span className="truncate">
                      {seat0.deckName || '灰鸦特遣初始牌组 (ST01)'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="relative z-10 my-auto py-10 flex flex-col items-center text-fg-muted">
                <Clock className="w-7 h-7 animate-spin mb-2" />
                <span className="text-body-sm">正在连接房主席位...</span>
              </div>
            )}

            <div className="relative z-10 pt-3 border-t border-line flex items-center justify-between text-caption text-fg-muted">
              <span>身份：作战房主</span>
              <span className="font-num text-teal-400">● ONLINE</span>
            </div>
          </div>

          {/* SEAT 02 挑战者席 */}
          <div className="relative p-6 md:p-8 flex flex-col justify-between min-h-72 overflow-hidden">
            <span
              aria-hidden="true"
              className={`absolute right-0 top-0 bottom-0 w-1 z-20 ${
                seat1IsMe ? 'bg-teal-400' : 'bg-crimson-500'
              }`}
            />

            {seat1Cover && (
              <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 bottom-0 w-2/5 opacity-25 overflow-hidden">
                <img
                  src={getCardThumbnailUrl(seat1Cover)}
                  onError={(e) => handleThumbnailError(e, seat1Cover)}
                  alt=""
                  className="w-full h-full object-cover object-top"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-ink-900 via-ink-900/70 to-transparent" />
              </div>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 ${seat1IsMe ? 'bg-teal-400' : 'bg-crimson-500'}`}
                />
                <span className="font-display text-hud uppercase text-fg-muted">
                  SEAT 02 // {seat1IsMe ? 'MY COMMAND' : 'CHALLENGER'}
                </span>
              </div>
              {seat1?.isReady ? (
                <span className="px-2.5 py-0.5 border border-success/70 bg-success/15 text-success font-display text-hud font-bold uppercase inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>READY // 已就绪</span>
                </span>
              ) : seat1 ? (
                <Badge variant="neutral">整备中</Badge>
              ) : (
                <Badge variant="outline">空席位</Badge>
              )}
            </div>

            {seat1 ? (
              <div className="relative z-10 my-auto py-6 flex items-center gap-4">
                <div
                  className={`h-16 w-16 shrink-0 border clip-corner-sm bg-ink-950/90 flex flex-col items-center justify-center ${
                    seat1IsMe ? 'border-teal-400 text-teal-400' : 'border-crimson-500 text-crimson-400'
                  }`}
                >
                  <span className="font-display text-hud text-fg-muted">P2</span>
                  <span className="text-title font-bold leading-none mt-0.5">
                    {seat1.nickname.substring(0, 1) || '02'}
                  </span>
                </div>

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-title font-bold text-fg truncate">{seat1.nickname}</h2>
                    {seat1IsMe && <Badge variant="teal">我方</Badge>}
                  </div>
                  <p className="font-num tabular-nums text-caption text-fg-muted">
                    UID {seat1.userId.slice(-8)}
                  </p>
                  <div className="inline-flex items-center gap-2 border border-line bg-ink-950/85 px-3 py-1 text-caption text-fg-secondary max-w-full">
                    <Layers className="w-3.5 h-3.5 text-gold-300 shrink-0" />
                    <span className="truncate">
                      {seat1.deckName || '灰鸦特遣初始牌组 (ST01)'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="relative z-10 my-auto py-8 px-4 border border-dashed border-line-strong pgr-diagonal-hatch flex flex-col items-center text-center text-fg-muted">
                <div className="h-12 w-12 border border-line bg-ink-950 flex items-center justify-center mb-3">
                  <Users className="w-5 h-5 text-fg-muted" />
                </div>
                <span className="text-body-sm font-medium text-fg-secondary">
                  等待二号位指挥官接入战局...
                </span>
                <Button
                  variant="teal"
                  size="sm"
                  onClick={handleCopyRoomId}
                  className="mt-3 font-num"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedId ? '已复制房间号' : `复制并邀请对手 (${roomId})`}</span>
                </Button>
              </div>
            )}

            <div className="relative z-10 pt-3 border-t border-line flex items-center justify-between text-caption text-fg-muted">
              <span>身份：参演挑战方</span>
              <span className="font-num">
                {seat1 ? <span className="text-teal-400">● ONLINE</span> : '○ WAITING'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <HudRule code="DEPLOYMENT CONFIGURATION" />

      {/* 底部可视化出战卡组托盘 + 准备控制栏 */}
      <div className="border border-line bg-ink-850 p-5 space-y-5 shadow-inset-top pgr-enter pgr-delay-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line pb-3">
          <div className="flex items-center gap-2 text-caption text-fg-secondary font-medium">
            <Shield className="w-4 h-4 text-teal-400 shrink-0" />
            <span>选择出战卡组（符合 5.1 规则书 50 张标准）</span>
            {isReady && (
              <Badge variant="gold">已准备锁定 · 取消准备后可切换卡组</Badge>
            )}
          </div>
          <Link href="/decks">
            <Button variant="ghost" size="sm">
              <Layers className="w-3.5 h-3.5" />
              <span>前往构筑卡组</span>
            </Button>
          </Link>
        </div>

        {/* 可视化卡组选择卡片条 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {availableDecks.map((d) => {
            const active = selectedDeckId === d.id;
            return (
              <button
                key={d.id}
                type="button"
                disabled={isReady}
                onClick={() => handleSelectDeck(d.id)}
                className={`group relative flex items-center gap-3 p-2.5 border text-left transition-colors duration-fast cursor-pointer disabled:cursor-not-allowed disabled:opacity-70 ${
                  active
                    ? 'border-teal-400 border-l-2 bg-teal-900/40 text-fg'
                    : 'border-line bg-ink-900 text-fg-secondary hover:border-line-strong hover:bg-ink-800'
                }`}
              >
                {active && <HudBrackets color="teal" size="sm" />}
                <div className="w-9 aspect-card shrink-0 bg-ink-950 border border-line overflow-hidden">
                  {d.coverImage ? (
                    <img
                      src={getCardThumbnailUrl(d.coverImage)}
                      onError={(e) => handleThumbnailError(e, d.coverImage)}
                      alt=""
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-fg-disabled">
                      <Layers className="w-4 h-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-display text-hud uppercase ${
                        d.isOfficial ? 'text-gold-300' : 'text-teal-400'
                      }`}
                    >
                      {d.isOfficial ? 'OFFICIAL' : 'CUSTOM'}
                    </span>
                    <span className="font-num text-hud text-fg-muted">
                      {d.cardCount}/50
                    </span>
                  </div>
                  <div className="text-caption font-semibold text-fg truncate mt-0.5">
                    {d.name}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* 准备与启动控制区 */}
        <div className="pt-2 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-caption text-fg-muted">
            {isHost && startDisabledReason ? (
              <span className="inline-flex items-center gap-1.5 text-gold-300">
                <Clock className="w-3.5 h-3.5" />
                <span>{startDisabledReason}</span>
              </span>
            ) : !isHost ? (
              <span>确认出战卡组后点击「准备出战」，等待房主启动对战</span>
            ) : (
              <span className="text-success inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>双方已就绪，点击「开始作战」立即开局</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 justify-end">
            <Button
              variant={isReady ? 'secondary' : isHost ? 'teal' : 'primary'}
              size="lg"
              onClick={handleToggleReady}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isReady ? '取消准备' : '准备出战'}</span>
            </Button>

            {isHost && (
              <Button
                variant="primary"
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
      </div>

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
          <div className="flex items-center gap-2 text-caption text-gold-300">
            <Lock className="w-4 h-4 shrink-0" />
            <span>此房间为私密演习通道，需要输入房主设定的口令。</span>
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
        <div className="min-h-screen bg-ink-950 flex flex-col items-center justify-center p-6 text-fg-secondary">
          <Clock className="w-7 h-7 animate-spin mb-3 text-crimson-500" />
          <p className="text-body-sm">正在同步作战房间状态...</p>
        </div>
      }
    >
      <RoomWaitingContent />
    </Suspense>
  );
}
