'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus, ArrowRight, Lock, RefreshCw, Search, Hash, Zap, AlertCircle, X, Users, Globe2, KeyRound,
} from 'lucide-react';
import { PublicRoomState, RoomStatus } from '@zhanshuang/shared';
import { useAuth } from '@/lib/auth-context';
import { apiUrl } from '@/lib/api';
import { getSocket, getSocketUserId } from '@/lib/socket';
import { stashPendingRoomPassword } from '@/lib/room-password';
import { useGameStore } from '@/stores/game-store';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { OFFICIAL_STARTER_DECKS } from '@/lib/starter-decks';
import { cn } from '@/lib/cn';
import { AppShell, Button, Badge, Input, Dialog } from '@/components/ui';
import '@/styles/lobby.css';

type LobbyFilter = 'ALL' | 'WAITING' | 'PLAYING';

function isActiveRoom(room: PublicRoomState) {
  return room.status !== RoomStatus.CLOSED && room.status !== RoomStatus.FINISHED &&
    room.players?.length > 0;
}

function hasOpenSeat(room: PublicRoomState) {
  return room.status === RoomStatus.WAITING && room.players.length < 2;
}

function roomPath(room: PublicRoomState) {
  return room.status === RoomStatus.PLAYING && room.currentGameId
    ? '/game/' + encodeURIComponent(room.currentGameId)
    : '/rooms/' + encodeURIComponent(room.roomId);
}

function EmptyOrbit() {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 112" className="orbit-lobby-seal w-52 text-cobalt">
      <g fill="none" stroke="currentColor" transform="rotate(-18 120 56)">
        <ellipse cx="120" cy="56" rx="102" ry="26" opacity=".35" />
        <ellipse cx="120" cy="56" rx="90" ry="36" strokeDasharray="3 5" opacity=".45" />
        <circle cx="120" cy="56" r="34" opacity=".22" />
        <circle cx="120" cy="56" r="25" opacity=".36" />
        <circle cx="41" cy="69" r="5" stroke="none" fill="currentColor" />
      </g>
      <path d="M120 33 Q122 53 141 56 Q122 59 120 79 Q117 59 99 56 Q117 53 120 33" fill="currentColor" />
      <circle cx="183" cy="58" r="6" className="text-emerald" fill="currentColor" />
      <g fill="currentColor" opacity=".7">
        <circle cx="54" cy="25" r="2.5" /><circle cx="190" cy="76" r="2" />
        <circle cx="149" cy="10" r="1.5" /><circle cx="73" cy="95" r="1.5" />
      </g>
    </svg>
  );
}

