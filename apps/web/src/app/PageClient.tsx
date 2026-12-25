'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, History, Layers3,
  Library, LockKeyhole, Plus, RefreshCw, Swords, UsersRound,
} from 'lucide-react';
import { PublicRoomState, RoomStatus } from '@zhanshuang/shared';
import { AppShell } from '@/components/ui';
import { apiUrl } from '@/lib/api';
import { OFFICIAL_STARTER_DECKS } from '@/lib/starter-decks';
import { findCardByNumberOrId, getCardVariants } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { HOME_FAQS } from '@/lib/home-faqs';

const spotlight = ['BP02-001', 'BP04-001', 'ST01-001', 'ST02-001', 'ST03-001', 'BP01-001'].map(number => {
  const card = findCardByNumberOrId(number);
  const variants = getCardVariants(number);
  const art = variants.reduce<typeof variants[number] | undefined>(
    (best, next) => !best || next.star > best.star ? next : best, undefined,
  );
  return { number, name: card?.name || number, image: art?.imageUrl || card?.imageUrl };
});

const shortcuts = [
  ['/decks', Layers3, '构筑卡组', '编辑与校验'],
  ['/cards', Library, '卡牌图鉴', '查找卡牌效果'],
  ['/history', History, '对局回放', '逐步复盘'],
  ['/guide', BookOpen, '新手指南', '学习对战规则'],
] as const;

function Skyline() {
  return (
    <svg className="orbit-sky" aria-hidden="true" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x2="0.3" y2="1">
          <stop stopColor="var(--orbit-sky-color)" />
          <stop offset=".75" stopColor="var(--orbit-haze-color)" />
        </linearGradient>
        <linearGradient id="eclipse" x2=".4" y2="1">
          <stop stopColor="var(--orbit-star-color)" stopOpacity=".88" />
          <stop offset=".8" stopColor="var(--orbit-sky-color)" stopOpacity="0" />
        </linearGradient>
        <path id="spark" d="M0 -12 Q1 -1 10 0 Q1 1 0 12 Q-1 1 -10 0 Q-1 -1 0 -12Z" />
      </defs>
      <path d="M0 0H1200V400H0Z" fill="url(#sky)" />
      <circle cx="880" cy="237" r="213" fill="url(#eclipse)" />
      <g transform="rotate(-17 880 215)" fill="none" stroke="var(--orbit-star-color)">
        <ellipse cx="880" cy="215" rx="530" ry="123" opacity=".65"/>
        <ellipse cx="880" cy="215" rx="548" ry="133" opacity=".38"/>
        <circle cx="880" cy="215" r="255" strokeDasharray="1 8" strokeWidth="3" opacity=".7" />
        <path d="M252 92H667M570 46H656M408 118H561M1127 81H1356" opacity=".6" />
      </g>
      <g fill="var(--orbit-star-color)">
        {Array.from({length: 96}, (_, i) => <circle key={i} cx={370 + i * 777 % 870} cy={i * 97 % 305} r={i % 3 * .6 + .5} opacity={.38 + i % 5 * .12} />)}
        {[[560,95],[500,263],[1135,170],[677,56],[1000,52],[618,185],[1170,65]].map(([x,y]) =>
          <use key={x} href="#spark" x={x} y={y} />)}
      </g>
      <path fill="var(--orbit-peak-color)" opacity=".58" d="M0 273L96 242 219 331 363 320 467 277 531 292 610 246 633 262 714 226 898 320 1058 262 1132 220 1200 243V400H0Z" />
      <path fill="var(--orbit-ridge-color)" opacity=".66" d="M0 300L220 366 366 363 544 321 625 342 779 303 927 358 1034 296 1076 308 1200 222V400H0Z" />
      <path fill="var(--orbit-dust-color)" opacity=".6" d="M0 364L201 357 531 399 735 361 920 385 1200 276V400H0Z" />
      <g stroke="var(--orbit-star-color)" opacity=".4">
        <path d="M475 365H821M591 380H1050M438 373H715M1060 373H1200M1103 361H1180" />
      </g>
    </svg>
  );
}

