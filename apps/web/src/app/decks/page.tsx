'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Layers,
  Plus,
  Copy,
  Trash2,
  Edit3,
  CheckCircle2,
  AlertCircle,
  FileCode,
  Upload,
  ArrowRight,
  Shield,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { OFFICIAL_STARTER_DECKS, StarterDeck } from '@/lib/starter-decks';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { copyText } from '@/lib/clipboard';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { cn } from '@/lib/cn';
import {
  AppShell,
  Button,
  Badge,
  SectionHeader,
  Dialog,
  Panel,
} from '@/components/ui';

export type SavedDeck = StarterDeck;

const PRESET_DECKS: SavedDeck[] = OFFICIAL_STARTER_DECKS;

function resolveDeckOrbStats(cards: SavedDeck['cards']) {
  let red = 0;
  let blue = 0;
  let yellow = 0;
  for (const item of cards) {
    const def = findCardByNumberOrId(item.cardNumber || item.cardId);
    if (!def?.signalOrb) continue;
    if (def.signalOrb === 'RED') red += item.count;
    else if (def.signalOrb === 'BLUE') blue += item.count;
    else if (def.signalOrb === 'YELLOW') yellow += item.count;
  }
  return { red, blue, yellow };
}

function resolveDeckCover(deck: SavedDeck): string | undefined {
  if (deck.coverImage) return deck.coverImage;
  const firstEntry = deck.cards[0];
  if (!firstEntry) return undefined;
  const def = findCardByNumberOrId(firstEntry.cardNumber || firstEntry.cardId);
  return firstEntry.imageUrl || def?.imageUrl || (def ? `/cards/${def.cardNumber}.png` : undefined);
}