export default function RoomsLobbyPage() {
  const router = useRouter();
  const { user, isLoading: authLoading = false, socketEpoch } = useAuth();
  const [rooms, setRooms] = useState<PublicRoomState[]>([]);
  const [syncState, setSyncState] = useState<'initial' | 'ok' | 'error'>('initial');
  const [refreshing, setRefreshing] = useState(false);
  const pendingRefresh = useRef<AbortController | null>(null);
  const [statusFilter, setStatusFilter] = useState<LobbyFilter>('ALL');
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [targetRoomId, setTargetRoomId] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [previewRoomId, setPreviewRoomId] = useState('');

  // 慢网时轮询不得覆盖较新的手动刷新。失败后保留上次结果，区别于真正的空大厅。
  const fetchRooms = useCallback(async (manual = false) => {
    if (pendingRefresh.current && !pendingRefresh.current.signal.aborted) {
      if (!manual) return;
      pendingRefresh.current.abort();
    }
    const request = new AbortController();
    pendingRefresh.current = request;
    if (manual) setRefreshing(true);
    try {
      const res = await fetch(apiUrl('/api/rooms'), { signal: request.signal });
      const json = res.ok ? await res.json() : null;
      if (request.signal.aborted) return;
      if (!json?.success || !Array.isArray(json.data)) {
        setSyncState('error');
        return;
      }
      setRooms(json.data.filter(isActiveRoom));
      setSyncState('ok');
    } catch {
      if (!request.signal.aborted) setSyncState('error');
    } finally {
      if (pendingRefresh.current === request) {
        pendingRefresh.current = null;
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    useGameStore.getState().reset();
  }, []);

  const [currentUserId, setCurrentUserId] = useState<string>('');
  useEffect(() => {
    if (authLoading) return;
    setCurrentUserId(user?.id || getSocketUserId());
  }, [user, authLoading]);

  useEffect(() => {
    if (authLoading) return;
    void fetchRooms();

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchRooms();
    }, 3000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') fetchRooms();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const socket = getSocket(user?.id || getSocketUserId(), user?.nickname || undefined);
    const handleRoomDeleted = ({ roomId }: { roomId: string }) => {
      setRooms((prev) => prev.filter((r) => r.roomId !== roomId));
    };
    const handleRoomStateUpdated = (updatedRoom: PublicRoomState) => {
      if (!isActiveRoom(updatedRoom)) {
        setRooms((prev) => prev.filter((r) => r.roomId !== updatedRoom.roomId));
      } else {
        setRooms((prev) => {
          const index = prev.findIndex((r) => r.roomId === updatedRoom.roomId);
          if (index >= 0) {
            const next = [...prev];
            next[index] = updatedRoom;
            return next;
          }
          return [updatedRoom, ...prev];
        });
      }
    };

    socket.on('room:deleted', handleRoomDeleted);
    socket.on('room:closed', handleRoomDeleted);
    socket.on('room:state_updated', handleRoomStateUpdated);

    return () => {
      pendingRefresh.current?.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      socket.off('room:deleted', handleRoomDeleted);
      socket.off('room:closed', handleRoomDeleted);
      socket.off('room:state_updated', handleRoomStateUpdated);
    };
  }, [user, authLoading, socketEpoch, fetchRooms]);

  const closeCreate = useCallback(() => setIsCreateOpen(false), []);

  const openCreate = useCallback(() => {
    setNewTitle(user?.nickname ? (user.nickname + '的房间').slice(0, 40) : '来一局卡牌对战');
    setNewPassword('');
    let id = '';
    do {
      id = Math.floor(100000 + Math.random() * 900000).toString();
    } while (rooms.some((room) => room.roomId === id || room.roomCode === id));
    setPreviewRoomId(id);
    setIsCreateOpen(true);
  }, [user?.nickname, rooms]);

  // 仅消费从首页带来的操作意图，保留其他查询参数及路由状态。
  useEffect(() => {
    if (authLoading) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('create') === '1') openCreate();
    else if (url.searchParams.get('join') === '1') document.getElementById('room-direct')?.focus();
    else return;
    url.searchParams.delete('create');
    url.searchParams.delete('join');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, [authLoading, openCreate]);

  function createRoom(event: React.FormEvent) {
    event.preventDefault();
    if (!newTitle.trim() || !previewRoomId) return;
    stashPendingRoomPassword(previewRoomId, newPassword.trim());
    router.push('/rooms/' + previewRoomId + '?title=' + encodeURIComponent(newTitle.trim()));
  }

  async function joinByCode(event: React.FormEvent) {
    event.preventDefault();
    if (joining) return;
    const key = targetRoomId.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) {
      setJoinError('请输入有效房间号或房间代码。');
      return;
    }
    setJoinError(null);
    setJoining(true);
    try {
      // 两个后端都支持按代码查询，原生连接必须使用返回的真实房间号。
      const res = await fetch(apiUrl('/api/rooms/' + encodeURIComponent(key)));
      if (res.status === 404) {
        setJoinError('找不到这个房间，请核对房间号或代码。');
        return;
      }
      const json = res.ok ? await res.json() : null;
      const room: PublicRoomState | undefined = json?.data;
      if (!json?.success || !room?.roomId) {
        setJoinError('暂时无法查询房间，请稍后再试。');
      } else if (!isActiveRoom(room)) {
        setJoinError('房间已关闭，请联系房主。');
      } else if (!hasOpenSeat(room) && !room.players.some((p) => p.userId === currentUserId)) {
        setJoinError(room.status === RoomStatus.PLAYING ? '对局已经开始。' : '房间已满，暂时无法加入。');
      } else {
        router.push(roomPath(room));
      }
    } catch {
      setJoinError('连接失败，请检查网络后重试。');
    } finally {
      setJoining(false);
    }
  }

  const myActiveRoom = rooms.find(
    (room) => room.status === RoomStatus.PLAYING && room.players.some((p) => p.userId === currentUserId),
  );
  const filters = [
    { id: 'ALL', label: '全部', count: rooms.length },
    { id: 'WAITING', label: '可加入', count: rooms.filter(hasOpenSeat).length },
    { id: 'PLAYING', label: '对战中', count: rooms.filter((r) => r.status === RoomStatus.PLAYING).length },
  ] as const;

  const visibleRooms = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter === 'WAITING' && !hasOpenSeat(r)) return false;
      if (statusFilter === 'PLAYING' && r.status !== RoomStatus.PLAYING) return false;
      if (onlyPublic && r.hasPassword) return false;
      return !q || [r.title, r.roomId, r.roomCode, ...r.players.map((p) => p.nickname || p.username)]
        .some((v) => v?.toLowerCase().includes(q));
    }).sort((a, b) => Number(hasOpenSeat(b)) - Number(hasOpenSeat(a)) || b.createdAt - a.createdAt);
  }, [rooms, statusFilter, onlyPublic, searchText]);

  function clearFilters() {
    setSearchText('');
    setOnlyPublic(false);
    setStatusFilter('ALL');
  }

  return (
    <AppShell className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-display-lg font-bold text-fg">对战大厅</h1>
        <span className="inline-flex items-center gap-2 text-label-sm text-fg-secondary" role="status">
          <span className={cn('w-2 h-2 rounded-full', syncState === 'ok' ? 'bg-emerald' : syncState === 'initial' ? 'bg-cobalt' : 'bg-vermilion')} />
          {syncState === 'ok' ? '每 3 秒自动刷新' : syncState === 'initial' ? '正在同步' : '同步中断'}
        </span>
      </header>

      {myActiveRoom && (
        <div role="status" className="flex items-center justify-between flex-wrap gap-3 p-4 rounded-panel bg-emerald-soft border border-emerald-border">
          <div className="flex gap-2 items-center font-medium text-body-md text-emerald-ink">
            <Zap className="w-4 h-4" />
            你在 #{myActiveRoom.roomId} 的对战仍在进行
          </div>
          <Button variant="primary" onClick={() => router.push(roomPath(myActiveRoom))}>重连战场</Button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <section className="orbit-lobby-banner lg:col-span-3 relative isolate overflow-hidden rounded-dialog border border-cobalt-border p-5 sm:px-8 sm:py-6">
          <div className="orbit-lobby-fan pointer-events-none" aria-hidden="true">
            {OFFICIAL_STARTER_DECKS.slice(0, 3).reverse().map(({ id, coverImage }) => (
              <img key={id} alt="" src={getCardThumbnailUrl(coverImage)}
                onError={(e) => handleThumbnailError(e, coverImage)} />
            ))}
          </div>
          <div className="relative z-10">
            <h2 className="text-title-md text-fg font-bold">约一场对决</h2>
            <p className="text-body-sm text-fg-secondary mt-1.5">创建房间，邀请好友加入。</p>
            <Button variant="primary" size="lg" className="mt-5" onClick={openCreate}>
              <Plus className="w-4 h-4" />新建对战室
            </Button>
          </div>
        </section>

        <form className="lg:col-span-2 flex flex-col justify-center rounded-dialog border border-hairline-primary bg-surface p-5 sm:px-7 sm:py-6" onSubmit={joinByCode}>
          <label htmlFor="room-direct" className="text-title-sm font-semibold text-fg flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-cobalt-ink" />凭房号加入
          </label>
          <div className="flex gap-2 mt-3">
            <Input id="room-direct" containerClassName="min-w-0 flex-1" value={targetRoomId}
              autoComplete="off" placeholder="房间号或房间代码" className="h-11"
              onChange={(e) => { setTargetRoomId(e.target.value); setJoinError(null); }}
              leftSlot={<Hash className="w-4 h-4" />} readOnly={joining} />
            <Button type="submit" variant="teal" size="lg" loading={joining} disabled={!targetRoomId.trim() || authLoading}>
              加入 <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
          {joinError && <p role="alert" className="text-label-sm text-vermilion-ink mt-2">{joinError}</p>}
        </form>
      </div>

      <section className="rounded-dialog border border-hairline-primary bg-surface shadow-xs overflow-hidden" aria-label="房间列表">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-4 sm:px-6 border-b border-hairline-subtle">
          <div className="flex flex-wrap gap-1" role="group" aria-label="房间状态">
            {filters.map(({ id, label, count }) => (
              <button key={id} type="button" aria-pressed={statusFilter === id} onClick={() => setStatusFilter(id)}
                className={cn('rounded-full px-3 h-9 flex items-center gap-1.5 text-body-sm font-semibold transition-colors',
                  statusFilter === id ? 'bg-cobalt-soft text-cobalt-ink' : 'text-fg-secondary hover:bg-sunken')}>
                {label}<span className="font-num text-label-sm">{count}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="search" placeholder="搜索房间或玩家" aria-label="搜索房间或玩家" value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              containerClassName="sm:w-60" leftSlot={<Search className="w-4 h-4" />} />
            <Button variant={onlyPublic ? 'teal' : 'ghost'} aria-pressed={onlyPublic} onClick={() => setOnlyPublic((v) => !v)}>
              <Globe2 className="w-4 h-4" />仅看无密码房
            </Button>
            <Button variant="icon" aria-label="刷新房间列表" title="刷新房间列表" onClick={() => void fetchRooms(true)}>
              <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} />
            </Button>
          </div>
        </div>
        {syncState === 'error' && (
          <div role="alert" className="flex items-center gap-2 px-5 py-3 text-vermilion-ink bg-vermilion-soft text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {rooms.length ? '同步失败，当前显示上一次的房间列表。' : '无法获取房间列表，正在重试。'}
          </div>
        )}
        {visibleRooms.length ? (
          <ul className="divide-y divide-hairline-subtle">
            {visibleRooms.map((room) => {
              const mine = room.players.some((p) => p.userId === currentUserId);
              const playing = room.status === RoomStatus.PLAYING;
              const free = hasOpenSeat(room);
              return (
                <li key={room.roomId} className="p-4 md:px-6 flex flex-wrap gap-3 items-center hover:bg-surface-2 transition-colors">
                  <div className="w-full md:flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-title-sm font-semibold truncate">{room.title}</h3>
                      {room.hasPassword && <Lock className="w-3.5 h-3.5 text-fg-muted shrink-0" aria-label="需要密码" />}
                      {mine && <Badge variant="cobalt">我在这里</Badge>}
                    </div>
                    <div className="mt-1.5 flex items-center gap-3 text-label-sm text-fg-muted">
                      <span className="font-num truncate max-w-36">#{room.roomId}</span>
                      <span className="inline-flex gap-1 items-center shrink-0"><Users className="w-3.5 h-3.5" />{room.players.length} / 2</span>
                      <span className="truncate">{room.players.map((p) => p.nickname || p.username).join(' · ')}</span>
                    </div>
                  </div>
                  <Badge variant={free ? 'emerald' : playing ? 'cobalt' : 'neutral'} dot>
                    {free ? '等待加入' : playing ? '对战中' : room.status === RoomStatus.READY ? '已就绪' : '整备中'}
                  </Badge>
                  <div className="ml-auto md:ml-6 w-32 flex justify-end">
                    {mine || free ? (
                      <Button variant={mine ? 'teal' : 'primary'} onClick={() => router.push(roomPath(room))}>
                        {mine ? playing ? '重连战场' : '返回房间' : '加入对战室'}
                        <ArrowRight className="w-4 h-4" />
                      </Button>
                    ) : (
                      <span className="text-body-sm text-fg-muted">{playing ? '对局已开始' : '席位已满'}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center text-center px-5 py-9">
            <EmptyOrbit />
            <h3 className="text-title-sm font-bold mt-3">
              {syncState === 'initial' ? '正在查找房间…' : syncState === 'error' ? '暂时无法连接大厅' :
                rooms.length ? '没有符合条件的房间' : '暂无活跃房间'}
            </h3>
            {syncState === 'ok' && (rooms.length ? (
              <Button variant="teal" className="mt-3" onClick={clearFilters}><X className="w-4 h-4" />清除筛选</Button>
            ) : (
              <p className="text-body-sm mt-1.5 text-fg-secondary">新建对战室，就能把邀请链接发给好友。</p>
            ))}
            {syncState === 'error' && <Button variant="secondary" className="mt-3" onClick={() => void fetchRooms(true)}>重新连接</Button>}
          </div>
        )}
      </section>

      <section aria-labelledby="online-play-guide" className="rounded-panel border border-hairline-primary bg-surface p-5 md:p-6">
        <h2 id="online-play-guide" className="text-title font-semibold text-fg">怎么在线玩战双TCG？</h2>
        <ol className="mt-3 grid list-inside list-decimal gap-2 text-body-sm text-fg-secondary sm:grid-cols-3">
          <li>点击「新建对战室」创建双人房间，把房间号或邀请链接发给好友；也可以输入对方的房间号或房间代码加入。</li>
          <li>双方在等待室选择官方预组或自己构筑的 50 张卡组，并完成准备。</li>
          <li>房主点击开局后进入对战；对局结束后可在对局历史中逐回合复盘。</li>
        </ol>
        <p className="mt-3 text-body-sm text-fg-secondary">
          还不熟悉规则？先看<Link href="/guide" className="text-cobalt-ink hover:underline">新手指南</Link>，或到<Link href="/decks" className="text-cobalt-ink hover:underline">卡组库</Link>挑选一套预组。
        </p>
      </section>

      <Dialog open={isCreateOpen} onClose={closeCreate} title="创建多人对战室" size="md"
        footer={
          <>
            <Button onClick={closeCreate}>取消</Button>
            <Button variant="primary" type="submit" form="create-room-form" disabled={!newTitle.trim()}>
              创建并进入<ArrowRight className="w-4 h-4" />
            </Button>
          </>
        }>
        <form id="create-room-form" onSubmit={createRoom} className="space-y-4">
          <div className="flex gap-2 items-center justify-between px-4 py-3 bg-cobalt-soft rounded-panel text-cobalt-ink">
            <span className="text-body-sm">房间号</span>
            <span className="font-num text-title-md font-bold">{previewRoomId}</span>
          </div>
          <Input label="房间名称" required autoFocus maxLength={40}
            value={newTitle} onChange={(e) => setNewTitle(e.target.value)} onFocus={(e) => e.target.select()} />
          <Input label="房间密码（选填）" type="password" autoComplete="new-password"
            value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="留空即为公开房间"
            leftSlot={<Lock className="w-4 h-4" />}
            hint={newPassword.trim() ? '邀请链接不会包含密码，请单独告知好友。' : '公开房间允许其他玩家直接加入。'} />
        </form>
      </Dialog>
    </AppShell>
  );
}
