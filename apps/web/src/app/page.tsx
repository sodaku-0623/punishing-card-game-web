'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Swords,
  Layers,
  Library,
  BookOpen,
  History,
  ArrowUpRight,
  ChevronRight,
  Radio,
  ShieldCheck,
  Sparkles,
  LogIn,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { findCardByNumberOrId, getAttributeDisplay, getCardVariants } from '@/lib/cards-data';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import {
  AppShell,
  Button,
  Badge,
  SectionHeader,
  HudBrackets,
  HudRule,
  HudStripes,
  HudCounter,
} from '@/components/ui';

interface EntryCard {
  code: string;
  href: string;
  title: string;
  en: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  tag: string;
}

const ENTRY_CARDS: EntryCard[] = [
  {
    code: '01',
    href: '/rooms',
    title: '进入对战大厅',
    en: 'BATTLE LOBBY',
    desc: '创建战术房间或输入房间 ID 定向联机，体验双人实时权威规则对抗与断线重连。',
    icon: Swords,
    tag: '实时联机',
  },
  {
    code: '02',
    href: '/decks',
    title: '战术卡组构筑',
    en: 'DECK ARCHITECT',
    desc: '50 张精准编组、红蓝黄信号球合规校验与费用曲线可视化，支持预组与云端同步。',
    icon: Layers,
    tag: '规则校验',
  },
  {
    code: '03',
    href: '/cards',
    title: '全维卡牌图鉴',
    en: 'CARD ARCHIVE',
    desc: '收录角色、战术、装备、辅助机与升变异画全量档案，支持关键词检索与属性过滤。',
    icon: Library,
    tag: '全量卡池',
  },
  {
    code: '04',
    href: '/guide',
    title: '新手作战指南',
    en: 'COMBAT MANUAL',
    desc: '官方《综合规则》V1.4 图解手册，快速掌握信号球三消、角色升变与瞬时反制时机。',
    icon: BookOpen,
    tag: '综合规则',
  },
];

const FEATURED_CARD_NUMBERS = ['BP01-001', 'ST01-001', 'ST02-001', 'ST03-001'] as const;

const SYSTEM_SPECS = [
  { label: '综合规则', value: 'V1.4', en: 'RULES ENGINE' },
  { label: '官方卡池', value: '490+', en: 'CARD POOL' },
  { label: '标准编组', value: '50', en: 'DECK SIZE' },
  { label: '权威仲裁', value: 'AUTH', en: 'SERVER SIDE' },
];

