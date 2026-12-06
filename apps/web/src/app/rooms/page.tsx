'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Users,
  ArrowRight,
  Lock,
  RefreshCw,
  Search,
  Hash,
  Zap,
  AlertCircle,
} from 'lucide-react';
import { PublicRoomState, RoomStatus } from '@zhanshuang/shared';
import { useAuth } from '@/lib/auth-context';
import { apiUrl } from '@/lib/api';
import { getSocket, getSocketUserId } from '@/lib/socket';
import { stashPendingRoomPassword } from '@/lib/room-password';
import { useGameStore } from '@/stores/game-store';
import { cn } from '@/lib/cn';
import {
  AppShell,
  Button,
  Badge,
  Input,
  SectionHeader,
  Tabs,
  Dialog,
  Panel,
} from '@/components/ui';

type LobbyFilter = 'ALL' | 'WAITING' | 'PLAYING';

export default function RoomsLobbyPage() {
  const router = useRouter();
  const { user, isLoading: authLoading = false } = useAuth();

  const [rooms, setRooms] = useState<PublicRoomState[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<LobbyFilter>('ALL');
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [targetRoomId, setTargetRoomId] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [previewRoomId, setPreviewRoomId] = useState('');

  const generateRandomRoomId = () => {
    return Math.floor(100000 + Math.random() * 900000).toString();
  };

  const fetchRooms = async () => {
    try {
      const res = await fetch(apiUrl('/api/rooms'));
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setRooms(
            json.data.filter(
              (r: PublicRoomState) =>
                r.status !== RoomStatus.CLOSED &&
                r.status !== RoomStatus.FINISHED &&
                (r.players?.length ?? 0) > 0,
            ),
          );
        }
      }
    } catch {
      // ignore network error cleanly
    }
  };

  useEffect(() => {
    useGameStore.getState().reset();
  }, []);

  const [currentUserId, setCurrentUserId] = useState<string>('');
  useEffect(() => {
    if (authLoading) return;
    setCurrentUserId(user?.id || getSocketUserId());
  }, [user, authLoading]);

  useEffect(() => {
    fetchRooms();
    if (authLoading) return;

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
      if (updatedRoom.status === RoomStatus.CLOSED || (updatedRoom.players?.length ?? 0) === 0) {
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
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      socket.off('room:deleted', handleRoomDeleted);
      socket.off('room:closed', handleRoomDeleted);
      socket.off('room:state_updated', handleRoomStateUpdated);
    };
  }, [user, authLoading]);

  const handleOpenCreateModal = () => {
    const defaultName = user?.nickname ? `${user.nickname}的对战演习室` : '巴比伦尼亚公开演习室';
    setNewTitle(defaultName);
    setNewPassword('');
    setPreviewRoomId(generateRandomRoomId());
    setIsCreateOpen(true);
  };

  function handleCreateRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const roomId = previewRoomId || generateRandomRoomId();
    stashPendingRoomPassword(roomId, newPassword.trim());
    router.push(`/rooms/${roomId}?title=${encodeURIComponent(newTitle.trim())}`);
  }

  function handleJoinByRoomId(e: React.FormEvent) {
    e.preventDefault();
    setJoinError(null);
    const cleaned = targetRoomId.trim();
    if (!cleaned) {
      setJoinError('请输入有效的 Room ID 或房间代码');
      return;
    }
    router.push(`/rooms/${encodeURIComponent(cleaned)}`);
  }

  const waitingCount = useMemo(
    () => rooms.filter((r) => r.status === RoomStatus.WAITING || r.status === RoomStatus.READY).length,
    [rooms],
  );
  const playingCount = useMemo(
    () => rooms.filter((r) => r.status === RoomStatus.PLAYING).length,
    [rooms],
  );
  const myActiveRoom = rooms.find(
    (r) => r.status === RoomStatus.PLAYING && r.players?.some((p) => p.userId === currentUserId),
  );

  const visibleRooms = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter === 'WAITING' && r.status !== RoomStatus.WAITING && r.status !== RoomStatus.READY) {
        return false;
      }
      if (statusFilter === 'PLAYING' && r.status !== RoomStatus.PLAYING) {
        return false;
      }
      if (onlyPublic && r.hasPassword) {
        return false;
      }
      if (q) {
        const hitTitle = r.title.toLowerCase().includes(q);
        const hitId = r.roomId.toLowerCase().includes(q);
        const hitPlayer = r.players?.some((p) =>
          (p.nickname || p.username || '').toLowerCase().includes(q),
        );
        if (!hitTitle && !hitId && !hitPlayer) return false;
      }
      return true;
    });
  }, [rooms, statusFilter, onlyPublic, searchText]);

  return (
    <AppShell className="space-y-6">
      <SectionHeader
        code="SECTOR 01 // BATTLE LOBBY"
        pageLabel={`${String(rooms.length).padStart(2, '0')} 活跃房间`}
        title="多人对战大厅"
        subtitle="REALTIME MATCHMAKING LOBBY"
        action={
          <>
            <Button
              variant="icon"
              size="lg"
              aria-label="刷新房间列表"
              title="刷新房间列表"
              onClick={() => {
                setLoading(true);
                fetchRooms().finally(() => setLoading(false));
              }}
            >
              <RefreshCw className={cn('w-4 h-4', loading && 'animate-spin text-cobalt-ink')} />
            </Button>
            <Button variant="primary" size="lg" onClick={handleOpenCreateModal}>
              <Plus className="w-4 h-4" />
              <span>新建对战室</span>
            </Button>
          </>
        }
      />

      {/* 断线重连提示栏 */}
      {myActiveRoom && (
        <Panel accentTop="cobalt" padded={false} className="p-4 bg-cobalt-soft/50 border-cobalt-border">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-panel border border-cobalt-border bg-surface flex items-center justify-center text-cobalt-ink shrink-0 shadow-xs">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-title-sm font-bold text-fg">
                    检测到正在进行中的对局
                  </span>
                  <Badge variant="cobalt" className="font-mono">
                    ROOM {myActiveRoom.roomId}
                  </Badge>
                </div>
                <p className="text-body-sm text-fg-secondary mt-0.5">
                  您的战场会话已保留，对手正在对局中等待您重新接入。
                </p>
              </div>
            </div>
            <Button
              variant="primary"
              size="md"
              className="shrink-0"
              onClick={() =>
                router.push(
                  myActiveRoom.currentGameId
                    ? `/game/${myActiveRoom.currentGameId}`
                    : `/rooms/${myActiveRoom.roomId}`,
                )
              }
            >
              <Zap className="w-4 h-4" />
              <span>立即重连战场</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </Panel>
      )}

      {/* 一体化白瓷筛选与直连控制条 */}
      <Panel padded={false} className="p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs
              variant="segmented"
              value={statusFilter}
              onChange={setStatusFilter}
              items={[
                { id: 'ALL', label: '全部频道', count: rooms.length },
                { id: 'WAITING', label: '等待加入', count: waitingCount },
                { id: 'PLAYING', label: '对战中', count: playingCount },
              ]}
            />

            <button
              type="button"
              onClick={() => setOnlyPublic((v) => !v)}
              aria-pressed={onlyPublic}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-label-sm border transition-colors cursor-pointer whitespace-nowrap',
                onlyPublic
                  ? 'bg-cobalt-soft text-cobalt-ink border-cobalt-border font-semibold'
                  : 'bg-surface text-fg-secondary border-hairline-primary hover:border-hairline-strong',
              )}
            >
              <span>仅看无密码房</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="sm:w-52">
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="搜房名 / 房主..."
                aria-label="搜索房间或房主"
                leftSlot={<Search className="w-3.5 h-3.5" />}
              />
            </div>

            <form
              onSubmit={handleJoinByRoomId}
              className="flex items-center gap-2 sm:w-72"
            >
              <Input
                value={targetRoomId}
                onChange={(e) => {
                  setTargetRoomId(e.target.value);
                  setJoinError(null);
                }}
                placeholder="输入 Room ID 直连..."
                aria-label="房间 ID 或房间代码"
                leftSlot={<Hash className="w-3.5 h-3.5" />}
                className="font-mono"
              />
              <Button type="submit" variant="secondary" size="md" className="shrink-0">
                <span>直连</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </form>
          </div>
        </div>

        {joinError && (
          <div role="alert" className="flex items-center gap-2 text-label-sm text-vermilion-ink">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{joinError}</span>
          </div>
        )}
      </Panel>

      {/* 双列宽敞陶瓷对战卡片 */}
      <section className="space-y-4">
        {visibleRooms.length === 0 ? (
          <div className="rounded-panel border border-dashed border-hairline-strong bg-surface/80 bg-vitrine-grid py-14 px-6 flex flex-col items-center text-center shadow-xs">
            <div className="h-14 w-14 rounded-full border border-hairline-primary bg-surface flex items-center justify-center text-cobalt-ink mb-4 shadow-ceramic">
              <Users className="w-6 h-6" />
            </div>
            <h3 className="text-title-sm font-bold text-fg mb-1.5">
              {rooms.length === 0 ? '当前暂无活跃的对战房间' : '当前筛选条件下无匹配房间'}
            </h3>
            <p className="text-body-sm text-fg-secondary max-w-md mb-6 leading-relaxed">
              {rooms.length === 0
                ? '巴比伦尼亚演习频道暂无公开等待中的战局。点击下方按钮建立新房间，或在上方输入房号直接接入。'
                : '可切换「全部频道」或取消「仅看无密码房」查看所有房间，也可以立即新建一场对决。'}
            </p>
            <Button variant="primary" size="md" onClick={handleOpenCreateModal}>
              <Plus className="w-4 h-4" />
              <span>立即新建对战室</span>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {visibleRooms.map((room) => {
              const isPlaying = room.status === RoomStatus.PLAYING;
              const isMyRoom = room.players?.some((p) => p.userId === currentUserId);
              const isWaiting = room.status === RoomStatus.WAITING;
              const p1 = room.players[0];
              const p2 = room.players[1];

              return (
                <div
                  key={room.roomId}
                  className="group relative overflow-hidden rounded-panel border border-hairline-primary bg-surface shadow-ceramic transition-all duration-fast hover:border-hairline-strong hover:shadow-float flex flex-col justify-between"
                >
                  {/* 左侧 3px 状态色条 */}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute left-0 top-0 bottom-0 w-1',
                      isPlaying
                        ? isMyRoom
                          ? 'bg-cobalt'
                          : 'bg-vermilion'
                        : isWaiting
                          ? 'bg-cobalt'
                          : 'bg-emerald',
                    )}
                  />

                  <div className="p-5 pl-6 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono tabular-nums text-label-sm font-semibold text-fg-secondary bg-sunken border border-hairline-subtle rounded-full px-2.5 py-0.5">
                        #{room.roomId}
                      </span>
                      <div className="flex items-center gap-2">
                        {room.hasPassword && (
                          <Badge variant="amber">
                            <Lock className="w-3 h-3" />
                            <span>加密</span>
                          </Badge>
                        )}
                        <Badge
                          dot
                          pulse={isWaiting || (isPlaying && isMyRoom)}
                          variant={
                            isPlaying
                              ? isMyRoom
                                ? 'cobalt'
                                : 'vermilion'
                              : isWaiting
                                ? 'cobalt'
                                : 'emerald'
                          }
                        >
                          {isWaiting
                            ? '等待加入'
                            : isPlaying
                              ? isMyRoom
                                ? '对局中 · 可重连'
                                : '对战中'
                              : '双方就绪'}
                        </Badge>
                      </div>
                    </div>

                    <h3 className="font-display text-title-sm font-bold text-fg truncate">
                      {room.title}
                    </h3>

                    {/* 双席位对峙槽 */}
                    <div className="grid grid-cols-11 items-center gap-2">
                      <div className="col-span-5 rounded-sm border border-hairline-subtle bg-surface-2 px-3 py-2 flex items-center gap-2 min-w-0">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-cobalt shrink-0" />
                        <span className="text-body-sm font-medium text-fg truncate">
                          {p1?.nickname || p1?.username || '房主'}
                        </span>
                      </div>

                      <div className="col-span-1 text-center font-mono text-micro font-bold text-vermilion-ink">
                        VS
                      </div>

                      {p2 ? (
                        <div className="col-span-5 rounded-sm border border-hairline-subtle bg-surface-2 px-3 py-2 flex items-center gap-2 min-w-0">
                          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-vermilion shrink-0" />
                          <span className="text-body-sm font-medium text-fg truncate">
                            {p2.nickname || p2.username || '挑战者'}
                          </span>
                        </div>
                      ) : (
                        <div className="col-span-5 rounded-sm border border-dashed border-hairline-primary bg-sunken/70 px-3 py-2 text-center text-label-sm text-fg-muted truncate">
                          等待挑战者接入
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-5 pl-6 py-3 border-t border-hairline-subtle bg-surface-2/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-label-sm text-fg-secondary font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5 text-fg-muted" />
                      <span>{room.players.length} / 2 席位</span>
                    </div>

                    {isPlaying ? (
                      isMyRoom ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() =>
                            router.push(
                              room.currentGameId
                                ? `/game/${room.currentGameId}`
                                : `/rooms/${room.roomId}`,
                            )
                          }
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>重连战场</span>
                        </Button>
                      ) : (
                        <span className="text-label-sm text-fg-muted">对战进行中</span>
                      )
                    ) : (
                      <Button
                        variant={p2 ? 'secondary' : 'primary'}
                        size="sm"
                        onClick={() => router.push(`/rooms/${room.roomId}`)}
                      >
                        {room.hasPassword && !p2 && <Lock className="w-3.5 h-3.5" />}
                        <span>{p2 ? '观战 / 查看' : '加入对战室'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 新建对战室弹窗 */}
      <Dialog
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="创建多人对战室"
        subtitle="CREATE BATTLE CHANNEL"
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsCreateOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="create-room-form"
            >
              <span>创建并进入</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </>
        }
      >
        <form id="create-room-form" onSubmit={handleCreateRoom} className="space-y-4">
          <div className="rounded-sm border border-hairline-subtle bg-sunken px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-label-sm text-fg-secondary">分配房间编号</span>
            <span className="font-mono tabular-nums text-title-sm font-bold text-cobalt-ink">
              #{previewRoomId}
            </span>
          </div>

          <Input
            label="房间名称 *"
            required
            autoFocus
            maxLength={40}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="例如：灰鸦演习室"
          />

          <Input
            label="房间密码（选填）"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="留空即为公开房间"
            hint="密码仅以摘要形式保存在服务端，不会出现在链接中。"
          />
        </form>
      </Dialog>
    </AppShell>
  );
}