function FeaturedCards() {
  const [index, setIndex] = useState(0);
  // 静态页面先保留卡位，等浏览器接管并绑定图片回退处理后再请求跨域卡图。
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const shift = (delta: number) => setIndex(prev => (prev + delta + spotlight.length) % spotlight.length);
  const current = spotlight[index]!;
  return (
    <section className="orbit-show" aria-label="精选卡牌" aria-roledescription="轮播">
      <div className="orbit-spread">
        {[-1, 1, 0].map(offset => {
          const item = spotlight[(index + offset + spotlight.length) % spotlight.length]!;
          const picture = ready && <img alt={item.name} referrerPolicy="no-referrer" src={getCardThumbnailUrl(item.image, item.number)}
            width={360} height={504} draggable={false} onError={e => handleThumbnailError(e, item.image, item.number)} />;
          return offset === 0 ?
            <Link key={item.number} href={'/cards/' + item.number} className="orbit-face" aria-label={'查看' + item.name}>{picture}</Link> :
            <button key={item.number} type="button" className="orbit-wing" data-side={offset} tabIndex={-1}
              aria-label={'展示' + item.name} onClick={() => shift(offset)}>{picture}</button>;
        })}
      </div>
      <div className="orbit-chooser">
        <button onClick={() => shift(-1)} aria-label="上一张精选卡"><ChevronLeft size={17} /></button>
        <Link aria-live="polite" href={'/cards/' + current.number}>{current.name} <ArrowUpRight size={14} /></Link>
        <button onClick={() => shift(1)} aria-label="下一张精选卡"><ChevronRight size={17} /></button>
      </div>
    </section>
  );
}