export default function DecksPage() {
  const router = useRouter();
  const [userDecks, setUserDecks] = useState<SavedDeck[]>([]);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCode, setImportCode] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [exportModalDeck, setExportModalDeck] = useState<SavedDeck | null>(null);
  const [deleteTargetDeck, setDeleteTargetDeck] = useState<SavedDeck | null>(null);
  const [copySuccess, setCopySuccess] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem('zhanshuang_user_decks');
    if (saved) {
      try {
        setUserDecks(JSON.parse(saved));
      } catch {
        setUserDecks([]);
      }
    }
  }, []);

  function saveUserDecks(decks: SavedDeck[]) {
    setUserDecks(decks);
    localStorage.setItem('zhanshuang_user_decks', JSON.stringify(decks));
  }

  function handleCreateDeck() {
    router.push('/decks/new');
  }

  function handleCloneDeck(deck: SavedDeck) {
    const newDeck: SavedDeck = {
      ...deck,
      id: `deck-${Date.now()}`,
      name: `${deck.name} (副本)`,
      isOfficial: false,
      createdAt: Date.now(),
    };
    saveUserDecks([newDeck, ...userDecks]);
  }

  function handleConfirmDeleteDeck() {
    if (!deleteTargetDeck) return;
    saveUserDecks(userDecks.filter((d) => d.id !== deleteTargetDeck.id));
    setDeleteTargetDeck(null);
  }

  function handleImportDeck() {
    setImportError(null);
    try {
      const parsed = JSON.parse(importCode);
      if (!parsed.name || !Array.isArray(parsed.cards)) {
        setImportError('卡组数据格式不正确：缺少 name 或 cards 数组');
        return;
      }
      const newDeck: SavedDeck = {
        id: `deck-${Date.now()}`,
        name: parsed.name,
        description: parsed.description || '导入的自定义卡组',
        cards: parsed.cards,
        coverImage: parsed.coverImage,
        isOfficial: false,
        createdAt: Date.now(),
      };
      saveUserDecks([newDeck, ...userDecks]);
      setImportModalOpen(false);
      setImportCode('');
    } catch {
      setImportError('JSON 解析失败，请检查粘贴的卡组导出代码是否完整');
    }
  }

  async function handleCopyExport() {
    if (!exportModalDeck) return;
    if (!(await copyText(JSON.stringify(exportModalDeck, null, 2)))) return;
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  }

  function calculateTotalCards(cards: { count: number }[]) {
    return cards.reduce((acc, c) => acc + c.count, 0);
  }

  const presetSummaries = useMemo(
    () =>
      PRESET_DECKS.map((deck) => ({
        deck,
        total: calculateTotalCards(deck.cards),
        orbs: resolveDeckOrbStats(deck.cards),
        cover: resolveDeckCover(deck),
      })),
    [],
  );

  return (
    <AppShell className="space-y-9">
      <SectionHeader
        variant="card"
        code="SECTOR 02 // RULE 5.1 STANDARD"
        title="卡组构筑工坊"
        subtitle="DECK WORKSHOP · 50-CARD ARCHIVE"
        action={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setImportError(null);
                setImportModalOpen(true);
              }}
            >
              <Upload className="w-4 h-4" />
              <span>导入代码</span>
            </Button>
            <Button variant="primary" size="md" onClick={handleCreateDeck}>
              <Plus className="w-4 h-4" />
              <span>新建卡组</span>
            </Button>
          </>
        }
      />

      {/* 01 // 我的自定卡组 */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-hairline-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-cobalt" />
            <Layers className="w-4 h-4 text-cobalt-ink" />
            <h2 className="font-display text-title-sm font-bold text-fg">
              我的自建卡组
            </h2>
            <span className="font-mono tabular-nums text-label-sm text-fg-muted">
              ({userDecks.length})
            </span>
          </div>
        </div>

        {userDecks.length === 0 ? (
          <div className="rounded-panel border border-dashed border-hairline-strong bg-surface/80 bg-vitrine-grid py-12 px-6 flex flex-col items-center text-center gap-3">
            <div className="h-12 w-12 rounded-full border border-hairline-primary bg-surface flex items-center justify-center text-cobalt-ink shadow-xs">
              <Layers className="w-6 h-6" />
            </div>
            <p className="text-body-sm text-fg-secondary max-w-md">
              暂无个人自建卡组。您可以从下方官方预组「克隆改造」快速上手，或直接创建一个全新的 50 张构筑方案。
            </p>
            <Button variant="primary" size="md" onClick={handleCreateDeck}>
              <Plus className="w-4 h-4" />
              <span>开启全新构筑</span>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {userDecks.map((deck) => {
              const total = calculateTotalCards(deck.cards);
              const orbs = resolveDeckOrbStats(deck.cards);
              const isOrbValid = orbs.red >= 4 && orbs.blue >= 4 && orbs.yellow >= 4;
              const isValid = total === 50 && isOrbValid;
              const pct = Math.min(100, Math.round((total / 50) * 100));
              const cover = resolveDeckCover(deck);

              return (
                <Panel
                  key={deck.id}
                  accentTop={isValid ? 'emerald' : 'vermilion'}
                  padded={false}
                  className="p-4 flex flex-col justify-between gap-4 hover:border-hairline-strong hover:shadow-float transition-all"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-18 shrink-0 aspect-card rounded-sm overflow-hidden border border-hairline-primary bg-sunken shadow-xs">
                      {cover ? (
                        <img
                          src={getCardThumbnailUrl(cover)}
                          onError={(e) => handleThumbnailError(e, cover)}
                          loading="lazy"
                          alt={deck.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-fg-disabled">
                          <Layers className="w-6 h-6" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <Badge variant={isValid ? 'emerald' : 'vermilion'} dot>
                          <span className="font-mono tabular-nums">
                            {isValid ? '5.1 合规' : `${total}/50`}
                          </span>
                        </Badge>
                        <span className="font-mono tabular-nums text-micro text-fg-muted">
                          {new Date(deck.createdAt).toLocaleDateString()}
                        </span>
                      </div>

                      <h3 className="font-display text-title-sm font-bold text-fg truncate">
                        {deck.name}
                      </h3>

                      <p className="text-label-sm text-fg-secondary line-clamp-2 leading-relaxed">
                        {deck.description || '暂无构筑说明'}
                      </p>

                      {/* 信号球迷你胶囊 + 进度条 */}
                      <div className="flex items-center gap-1.5 pt-1 font-mono text-micro">
                        <span className="rounded-full bg-orbTint-red-soft border border-orbTint-red-border text-orbTint-red-ink px-2 py-0.5">
                          R{orbs.red}
                        </span>
                        <span className="rounded-full bg-orbTint-blue-soft border border-orbTint-blue-border text-orbTint-blue-ink px-2 py-0.5">
                          B{orbs.blue}
                        </span>
                        <span className="rounded-full bg-orbTint-yellow-soft border border-orbTint-yellow-border text-orbTint-yellow-ink px-2 py-0.5">
                          Y{orbs.yellow}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 构筑张数进度轨 */}
                  <div className="space-y-3">
                    <div className="h-1.5 w-full rounded-full bg-sunken overflow-hidden">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-base',
                          isValid ? 'bg-emerald' : 'bg-cobalt',
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline-subtle">
                      <div className="flex items-center gap-1">
                        <Button
                          variant="icon"
                          size="sm"
                          aria-label="导出卡组代码"
                          title="导出代码"
                          onClick={() => setExportModalDeck(deck)}
                        >
                          <FileCode className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="icon"
                          size="sm"
                          aria-label="复制卡组"
                          title="复制卡组"
                          onClick={() => handleCloneDeck(deck)}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="icon"
                          size="sm"
                          aria-label="删除卡组"
                          title="删除卡组"
                          onClick={() => setDeleteTargetDeck(deck)}
                          className="hover:border-vermilion-border hover:text-vermilion-ink"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>

                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => router.push(`/decks/${deck.id}`)}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>编辑卡组</span>
                      </Button>
                    </div>
                  </div>
                </Panel>
              );
            })}
          </div>
        )}
      </section>

      {/* 02 // 官方标准入门预组 */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-bright" />
            <Shield className="w-4 h-4 text-amber-ink" />
            <h2 className="font-display text-title-sm font-bold text-fg">
              官方标准入门预组
            </h2>
            <Badge variant="amber">只读权威卡表</Badge>
          </div>
          <span className="text-label-sm text-fg-muted">
            严格符合 5.1 规则书 50 张构筑标准
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {presetSummaries.map(({ deck, total, orbs, cover }, idx) => (
            <Panel
              key={deck.id}
              accentTop={idx === 0 ? 'vermilion' : idx === 1 ? 'cobalt' : 'amber'}
              padded={false}
              className="p-4 flex flex-col justify-between gap-4 hover:border-hairline-strong hover:shadow-float transition-all"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-18 shrink-0 aspect-card rounded-sm overflow-hidden border border-hairline-primary bg-sunken shadow-xs">
                  {cover && (
                    <img
                      src={getCardThumbnailUrl(cover)}
                      onError={(e) => handleThumbnailError(e, cover)}
                      loading="lazy"
                      alt={deck.name}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="amber">官方预组</Badge>
                    <span className="font-mono tabular-nums text-micro font-semibold text-fg-muted">
                      {total} / 50
                    </span>
                  </div>

                  <h3 className="font-display text-title-sm font-bold text-fg truncate">
                    {deck.name}
                  </h3>

                  <p className="text-label-sm text-fg-secondary line-clamp-2 leading-relaxed">
                    {deck.description}
                  </p>

                  <div className="flex items-center gap-1.5 pt-1 font-mono text-micro">
                    <span className="rounded-full bg-orbTint-red-soft border border-orbTint-red-border text-orbTint-red-ink px-2 py-0.5">
                      R{orbs.red}
                    </span>
                    <span className="rounded-full bg-orbTint-blue-soft border border-orbTint-blue-border text-orbTint-blue-ink px-2 py-0.5">
                      B{orbs.blue}
                    </span>
                    <span className="rounded-full bg-orbTint-yellow-soft border border-orbTint-yellow-border text-orbTint-yellow-ink px-2 py-0.5">
                      Y{orbs.yellow}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline-subtle">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCloneDeck(deck)}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>克隆改造</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => router.push(`/decks/${deck.id}`)}
                >
                  <span>检视卡表</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </Panel>
          ))}
        </div>
      </section>

      {/* 删除确认弹窗 */}
      <Dialog
        open={Boolean(deleteTargetDeck)}
        onClose={() => setDeleteTargetDeck(null)}
        title="确认删除自建卡组"
        subtitle="CONFIRM DECK REMOVAL"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setDeleteTargetDeck(null)}>
              取消
            </Button>
            <Button variant="danger" size="sm" onClick={handleConfirmDeleteDeck}>
              <Trash2 className="w-3.5 h-3.5" />
              <span>确认删除</span>
            </Button>
          </>
        }
      >
        {deleteTargetDeck && (
          <div className="flex items-start gap-2.5 text-body-sm text-fg-secondary">
            <AlertTriangle className="w-4 h-4 text-vermilion-ink shrink-0 mt-0.5" />
            <p>
              确定要删除自定义卡组{' '}
              <strong className="text-fg">《{deleteTargetDeck.name}》</strong> 吗？该操作不可撤销。
            </p>
          </div>
        )}
      </Dialog>

      {/* 导入卡组弹窗 */}
      <Dialog
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="导入卡组代码 (JSON)"
        subtitle="IMPORT DECK DATA"
        size="lg"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setImportModalOpen(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={handleImportDeck}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>确认导入</span>
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <textarea
            rows={9}
            value={importCode}
            onChange={(e) => {
              setImportCode(e.target.value);
              setImportError(null);
            }}
            placeholder="在此粘贴导出的卡组 JSON 代码..."
            aria-label="卡组 JSON 代码"
            className="w-full p-3 rounded-sm bg-surface dark:bg-sunken border border-hairline-primary text-body-sm font-mono text-fg placeholder:text-fg-disabled focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/20"
          />
          {importError && (
            <p role="alert" className="text-label-sm text-vermilion-ink flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{importError}</span>
            </p>
          )}
        </div>
      </Dialog>

      {/* 导出卡组弹窗 */}
      <Dialog
        open={Boolean(exportModalDeck)}
        onClose={() => setExportModalDeck(null)}
        title="导出卡组代码"
        subtitle="EXPORT DECK JSON"
        size="lg"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setExportModalDeck(null)}>
              关闭
            </Button>
            <Button variant="primary" size="sm" onClick={handleCopyExport}>
              {copySuccess ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copySuccess ? '已复制至剪贴板' : '复制卡组代码'}</span>
            </Button>
          </>
        }
      >
        {exportModalDeck && (
          <textarea
            readOnly
            rows={10}
            aria-label="导出的卡组 JSON"
            value={JSON.stringify(exportModalDeck, null, 2)}
            className="w-full p-3 rounded-sm bg-surface dark:bg-sunken border border-hairline-primary text-label-sm font-mono text-cobalt-ink focus:border-cobalt focus:outline-none select-all"
          />
        )}
      </Dialog>
    </AppShell>
  );
}
