'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight, BookOpen, ChevronLeft, ChevronRight, CircleHelp, Compass,
  Library, List, Search, Swords, X,
} from 'lucide-react';
import { Button, Dialog, Input } from '@/components/ui';
import {
  GUIDE_CARD_EXAMPLES, GUIDE_DIAGRAMS, GuideCardExampleStrip,
  GuideDiagramFigure, GuideImagePreviewDialog, type GuidePreviewMedia,
} from './GuideMedia';
import { GUIDE_CHAPTERS, type GuideChapter } from './chapters';
import '@/styles/guide.css';

const groups = [
  { label: '入门', start: 0, end: 5 },
  { label: '实战', start: 5, end: 9 },
  { label: '速查', start: 9, end: GUIDE_CHAPTERS.length },
];
const chapterNumber = (index: number) => String(index + 1).padStart(2, '0');

function findChapter(chapter: GuideChapter, query: string) {
  const includes = (value: string) => value.replace(/\s/g, '').toLowerCase().includes(query);
  if (includes(chapter.title) || includes(chapter.question) || includes(chapter.summary)) return chapter.summary;
  const section = chapter.sections.find(({ title, text, examples }) =>
    includes(title) || includes(text) || (examples && GUIDE_CARD_EXAMPLES[examples].some(
      (card) => includes(card.name) || includes(card.cardNumber),
    )),
  );
  return section ? section.title + ' · ' + section.text : null;
}