function WaitingRooms() {
  const [rooms, setRooms] = useState<PublicRoomState[]>([]);
  const [status, setStatus] = useState<'pending' | 'ready' | 'error'>('pending');
  const request = useRef<AbortController>();
  const refresh = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus('pending');
    try {
      const res = await fetch(apiUrl('/api/rooms'), { signal: controller.signal, cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.success || !Array.isArray(json.data)) throw new Error('获取房间失败');
      if (controller.signal.aborted) return;
      setRooms(json.data.filter((r: PublicRoomState) => r.status === RoomStatus.WAITING && r.players?.length === 1));
      setStatus('ready');
    } catch {
      if (!controller.signal.aborted) setStatus('error');
    }
  };
  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, []);
  return (
    <section className="orbit-discovery">
      <div className="orbit-heading">
        <h2>等待对手</h2>
        <button type="button" disabled={status === 'pending'} aria-label="刷新房间" onClick={refresh}>
          <RefreshCw size={15} className={status === 'pending' ? 'animate-spin' : ''} />
        </button>
        <Link href="/rooms">全部房间 <ChevronRight size={15} /></Link>
      </div>
      <div className="orbit-matches" aria-live="polite">
        {status !== 'ready' || !rooms.length ? (
          <div className="orbit-empty">
            <div className="orbit-satellite"><UsersRound size={29} /></div>
            <strong>{status === 'error' ? '暂时无法获取房间' : status === 'pending' ? '正在查找房间…' : '暂时没有空位'}</strong>
            {status === 'error' ? <button onClick={refresh}>重新连接</button> :
              status === 'ready' && <Link href="/rooms?create=1"><Plus size={15} />创建房间，邀请好友</Link>}
          </div>
        ) : rooms.slice(0, 3).map(room => (
          <Link key={room.roomId} className="orbit-match" href={'/rooms/' + encodeURIComponent(room.roomId)}>
            <span className="font-num text-cobalt-ink">#{room.roomCode || room.roomId}</span>
            <span className="truncate flex-1">{room.title}</span>
            {room.hasPassword && <LockKeyhole size={16} aria-label="需要密码" />} 1/2 <ArrowRight size={16} />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  return (
    <AppShell className="orbit-home">
      <div className="orbit-hero">
        <Skyline />
        <section className="orbit-intro">
          <div className="orbit-kicker"><span /> PUNISHING: GRAY RAVEN</div>
          <h1>战双帕弥什<br /><em>卡牌对战</em></h1>
          <div className="orbit-launch">
            <Link href="/rooms"><Swords size={20} />进入对战大厅<ArrowRight size={18} /></Link>
            <Link href="/rooms?join=1">输入房间号</Link>
          </div>
        </section>
        <FeaturedCards />
      </div>
      <nav className="orbit-shortcuts" aria-label="快捷入口">
        {shortcuts.map(([href, Icon, label, summary]) => (
          <Link key={href} href={href} aria-label={href === '/cards' ? '浏览全卡档案' : label}>
            <span className="orbit-badge"><Icon size={23} /></span>
            <span><strong>{label}</strong><small>{summary}</small></span>
            <ArrowUpRight className="orbit-forward" size={17} />
          </Link>
        ))}
      </nav>
      <div className="orbit-split">
        <section>
          <div className="orbit-heading"><h2>官方预组</h2><Link href="/decks">我的卡组 <ChevronRight size={15} /></Link></div>
          <div className="orbit-starters">
            {OFFICIAL_STARTER_DECKS.map(deck => {
              const first = deck.cards[0]?.cardNumber;
              return <Link key={deck.id} href={'/decks/' + encodeURIComponent(deck.id)}>
                <div><img src={getCardThumbnailUrl(deck.coverImage, first)} alt="" loading="lazy"
                  onError={e => handleThumbnailError(e, deck.coverImage, first)} /></div>
                <span><strong>{deck.name.split('·')[0]}</strong><small>{first?.split('-')[0]}</small></span>
              </Link>;
            })}
          </div>
        </section>
        <WaitingRooms />
      </div>
      <section aria-labelledby="about-game" className="rounded-panel border border-hairline-primary bg-surface p-5 md:p-6">
        <h2 id="about-game" className="text-title font-semibold text-fg">战双帕弥什卡牌对战是什么？</h2>
        <p className="mt-2 text-body-md leading-relaxed text-fg-secondary">
          《战双帕弥什卡牌对战》（玩家常称「战双TCG」或「战双卡牌」）是以《战双帕弥什》角色与世界观为题材的双人集换式卡牌游戏。
          双方从 0 点侵蚀开始，使用 50 张卡牌组成的卡组，通过信号球三消、角色攻击与阻挡累积伤害，先把对手的侵蚀推到 7 点的一方获胜。
        </p>
        <p className="mt-2 text-body-md leading-relaxed text-fg-secondary">
          星轨竞技场是面向战双卡牌玩家的非商业社区平台，收录官方 490 张卡牌的卡面与效果说明，并提供在线对战、官方预组、逐步复盘和新手指南。
        </p>
        <ul className="mt-4 grid gap-3 text-body-sm sm:grid-cols-2">
          <li><Link href="/guide" className="font-semibold text-cobalt-ink hover:underline">新手指南</Link>：从组牌、开局调度到战斗全流程，学会信号球三消与伤害结算。</li>
          <li><Link href="/cards" className="font-semibold text-cobalt-ink hover:underline">卡牌图鉴</Link>：按卡名、卡号、特征或效果检索全部官方卡牌。</li>
          <li><Link href="/decks" className="font-semibold text-cobalt-ink hover:underline">卡组库</Link>：查看官方预组卡表，或构筑并校验自己的 50 张卡组。</li>
          <li><Link href="/rooms" className="font-semibold text-cobalt-ink hover:underline">对战大厅</Link>：创建房间、输入房间号，与好友在线完成一局对战。</li>
        </ul>
      </section>
      <section aria-labelledby="game-faq" className="rounded-panel border border-hairline-primary bg-surface p-5 md:p-6">
        <h2 id="game-faq" className="text-title font-semibold text-fg">常见问题</h2>
        <dl className="mt-3 space-y-4">
          {HOME_FAQS.map(({ question, answer }) => (
            <div key={question}>
              <dt className="text-body-md font-semibold text-fg">{question}</dt>
              <dd className="mt-1 text-body-sm leading-relaxed text-fg-secondary">{answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </AppShell>
  );
}