export default function HomePage() {
  const { user, isLoggedIn } = useAuth();
  const [focusedIndex, setFocusedIndex] = useState(0);

  const featuredCards = useMemo(() => {
    return FEATURED_CARD_NUMBERS.map((num) => {
      const card = findCardByNumberOrId(num);
      const variants = card ? getCardVariants(card.cardNumber) : [];
      const bestVariant = variants[variants.length - 1] ?? variants[0];
      const imageUrl = bestVariant?.imageUrl || card?.imageUrl || `/cards/${num}.png`;
      return {
        cardNumber: num,
        name: card?.name || num,
        attribute: card?.attribute,
        attributeName: card?.attributeName,
        basePP: card?.basePP ?? 0,
        baseDP: card?.baseDP ?? 0,
        imageUrl,
        badge: bestVariant?.badge || card?.rarity || 'R',
      };
    });
  }, []);

  const focusedCard = featuredCards[focusedIndex] ?? featuredCards[0];
  const prevCardIndex = (focusedIndex - 1 + featuredCards.length) % featuredCards.length;
  const nextCardIndex = (focusedIndex + 1) % featuredCards.length;
  const leftCard = featuredCards[prevCardIndex]!;
  const rightCard = featuredCards[nextCardIndex]!;
  const focusedAttr = focusedCard
    ? getAttributeDisplay(focusedCard.attribute, focusedCard.attributeName)
    : getAttributeDisplay();

  const primaryEntry = ENTRY_CARDS[0]!;
  const secondaryEntries = ENTRY_CARDS.slice(1);

  return (
    <AppShell className="space-y-10 md:space-y-14">
      {/* ================= HERO 战术主屏：7:5 战略引导 + 构造体卡扇展台 ================= */}
      <section className="relative pgr-chamfer-frame clip-corner-md shadow-overlay pgr-enter">
        <div className="relative pgr-chamfer-frame-inner bg-hero-atmosphere overflow-hidden">
          <HudBrackets color="steel" />

          <span
            aria-hidden="true"
            className="pointer-events-none select-none absolute -right-4 -bottom-4 font-display font-bold uppercase text-fg/5 pgr-watermark whitespace-nowrap"
          >
            PUNISHING
          </span>

          {/* 左侧绯红垂直坐标条 */}
          <div
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-1 bg-crimson-500"
          />

          <div className="relative z-10 px-6 py-8 md:px-10 md:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* 左侧 7 列：主标题与核心行动 */}
            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="crimson">BABYLONIA // ONLINE</Badge>
                <span className="inline-flex items-center gap-1.5 text-caption text-fg-muted">
                  <Radio className="w-3.5 h-3.5 text-teal-400" />
                  <span>服务端权威规则引擎就绪</span>
                </span>
                <HudCounter
                  current={focusedIndex + 1}
                  total={featuredCards.length}
                  prefix="UNIT"
                  className="hidden sm:inline-flex ml-auto lg:ml-2"
                />
              </div>

              <div className="space-y-3">
                <p className="font-display text-hud uppercase text-fg-muted flex items-center gap-2">
                  <span aria-hidden="true" className="h-px w-6 bg-crimson-500 pgr-line-draw" />
                  PUNISHING: GRAY RAVEN // TRADING CARD GAME
                </p>

                <h1 className="text-display md:text-hero font-bold tracking-tight text-fg">
                  {isLoggedIn && user ? (
                    <>
                      欢迎归队，
                      <span className="text-crimson-400">{user.nickname}</span>
                    </>
                  ) : (
                    <>
                      战双帕弥什
                      <span className="block sm:inline sm:ml-2.5 text-crimson-500">
                        战术卡牌终端
                      </span>
                    </>
                  )}
                </h1>

                <p className="text-body text-fg-secondary max-w-xl leading-relaxed">
                  {isLoggedIn
                    ? '空中花园战术通讯信道畅通。信号球三消抽卡、角色叠置升变、伤害充能转化暗费与全流程权威仲裁系统已上线，随时投入对抗演习。'
                    : '基于《战双帕弥什 卡牌对战》官方《综合规则》V1.4 构建的在线双人实时竞技平台。支持卡组合规验证、权威引擎裁定与逐帧战术回放。'}
                </p>
              </div>

              {/* 主操作行动区（全屏唯一实心绯红主按钮） */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/rooms">
                  <Button variant="primary" size="lg">
                    <Swords className="w-4 h-4" />
                    <span>进入对战大厅</span>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </Link>

                <Link href="/decks">
                  <Button variant="secondary" size="lg">
                    <Layers className="w-4 h-4" />
                    <span>构筑我的卡组</span>
                  </Button>
                </Link>

                {!isLoggedIn ? (
                  <Link href="/login">
                    <Button variant="ghost" size="lg">
                      <LogIn className="w-4 h-4" />
                      <span>登录档案</span>
                    </Button>
                  </Link>
                ) : (
                  <Link href="/history">
                    <Button variant="ghost" size="lg">
                      <History className="w-4 h-4 text-teal-400" />
                      <span>战绩复盘</span>
                    </Button>
                  </Link>
                )}
              </div>

              {/* 嵌入式 4 格规则标尺条 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-line">
                {SYSTEM_SPECS.map((spec) => (
                  <div key={spec.en} className="pt-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-num tabular-nums text-title-sm font-bold text-fg">
                        {spec.value}
                      </span>
                      <span className="text-caption text-fg-muted">{spec.label}</span>
                    </div>
                    <div aria-hidden="true" className="font-display text-hud uppercase text-fg-disabled">
                      {spec.en}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 右侧 5 列：精选构造体卡扇战术展台（全部采用缩略图，零新增光栅图） */}
            <div className="lg:col-span-5 flex flex-col items-center">
              <div className="relative w-full max-w-sm h-72 sm:h-80 flex items-center justify-center">
                {/* 左侧翼卡 */}
                <button
                  type="button"
                  onClick={() => setFocusedIndex(prevCardIndex)}
                  aria-label={`切换展示 ${leftCard.name}`}
                  className="group absolute left-2 sm:left-4 w-32 sm:w-36 aspect-card border border-line bg-ink-950 overflow-hidden -rotate-6 -translate-x-2 brightness-75 hover:brightness-100 hover:border-line-strong transition-all duration-base ease-enter cursor-pointer z-0"
                >
                  <img
                    key={leftCard.imageUrl || leftCard.cardNumber}
                    src={getCardThumbnailUrl(leftCard.imageUrl, leftCard.cardNumber)}
                    onError={(e) => handleThumbnailError(e, leftCard.imageUrl)}
                    alt={leftCard.name}
                    className="w-full h-full object-cover"
                  />
                </button>

                {/* 右侧翼卡 */}
                <button
                  type="button"
                  onClick={() => setFocusedIndex(nextCardIndex)}
                  aria-label={`切换展示 ${rightCard.name}`}
                  className="group absolute right-2 sm:right-4 w-32 sm:w-36 aspect-card border border-line bg-ink-950 overflow-hidden rotate-6 translate-x-2 brightness-75 hover:brightness-100 hover:border-line-strong transition-all duration-base ease-enter cursor-pointer z-0"
                >
                  <img
                    key={rightCard.imageUrl || rightCard.cardNumber}
                    src={getCardThumbnailUrl(rightCard.imageUrl, rightCard.cardNumber)}
                    onError={(e) => handleThumbnailError(e, rightCard.imageUrl)}
                    alt={rightCard.name}
                    className="w-full h-full object-cover"
                  />
                </button>

                {/* 中央焦点主卡 */}
                {focusedCard && (
                  <Link
                    href={`/cards/${encodeURIComponent(focusedCard.cardNumber)}`}
                    className="group relative z-10 w-44 sm:w-48 aspect-card p-1 bg-ink-950 border border-line-strong shadow-card-lift transition-transform duration-base ease-enter hover:-translate-y-1"
                  >
                    <HudBrackets color="crimson" size="sm" interactive />
                    <div className="relative w-full h-full overflow-hidden rounded-card bg-ink-900">
                      <img
                        key={focusedCard.cardNumber}
                        src={getCardThumbnailUrl(focusedCard.imageUrl, focusedCard.cardNumber)}
                        onError={(e) => handleThumbnailError(e, focusedCard.imageUrl)}
                        alt={focusedCard.name}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute top-2 right-2 px-1.5 py-0.5 bg-ink-950/90 border border-line-gold font-num text-hud text-gold-300 font-semibold">
                        {focusedCard.badge}
                      </span>
                    </div>
                  </Link>
                )}
              </div>

              {/* 卡扇焦点铭牌与切换条 */}
              {focusedCard && (
                <div className="w-full max-w-sm mt-3 border border-line bg-ink-950/90 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-num text-hud font-semibold text-crimson-400">
                        {focusedCard.cardNumber}
                      </span>
                      <span className={`px-1 border text-hud ${focusedAttr.tagColor}`}>
                        {focusedAttr.name}
                      </span>
                      <span className="font-num text-hud text-fg-muted">
                        {focusedCard.basePP}PP / {focusedCard.baseDP}DP
                      </span>
                    </div>
                    <div className="text-body-sm font-semibold text-fg truncate mt-0.5">
                      {focusedCard.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {featuredCards.map((fc, idx) => (
                      <button
                        key={fc.cardNumber}
                        type="button"
                        aria-label={`选择展示 ${fc.name}`}
                        onClick={() => setFocusedIndex(idx)}
                        className={`h-2 transition-all cursor-pointer ${
                          idx === focusedIndex
                            ? 'w-5 bg-crimson-500'
                            : 'w-2 bg-ink-600 hover:bg-fg-muted'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ================= 核心作战模块入口（主次分明 Bento 布局） ================= */}
      <section className="space-y-6 pgr-enter pgr-delay-1">
        <SectionHeader
          align="center"
          code="OPERATION"
          title="战术模块接入"
          subtitle="TACTICAL MODULES"
          watermark="MODULES"
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 01 主强调入口卡（占 5 列） */}
          <Link
            href={primaryEntry.href}
            className="group relative lg:col-span-5 border border-line bg-steel-grid p-6 flex flex-col justify-between min-h-52 pgr-sweep shadow-inset-top transition-colors duration-fast ease-enter hover:border-line-crimson"
          >
            <HudBrackets color="crimson" interactive />
            <span
              aria-hidden="true"
              className="absolute left-0 top-0 bottom-0 w-1 bg-crimson-500"
            />

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-num tabular-nums text-caption font-semibold text-crimson-400">
                  MODULE {primaryEntry.code}
                </span>
                <Badge variant="crimson">{primaryEntry.tag}</Badge>
              </div>

              <div className="flex items-center gap-3.5">
                <div className="h-12 w-12 border border-line-crimson bg-crimson-900/60 flex items-center justify-center text-crimson-400">
                  <Swords className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-title font-bold text-fg">{primaryEntry.title}</h3>
                  <p className="font-display text-hud uppercase text-steel-300">
                    {primaryEntry.en}
                  </p>
                </div>
              </div>

              <p className="text-body-sm text-fg-secondary leading-relaxed">
                {primaryEntry.desc}
              </p>
            </div>

            <div className="mt-6 pt-3 border-t border-line flex items-center justify-between text-caption text-fg">
              <span className="font-display text-hud uppercase text-crimson-400">
                DEPLOY TO BATTLEFIELD
              </span>
              <ArrowUpRight className="w-4 h-4 text-crimson-400 transition-transform duration-fast ease-enter group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
          </Link>

          {/* 02-04 其余模块与回放档案快捷条（占 7 列） */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {secondaryEntries.map((card, index) => {
              const Icon = card.icon;
              const delayClass = (['pgr-delay-1', 'pgr-delay-2', 'pgr-delay-3'] as const)[
                Math.min(index, 2)
              ];
              return (
                <Link
                  key={card.href}
                  href={card.href}
                  className={`group relative border border-line bg-ink-850 p-5 flex flex-col justify-between min-h-48 pgr-sweep shadow-inset-top transition-colors duration-fast ease-enter hover:bg-ink-800 hover:border-line-strong pgr-enter ${delayClass}`}
                >
                  <HudBrackets color="steel" interactive />
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-0 bottom-0 w-0.5 bg-crimson-500 scale-y-0 origin-top transition-transform duration-base ease-enter group-hover:scale-y-100"
                  />

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-num tabular-nums text-caption font-semibold text-crimson-400">
                        {card.code}
                      </span>
                      <Badge variant="neutral">{card.tag}</Badge>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <div className="h-9 w-9 border border-line bg-ink-900 flex items-center justify-center text-fg-secondary group-hover:text-fg group-hover:border-line-strong transition-colors duration-fast">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-body font-semibold text-fg truncate">{card.title}</h3>
                        <p className="font-display text-hud uppercase text-fg-muted tracking-wider whitespace-nowrap">
                          {card.en}
                        </p>
                      </div>
                    </div>

                    <p className="text-caption text-fg-secondary leading-relaxed">
                      {card.desc}
                    </p>
                  </div>

                  <div className="mt-4 pt-2.5 border-t border-line flex items-center justify-between text-caption text-fg-muted group-hover:text-fg transition-colors duration-fast">
                    <span className="font-display text-hud uppercase">ACCESS</span>
                    <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-fast ease-enter group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </div>
                </Link>
              );
            })}

            {/* 横跨 3 列的战绩复盘档案带 */}
            <Link
              href="/history"
              className="sm:col-span-3 group border border-line bg-ink-900 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-line-teal hover:bg-ink-850 transition-colors duration-fast"
            >
              <div className="flex items-center gap-3">
                <div className="h-8 w-8 border border-line-teal bg-teal-900/50 flex items-center justify-center text-teal-400">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-num text-hud text-teal-400">05</span>
                    <span className="text-body-sm font-semibold text-fg">战术复盘档案室</span>
                    <span className="font-display text-hud uppercase text-fg-muted hidden sm:inline">
                      REPLAY STUDIO
                    </span>
                  </div>
                  <p className="text-caption text-fg-muted">
                    真实规则引擎逐帧推演回放，支持回合跳转、时间轴拖拽与多视角切换复盘
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-caption text-teal-400 group-hover:translate-x-0.5 transition-transform">
                <span>浏览战绩与回放</span>
                <ChevronRight className="w-4 h-4" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* ================= 规则核心特性紧凑三栏 ================= */}
      <section className="space-y-4 pgr-enter pgr-delay-2">
        <HudRule code="SYSTEM ARCHITECTURE // 02" />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="border border-line bg-ink-850 p-4 space-y-1.5 shadow-inset-top">
            <div className="flex items-center justify-between">
              <span className="font-display text-hud uppercase text-fg-muted">PROTOCOL 01</span>
              <ShieldCheck className="w-4 h-4 text-teal-400" />
            </div>
            <h3 className="text-body font-semibold text-fg">服务端唯一权威裁定</h3>
            <p className="text-caption text-fg-secondary leading-relaxed">
              出牌、攻击、瞬时反制与伤害充能均由引擎事务性结算，手牌与暗费严格脱敏下发。
            </p>
          </div>

          <div className="border border-line bg-ink-850 p-4 space-y-1.5 shadow-inset-top">
            <div className="flex items-center justify-between">
              <span className="font-display text-hud uppercase text-fg-muted">PROTOCOL 02</span>
              <Sparkles className="w-4 h-4 text-gold-300" />
            </div>
            <h3 className="text-body font-semibold text-fg">信号球三消与叠置升变</h3>
            <p className="text-caption text-fg-secondary leading-relaxed">
              完整还原物理相邻信号球三消补牌、角色叠置升变、双持装备与自由时点瞬时对抗。
            </p>
          </div>

          <div className="border border-line bg-ink-850 p-4 space-y-1.5 shadow-inset-top">
            <div className="flex items-center justify-between">
              <span className="font-display text-hud uppercase text-fg-muted">PROTOCOL 03</span>
              <HudStripes className="w-12 h-2.5" />
            </div>
            <h3 className="text-body font-semibold text-fg">全对局真实引擎回放</h3>
            <p className="text-caption text-fg-secondary leading-relaxed">
              保存完整种子、双方牌表与行动指令，支持随时在复盘工作台逐帧重演关键回合。
            </p>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