/** 固定教学情境，演示每一点伤害分别充能，与实际对局状态无关。 */
function ErosionLesson() {
  const [step, setStep] = useState(0);
  const total = 5 + step;
  return (
    <div className="rounded-panel border border-hairline-primary bg-surface-2/60 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 font-semibold text-fg">
          <CircleHelp className="h-4 w-4 text-cobalt-ink" /> 一次直击能获胜吗？
        </h3>
        <span className="text-caption text-fg-muted">演练 · 无其他效果</span>
      </div>
      <p className="mt-2 text-body-sm text-fg-secondary">对手已有 5 点侵蚀，你的角色 DP 为 2。对手选择不阻挡。</p>
      <div className="my-4 flex items-center gap-3">
        <div className="flex flex-1 gap-1.5" aria-hidden="true">
          {Array.from({ length: 7 }, (_, index) => (
            <span key={index} className={`h-3 flex-1 rounded-full transition-colors ${
              index < 5 ? 'bg-cobalt' : index < total ? 'bg-vermilion' : 'border border-hairline-strong bg-surface'
            }`}/>
          ))}
        </div>
        <span className="font-num text-title-sm font-semibold text-fg">{total} / 7</span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-body-sm text-fg-secondary">
          {['按伤害点数，依次执行两次伤害充能。', '第一次充能完成，对手的侵蚀增至 6 点。', '对手的侵蚀已达 7 点，本次检查判定你获胜。'][step]}
        </p>
        <Button variant={step === 2 ? 'secondary' : 'primary'} onClick={() => setStep((value) => (value + 1) % 3)}>
          {['第一次充能', '第二次充能', '再试一次'][step]} <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function ChapterBody({ chapter, onPreview }: {
  chapter: GuideChapter;
  onPreview: (image: GuidePreviewMedia) => void;
}) {
  const diagram = chapter.id === 'card-info' ? GUIDE_DIAGRAMS.cardStructure
    : chapter.id === 'field' ? GUIDE_DIAGRAMS.officialPlaymat : null;
  const timeline = ['setup', 'turn-flow', 'combat-flow'].includes(chapter.id);
  return (
    <div className="space-y-5">
      {chapter.id === 'overview' && <ErosionLesson />}
      {diagram && <GuideDiagramFigure diagram={diagram} onPreview={onPreview} />}
      <ol className={timeline ? 'space-y-1' : 'divide-y divide-hairline-subtle'}>
        {chapter.sections.map(({ title, text, examples }, index) => (
          <li key={title} className="flex gap-3 py-4 first:pt-0 last:pb-0">
            {timeline && (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cobalt-soft font-num text-body-sm text-cobalt-ink">
                {chapterNumber(index)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-title-sm text-fg">{title}</h3>
              <p className="mt-1.5 text-body-md leading-relaxed text-fg-secondary">{text}</p>
              {examples && <GuideCardExampleStrip examples={GUIDE_CARD_EXAMPLES[examples]} onPreview={onPreview} />}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function GuideBook({ onClose }: { onClose?: () => void }) {
  const compact = Boolean(onClose);
  const [index, setIndex] = useState(0);
  const [search, setSearch] = useState('');
  const [preview, setPreview] = useState<GuidePreviewMedia | null>(null);
  const reader = useRef<HTMLDivElement>(null);
  const closePreview = useCallback(() => setPreview(null), []);
  const chapter = GUIDE_CHAPTERS[index];
  const query = search.replace(/\s/g, '').toLowerCase();
  const results = query ? GUIDE_CHAPTERS.map((item, target) => ({
    target, title: item.title, match: findChapter(item, query),
  })).filter(({ match }) => match) : [];

  useEffect(() => {
    if (compact) return;
    const goToHash = () => {
      const target = GUIDE_CHAPTERS.findIndex((item) => item.id === window.location.hash.slice(1));
      if (target >= 0) {
        setIndex(target);
        setSearch('');
      }
    };
    goToHash();
    window.addEventListener('hashchange', goToHash);
    return () => window.removeEventListener('hashchange', goToHash);
  }, [compact]);

  const select = (target: number) => {
    if (!GUIDE_CHAPTERS[target]) return;
    setIndex(target);
    setSearch('');
    if (!compact) window.history.replaceState(window.history.state, '', '#' + GUIDE_CHAPTERS[target].id);
    reader.current?.focus({ preventScroll: true });
    reader.current?.scrollIntoView({ block: 'start' });
  };

  const content = (
    <div ref={reader} tabIndex={-1} className="scroll-mt-24 space-y-4 outline-none">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <Input
          containerClassName="flex-1"
          className="h-11"
          aria-label="搜索规则、卡牌和关键词"
          placeholder="搜索规则，例如「阻挡」「三消」「暗费」"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftSlot={<Search className="h-4 w-4" />}
          rightSlot={search ? (
            <button type="button" aria-label="清空规则搜索" className="p-1 text-fg-muted hover:text-fg" onClick={() => setSearch('')}>
              <X className="h-4 w-4" />
            </button>
          ) : undefined}
        />
        <label className={`flex items-center gap-2 rounded-md border border-hairline-primary bg-surface px-3 ${compact || query ? '' : 'lg:hidden'}`}>
          <List className="h-4 w-4 text-fg-secondary" />
          <select aria-label="选择指南章节" className="h-11 min-w-0 flex-1 bg-surface text-body-md text-fg" value={index}
            onChange={(e) => select(Number(e.target.value))}>
            {GUIDE_CHAPTERS.map((entry, i) => <option key={entry.id} value={i}>{chapterNumber(i)}　{entry.title}</option>)}
          </select>
        </label>
        {!compact && (
          <div className="hidden items-center gap-2 lg:flex">
            {['开局', '费用', '阻挡', '瞬时'].map((word) => (
              <button type="button" key={word} onClick={() => setSearch(word)}
                className="rounded-full border border-hairline-primary bg-surface px-4 py-2 text-body-sm text-fg-secondary hover:border-cobalt-border hover:text-cobalt-ink">
                {word}
              </button>
            ))}
          </div>
        )}
      </div>

      {query ? (
        <section className="rounded-panel border border-hairline-primary bg-surface p-4 sm:p-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 role="status" className="font-semibold text-fg">{results.length ? `找到 ${results.length} 个相关章节` : '没有找到相关章节，试试更短的词。'}</h2>
            <Button variant="ghost" size="sm" onClick={() => setSearch('')}>返回阅读</Button>
          </div>
          <div className="divide-y divide-hairline-subtle">
            {results.map(({ title, match, target }) => (
              <button type="button" key={target} onClick={() => select(target)}
                className="group flex w-full items-center gap-4 py-4 text-left">
                <span className="font-num text-label-sm text-cobalt-ink">{chapterNumber(target)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-fg group-hover:text-cobalt-ink">{title}</span>
                  <span className="mt-1 block text-body-sm text-fg-secondary">{match}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-cobalt-ink" />
              </button>
            ))}
          </div>
        </section>
      ) : (
        <div className={compact ? '' : 'grid items-start gap-6 lg:grid-cols-12'}>
          {/* 全部章节都输出到静态 HTML，未激活章节用 hidden 隐藏，便于搜索引擎与 AI 抓取完整规则 */}
          {(compact ? [index] : GUIDE_CHAPTERS.map((_, entryIndex) => entryIndex)).map((entryIndex) => {
            const entry = GUIDE_CHAPTERS[entryIndex]!;
            const active = entryIndex === index;
            return (
              <article key={entry.id} hidden={!active} className={compact ? 'min-w-0' : 'min-w-0 overflow-hidden rounded-dialog border border-hairline-primary bg-surface shadow-ceramic lg:col-span-8 xl:col-span-9'}>
                <header className={`guide-orbit relative isolate overflow-hidden rounded-panel bg-cobalt-soft/70 ${compact ? 'p-4' : 'p-5 sm:p-8'}`}>
                  <div className="flex flex-wrap items-center gap-2 text-label-sm font-medium text-cobalt-ink">
                    <BookOpen className="h-4 w-4" />
                    <span>{chapterNumber(entryIndex)}　{entry.title}</span>
                  </div>
                  <h2 className={`mt-3 font-semibold text-fg ${compact ? 'text-title-md' : 'text-title-md sm:text-display-lg'}`}>{entry.question}</h2>
                  <p className="mt-2 max-w-xl text-body-md leading-relaxed text-fg-secondary">{entry.summary}</p>
                </header>
                <div className={compact ? 'pt-4' : 'p-5 sm:p-8'}>
                  <ChapterBody chapter={entry} onPreview={setPreview} />
                  <p className="mt-6 text-caption text-fg-muted">《综合规则》V1.4　{entry.reference}</p>
                  <nav aria-label="连续阅读" className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-hairline-subtle pt-4">
                    <Button variant="ghost" disabled={entryIndex === 0} onClick={() => select(entryIndex - 1)}>
                      <ChevronLeft className="h-4 w-4" /> 上一章
                    </Button>
                    {entryIndex < GUIDE_CHAPTERS.length - 1 ? (
                      <Button variant="secondary" onClick={() => select(entryIndex + 1)}>
                        <span className="hidden sm:inline">下一章</span>{GUIDE_CHAPTERS[entryIndex + 1].title}
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    ) : (
                      <Button variant="secondary" onClick={() => select(0)}>回到第一章</Button>
                    )}
                  </nav>
                </div>
              </article>
            );
          })}
          {!compact && (
            <nav aria-label="规则章节目录" className="sticky top-24 hidden space-y-4 rounded-panel border border-hairline-primary bg-surface p-4 lg:col-span-4 lg:block xl:col-span-3">
              {groups.map(({ label, start, end }) => (
                <div key={label}>
                  <h3 className="mb-1 px-3 text-label-sm text-fg-muted">{label}</h3>
                  {GUIDE_CHAPTERS.slice(start, end).map((entry, offset) => {
                    const target = start + offset;
                    return (
                      <button type="button" key={entry.id} aria-current={index === target ? 'step' : undefined}
                        onClick={() => select(target)}
                        className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-body-sm transition-colors ${
                          index === target ? 'bg-cobalt-soft font-semibold text-cobalt-ink' : 'text-fg-secondary hover:bg-surface-2 hover:text-fg'
                        }`}>
                        <span className="font-num text-label-sm">{chapterNumber(target)}</span>{entry.title}
                        {index === target && <ChevronRight className="ml-auto h-4 w-4" />}
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          )}
        </div>
      )}
    </div>
  );

  // 对局中预览卡图时只挂载一个模态层，避免一次 Esc 同时关闭两层。
  if (onClose) {
    return preview ? <GuideImagePreviewDialog media={preview} onClose={closePreview} inGame /> : (
      <Dialog open onClose={onClose} size="xl" title="战双帕弥什 卡牌对战 · 官方作战指南">
        {content}
      </Dialog>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-cobalt-soft text-cobalt-ink">
            <Compass className="h-6 w-6" />
          </span>
          <h1 className="text-display-lg font-semibold text-fg">新手指南</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/cards" className="inline-flex h-10 items-center gap-2 rounded-md border border-hairline-primary bg-surface px-4 text-body-sm text-fg hover:border-cobalt-border">
            <Library className="h-4 w-4" /> 卡牌图鉴
          </Link>
          <Link href="/rooms" className="inline-flex h-10 items-center gap-2 rounded-md bg-cobalt px-4 text-body-sm font-semibold text-fg-on-accent hover:bg-cobalt-hover">
            <Swords className="h-4 w-4" /> 去对战
          </Link>
        </div>
      </div>
      {content}
      <GuideImagePreviewDialog media={preview} onClose={closePreview} />
    </div>
  );
}
