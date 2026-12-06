'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Swords,
  Layers,
  Library,
  BookOpen,
  History,
  ArrowUpRight,
  ChevronRight,
  Radio,
  Hash,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { PublicRoomState, RoomStatus } from '@zhanshuang/shared';
import { useAuth } from '@/lib/auth-context';
import { apiUrl } from '@/lib/api';
import { OFFICIAL_STARTER_DECKS } from '@/lib/starter-decks';
import { findCardByNumberOrId, getAttributeDisplay, getCardVariants } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { cn } from '@/lib/cn';
import {
  AppShell,
  Button,
  Badge,
  Panel,
  Input,
} from '@/components/ui';

const FEATURED_CARD_NUMBERS = ['BP01-001', 'ST01-001', 'ST02-001', 'ST03-001', 'BP04-001'] as const;

const SYSTEM_SPECS = [
  { value: '490+', label: '全系列官方卡牌（含异画）', code: 'POOL' },
  { value: 'V1.4', label: '权威综合规则引擎裁定', code: 'ENGINE' },
  { value: 'SYNC', label: 'Node & Workers 双端实时同步', code: 'NETWORK' },
];

export default function HomePage() {
  const router = useRouter();
  const { user, isLoggedIn } = useAuth();
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [showcasePaused, setShowcasePaused] = useState(false);
  const [liveRooms, setLiveRooms] = useState<PublicRoomState[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [directRoomId, setDirectRoomId] = useState('');

  const featuredCards = useMemo(() => {
    return FEATURED_CARD_NUMBERS.map((num) => {
      const card = findCardByNumberOrId(num);
      const variants = card ? getCardVariants(card.cardNumber) : [];
      const primaryVariant = variants[0];
      return {
        cardNumber: num,
        name: card?.name || num,
        cost: card?.cost ?? 0,
        attribute: card?.attribute,
        attributeName: card?.attributeName,
        basePP: card?.basePP ?? 0,
        baseDP: card?.baseDP ?? 0,
        imageUrl: primaryVariant?.imageUrl || card?.imageUrl || `/cards/${num}.png`,
        badge: primaryVariant?.badge || card?.rarity || 'R',
      };
    });
  }, []);

  useEffect(() => {
    if (showcasePaused) return;
    const timer = window.setInterval(() => {
      setFocusedIndex((prev) => (prev + 1) % FEATURED_CARD_NUMBERS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [showcasePaused]);

  const fetchLobbySummary = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch(apiUrl('/api/rooms'));
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.data)) {
          setLiveRooms(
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
      // 静态导出或离线预览环境安静降级
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    fetchLobbySummary();
  }, []);

  const focusedCard = featuredCards[focusedIndex] ?? featuredCards[0];
  const focusedAttr = focusedCard
    ? getAttributeDisplay(focusedCard.attribute, focusedCard.attributeName)
    : getAttributeDisplay();

  const waitingRooms = liveRooms
    .filter((r) => r.status === RoomStatus.WAITING || r.status === RoomStatus.READY)
    .slice(0, 2);

  const handleDirectRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = directRoomId.trim();
    if (!cleaned) return;
    router.push(`/rooms/${encodeURIComponent(cleaned)}`);
  };

  return (
    <AppShell className="space-y-12 md:space-y-16 pb-6">
      {/* ================= 1. 瑞士期刊式 12 列非对称首屏：左侧社论主舞台 + 右侧白瓷画廊展台 ================= */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center pt-2 pgr-enter">
        {/* 左 7 列：超大建筑排版与核心 CTA */}
        <div className="lg:col-span-7 space-y-7">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge variant="cobalt" dot>
              BABYLONIA PORCELAIN // V2.0
            </Badge>
            <span className="inline-flex items-center gap-1.5 text-label-sm text-fg-secondary">
              <Radio className="w-3.5 h-3.5 text-emerald" />
              <span>官方综合规则引擎在线</span>
            </span>
          </div>

          <div className="space-y-4">
            <h1 className="font-display text-display-xl md:text-display-2xl font-bold tracking-tight text-fg">
              {isLoggedIn && user ? (
                <>
                  欢迎归队，
                  <span className="text-cobalt">{user.nickname}</span>
                </>
              ) : (
                <>
                  <span className="block">战双帕弥什</span>
                  <span className="inline-flex flex-wrap items-center gap-3 mt-1">
                    <span>战术卡牌对战</span>
                    <span className="inline-flex items-center rounded-sm bg-vermilion text-fg-on-accent font-mono text-label-sm font-bold px-2.5 py-1 tracking-widest align-middle">
                      TCG
                    </span>
                  </span>
                </>
              )}
            </h1>

            <p className="text-body-md md:text-title-sm text-fg-secondary max-w-xl leading-relaxed">
              基于《战双帕弥什 卡牌对战》官方综合规则 V1.4 打造的线上双人实时竞技终端。完整涵盖信号球三消抽卡、角色叠置升变、协战联防、伤害充能与帧级回放复盘。
            </p>
          </div>

          {/* 高对比双 CTA + 轻规则入口 */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/rooms">
              <Button variant="primary" size="lg" className="px-6 shadow-float">
                <Swords className="w-4 h-4" />
                <span>进入对战大厅</span>
                <ChevronRight className="w-4 h-4" />
              </Button>
            </Link>

            <Link href="/cards">
              <Button variant="ink" size="lg" className="px-6">
                <Library className="w-4 h-4" />
                <span>浏览全卡档案</span>
              </Button>
            </Link>

            <Link
              href="/guide"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-body-sm font-medium text-fg-secondary hover:text-cobalt-ink transition-colors"
            >
              <BookOpen className="w-4 h-4" />
              <span>规则速览 V1.4</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* 精密 3 栏建筑规格带 */}
          <div className="grid grid-cols-1 sm:grid-cols-3 border-y border-hairline-primary divide-y sm:divide-y-0 sm:divide-x divide-hairline-subtle bg-surface/70 rounded-panel">
            {SYSTEM_SPECS.map((spec) => (
              <div key={spec.code} className="px-4 py-3.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono tabular-nums text-title-md font-bold text-fg">
                    {spec.value}
                  </span>
                  <span className="font-mono text-micro uppercase text-fg-muted">
                    {spec.code}
                  </span>
                </div>
                <p className="text-label-sm text-fg-secondary mt-1">{spec.label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* 右 5 列：悬浮白瓷博物馆展台（卡面零遮挡 + 侧面建筑铭牌） */}
        {focusedCard && (
          <div
            className="lg:col-span-5 space-y-3"
            onMouseEnter={() => setShowcasePaused(true)}
            onMouseLeave={() => setShowcasePaused(false)}
          >
            <div className="relative rounded-dialog border border-hairline-primary bg-vitrine-grid p-4 sm:p-5 shadow-ceramic">
              {/* 建筑十字坐标微标记 */}
              <div className="flex items-center justify-between font-mono text-micro text-fg-muted mb-3">
                <span>ARCHIVE // SPECIMEN</span>
                <span className="tabular-nums">
                  {String(focusedIndex + 1).padStart(2, '0')} / {String(featuredCards.length).padStart(2, '0')}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-center sm:items-stretch gap-3.5">
                {/* 纯粹实体卡框（0黑罩、0文字压画） */}
                <Link
                  href={`/cards/${encodeURIComponent(focusedCard.cardNumber)}`}
                  className="group relative w-36 sm:w-40 shrink-0 rounded-panel bg-surface p-2 border border-hairline-primary shadow-float transition-transform duration-base ease-enter hover:-translate-y-1"
                >
                  <div className="relative aspect-card w-full overflow-hidden rounded-sm bg-sunken">
                    <img
                      key={focusedCard.cardNumber}
                      src={getCardThumbnailUrl(focusedCard.imageUrl, focusedCard.cardNumber)}
                      onError={(e) => handleThumbnailError(e, focusedCard.imageUrl)}
                      alt={focusedCard.name}
                      className="w-full h-full object-cover transition-transform duration-base group-hover:scale-105"
                    />
                  </div>
                </Link>

                {/* 右侧/下方独立建筑铭牌 */}
                <div className="flex-1 min-w-0 w-full flex flex-col justify-between rounded-panel bg-surface border border-hairline-subtle p-3.5 shadow-xs">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-micro font-semibold text-cobalt-ink bg-cobalt-soft border border-cobalt-border rounded-full px-2 py-0.5 whitespace-nowrap shrink-0">
                        {focusedCard.cardNumber}
                      </span>
                      <span className="font-mono text-micro text-fg-muted whitespace-nowrap">
                        {focusedCard.badge}
                      </span>
                    </div>

                    <div>
                      <h2 className="font-display text-title-md font-bold text-fg leading-snug">
                        {focusedCard.name}
                      </h2>
                      <p className="text-label-sm text-fg-muted mt-0.5">
                        {focusedAttr.name}属性 · 构造体档案
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-1 pt-2 border-t border-hairline-subtle font-mono tabular-nums">
                      <div className="rounded-sm bg-sunken px-1 py-1.5 text-center">
                        <div className="text-micro text-fg-muted">COST</div>
                        <div className="text-label-sm font-bold text-fg whitespace-nowrap">{focusedCard.cost}</div>
                      </div>
                      <div className="rounded-sm bg-sunken px-1 py-1.5 text-center">
                        <div className="text-micro text-fg-muted">PP</div>
                        <div className="text-label-sm font-bold text-fg whitespace-nowrap">{focusedCard.basePP}</div>
                      </div>
                      <div className="rounded-sm bg-sunken px-1 py-1.5 text-center">
                        <div className="text-micro text-fg-muted">DP</div>
                        <div className="text-label-sm font-bold text-fg whitespace-nowrap">{focusedCard.baseDP}</div>
                      </div>
                    </div>
                  </div>

                  <Link
                    href={`/cards/${encodeURIComponent(focusedCard.cardNumber)}`}
                    className="mt-4 pt-3 border-t border-hairline-subtle inline-flex items-center justify-between text-label-sm font-medium text-cobalt-ink hover:text-cobalt transition-colors"
                  >
                    <span>检视完整档案</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            </div>

            {/* 5 席构造体切换胶囊带 */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {featuredCards.map((fc, idx) => {
                const active = idx === focusedIndex;
                return (
                  <button
                    key={fc.cardNumber}
                    type="button"
                    onClick={() => setFocusedIndex(idx)}
                    aria-label={`切换展示 ${fc.name}`}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 h-7 text-label-sm whitespace-nowrap shrink-0 border transition-all cursor-pointer',
                      active
                        ? 'bg-cobalt text-fg-on-accent border-transparent shadow-xs font-semibold'
                        : 'bg-surface text-fg-secondary border-hairline-primary hover:border-hairline-strong hover:text-fg',
                    )}
                  >
                    <span className="font-mono text-micro tabular-nums opacity-80">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="truncate max-w-24">{fc.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ================= 2. 不对称 12 列建筑功能矩阵 ================= */}
      <section className="space-y-4 pgr-enter pgr-delay-1">
        <div className="flex items-center justify-between gap-4 border-b border-hairline-subtle pb-3">
          <div className="flex items-center gap-2 font-mono text-eyebrow uppercase text-fg-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-cobalt" aria-hidden="true" />
            <span>01 // TACTICAL MODULES · 核心模块索引</span>
          </div>
          <Link
            href="/rooms"
            className="text-label-sm font-medium text-cobalt-ink hover:underline inline-flex items-center gap-1"
          >
            <span>查看所有房间</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* 左 7 列：对战大厅实时中枢 */}
          <Panel
            accentTop="cobalt"
            eyebrow="LIVE LOBBY HUB"
            title="多人对战大厅 · 实时联机中枢"
            headerRight={
              <button
                type="button"
                onClick={fetchLobbySummary}
                aria-label="刷新首页房间列表"
                className="h-7 w-7 rounded-full inline-flex items-center justify-center border border-hairline-primary bg-surface text-fg-muted hover:text-fg cursor-pointer"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', loadingRooms && 'animate-spin text-cobalt-ink')} />
              </button>
            }
            className="lg:col-span-7 flex flex-col justify-between"
          >
            <div className="space-y-4">
              <p className="text-body-sm text-fg-secondary leading-relaxed">
                随时开设公开或加密演习室，支持 Socket.IO 与 Cloudflare Workers Native WebSocket 双部署实时同步及断线重连。
              </p>

              {/* 活跃房间速览 */}
              <div className="space-y-2">
                {waitingRooms.length > 0 ? (
                  waitingRooms.map((room) => (
                    <div
                      key={room.roomId}
                      className="flex items-center justify-between gap-3 rounded-sm border border-hairline-subtle bg-surface-2 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-micro font-semibold text-cobalt-ink bg-cobalt-soft border border-cobalt-border rounded-full px-2 py-0.5 shrink-0">
                          #{room.roomId}
                        </span>
                        <span className="text-body-sm font-medium text-fg truncate">
                          {room.title}
                        </span>
                        <span className="font-mono text-micro text-fg-muted shrink-0">
                          {room.players.length}/2
                        </span>
                      </div>
                      <Button
                        variant="teal"
                        size="xs"
                        onClick={() => router.push(`/rooms/${room.roomId}`)}
                      >
                        <span>加入</span>
                        <ArrowRight className="w-3 h-3" />
                      </Button>
                    </div>
                  ))
                ) : (
                  <div className="rounded-sm border border-dashed border-hairline-primary bg-sunken/70 px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-body-sm text-fg-secondary">
                      当前暂无公开等待房间，前往大厅立即建房或输入房号接入。
                    </span>
                    <Badge variant="neutral">0 等待</Badge>
                  </div>
                )}
              </div>

              {/* 房间号直连 + 进入大厅按钮 */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-hairline-subtle">
                <form onSubmit={handleDirectRoomSubmit} className="flex-1 flex items-center gap-2">
                  <Input
                    value={directRoomId}
                    onChange={(e) => setDirectRoomId(e.target.value)}
                    placeholder="输入 6 位 Room ID 直连..."
                    aria-label="输入房间号直连"
                    leftSlot={<Hash className="w-3.5 h-3.5" />}
                    className="font-mono"
                  />
                  <Button type="submit" variant="secondary" size="md">
                    接入
                  </Button>
                </form>
                <Link href="/rooms" className="shrink-0">
                  <Button variant="primary" size="md" className="w-full sm:w-auto">
                    <span>前往大厅</span>
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </Link>
              </div>
            </div>
          </Panel>

          {/* 右 5 列：卡组工坊 + 全卡档案 + 战绩复盘 + 规则 */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Link href="/decks" className="sm:col-span-2 group">
              <Panel
                interactive
                accentTop="emerald"
                padded={false}
                className="p-5 h-full flex flex-col justify-between"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-eyebrow uppercase text-fg-muted">
                      02 // DECK WORKSHOP
                    </div>
                    <h3 className="text-title-sm font-bold text-fg mt-1 group-hover:text-cobalt-ink transition-colors">
                      卡组构筑工坊
                    </h3>
                  </div>
                  <Layers className="w-5 h-5 text-cobalt-ink shrink-0" />
                </div>
                <p className="text-body-sm text-fg-secondary mt-2">
                  50 张精准构筑、费用曲线统计与官方 5.1 赛制红蓝黄信号球实时校验。
                </p>
                {/* 红 4 / 蓝 4 / 黄 4 信号球合规条 */}
                <div className="mt-3 pt-3 border-t border-hairline-subtle flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-orb-red" />
                    <span className="h-2.5 w-2.5 rounded-full bg-orb-blue" />
                    <span className="h-2.5 w-2.5 rounded-full bg-orb-yellow" />
                    <span className="font-mono text-micro text-fg-muted ml-1">R≥4 B≥4 Y≥4</span>
                  </div>
                  <span className="font-mono text-micro text-cobalt-ink inline-flex items-center gap-1">
                    打开工坊 <ArrowUpRight className="w-3 h-3" />
                  </span>
                </div>
              </Panel>
            </Link>

            <Link href="/cards" className="group">
              <Panel interactive padded={false} className="p-4 h-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono text-eyebrow text-fg-muted">03 // ARCHIVE</span>
                    <Library className="w-4 h-4 text-fg-secondary group-hover:text-cobalt-ink" />
                  </div>
                  <h3 className="text-body-md font-bold text-fg group-hover:text-cobalt-ink transition-colors">
                    全卡档案图鉴
                  </h3>
                  <p className="text-label-sm text-fg-secondary mt-1">
                    ST01~BP04/PR 全系列与异画检索
                  </p>
                </div>
              </Panel>
            </Link>

            <Link href="/history" className="group">
              <Panel interactive padded={false} className="p-4 h-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono text-eyebrow text-fg-muted">04 // REPLAY</span>
                    <History className="w-4 h-4 text-fg-secondary group-hover:text-cobalt-ink" />
                  </div>
                  <h3 className="text-body-md font-bold text-fg group-hover:text-cobalt-ink transition-colors">
                    战绩与回放室
                  </h3>
                  <p className="text-label-sm text-fg-secondary mt-1">
                    步进复盘、关键节奏与视角切换
                  </p>
                </div>
              </Panel>
            </Link>

            <Link href="/guide" className="sm:col-span-2 group">
              <Panel interactive padded={false} className="px-4 py-3 flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <BookOpen className="w-4 h-4 text-amber-ink shrink-0" />
                  <div className="min-w-0">
                    <div className="text-body-sm font-semibold text-fg group-hover:text-cobalt-ink truncate">
                      官方《综合规则》V1.4 图文作战手册
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-fg-muted group-hover:text-cobalt-ink shrink-0" />
              </Panel>
            </Link>
          </div>
        </div>
      </section>

      {/* ================= 3. 官方标准预组精选带 ================= */}
      <section className="space-y-4 pgr-enter pgr-delay-2">
        <div className="flex items-center justify-between gap-4 border-b border-hairline-subtle pb-3">
          <div className="flex items-center gap-2 font-mono text-eyebrow uppercase text-fg-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-bright" aria-hidden="true" />
            <span>02 // OFFICIAL STARTER DECKS · 官方预组直选</span>
          </div>
          <Link
            href="/decks"
            className="text-label-sm font-medium text-cobalt-ink hover:underline inline-flex items-center gap-1"
          >
            <span>管理与构筑卡组</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {OFFICIAL_STARTER_DECKS.map((deck, idx) => {
            const totalCount = deck.cards.reduce((sum, c) => sum + c.count, 0);
            const coverCardNum = deck.cards[0]?.cardNumber || `ST0${idx + 1}-001`;
            const coverDef = findCardByNumberOrId(coverCardNum);
            const coverImg = deck.coverImage || coverDef?.imageUrl || `/cards/${coverCardNum}.png`;

            return (
              <Panel
                key={deck.id}
                accentTop={idx === 0 ? 'vermilion' : idx === 1 ? 'cobalt' : 'amber'}
                padded={false}
                className="p-4 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  <div className="w-16 shrink-0 aspect-card rounded-sm overflow-hidden border border-hairline-primary bg-sunken shadow-xs">
                    <img
                      src={getCardThumbnailUrl(coverImg, coverCardNum)}
                      onError={(e) => handleThumbnailError(e, coverImg)}
                      alt={deck.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant={idx === 0 ? 'vermilion' : idx === 1 ? 'cobalt' : 'amber'}>
                        官方预组
                      </Badge>
                      <span className="font-mono tabular-nums text-micro text-fg-muted">
                        {totalCount} 张
                      </span>
                    </div>
                    <h3 className="text-title-sm font-bold text-fg truncate">{deck.name}</h3>
                    <p className="text-label-sm text-fg-secondary line-clamp-2 leading-relaxed">
                      {deck.description}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-hairline-subtle flex items-center justify-between gap-2">
                  <Link href="/decks">
                    <Button variant="secondary" size="xs">
                      查阅与克隆
                    </Button>
                  </Link>
                  <Link href="/rooms">
                    <Button variant="teal" size="xs">
                      <span>前往对战</span>
                      <ArrowRight className="w-3 h-3" />
                    </Button>
                  </Link>
                </div>
              </Panel>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}
