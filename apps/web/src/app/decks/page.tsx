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
  Search,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { OFFICIAL_STARTER_DECKS, StarterDeck } from '@/lib/starter-decks';
import { findCardByNumberOrId } from '@/lib/cards-data';
import { copyText } from '@/lib/clipboard';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { validateDeck } from '@zhanshuang/game-rules';
import Link from 'next/link';
import '@/styles/collection.css';
import {
  AppShell,
  Button,
  Badge,
  Input,
  Dialog,
} from '@/components/ui';

export type SavedDeck = StarterDeck;

const PRESET_DECKS: SavedDeck[] = OFFICIAL_STARTER_DECKS;

function DeckFan({ deck }: { deck: SavedDeck }) {
  const images = new Set<string>();
  if (deck.coverImage) images.add(deck.coverImage);
  for (const entry of deck.cards) {
    const src = entry.imageUrl || findCardByNumberOrId(entry.cardNumber || entry.cardId)?.imageUrl;
    if (src) images.add(src);
    if (images.size >= 3) break;
  }
  return (
    <Link href={`/decks/${deck.id}`} className="art-orbit deck-fan" aria-label={`查看${deck.name}`}>
      {Array.from(images).map((url) => (
        <img key={url} loading="lazy" alt="" className="rounded-panel object-cover"
          src={getCardThumbnailUrl(url)} onError={(event) => handleThumbnailError(event, url)} />
      ))}
      {!images.size && <Layers size={54} className="mt-8 text-cobalt-ink" />}
    </Link>
  );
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
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<'all' | 'mine' | 'preset'>('all');
  const [notice, setNotice] = useState('');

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
    try {
      localStorage.setItem('zhanshuang_user_decks', JSON.stringify(decks));
      setUserDecks(decks);
      return true;
    } catch {
      setNotice('本地保存失败，请检查浏览器存储空间。');
      return false;
    }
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
    if (saveUserDecks([newDeck, ...userDecks])) {
      setQuery('');
      setSection('mine');
      setNotice(`已复制「${deck.name}」，可在我的卡组中编辑。`);
    }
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
      if (typeof parsed?.name !== 'string' || !parsed.name.trim() || !Array.isArray(parsed.cards)) {
        setImportError('卡组数据格式不正确：缺少 name 或 cards 数组');
        return;
      }
      if (parsed.cards.some((item: SavedDeck['cards'][number]) =>
        !item || typeof item.cardId !== 'string' || !Number.isSafeInteger(item.count) || item.count < 1 ||
        !findCardByNumberOrId(item.cardNumber || item.cardId) ||
        (item.name != null && typeof item.name !== 'string') ||
        (item.imageUrl != null && typeof item.imageUrl !== 'string') ||
        (item.variantKey != null && typeof item.variantKey !== 'string') ||
        (item.variantBadge != null && typeof item.variantBadge !== 'string')
      )) {
        setImportError('请检查卡牌编号和张数，或从卡组页重新导出。');
        return;
      }
      const newDeck: SavedDeck = {
        id: `deck-${Date.now()}`,
        name: parsed.name,
        description: typeof parsed.description === 'string' ? parsed.description : '',
        cards: parsed.cards,
        coverImage: typeof parsed.coverImage === 'string' ? parsed.coverImage : undefined,
        isOfficial: false,
        createdAt: Date.now(),
      };
      if (!saveUserDecks([newDeck, ...userDecks])) {
        setImportError('保存失败，请检查浏览器存储空间。');
        return;
      }
      setQuery('');
      setSection('mine');
      setNotice(`已导入「${newDeck.name}」。`);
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

  const decks = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const sources = [
      ...(section === 'preset' ? [] : userDecks.map((deck) => ({ deck, official: false }))),
      ...(section === 'mine' ? [] : PRESET_DECKS.map((deck) => ({ deck, official: true }))),
    ];
    return sources.filter(({ deck }) =>
      !keyword || [deck.name, deck.description, ...deck.cards.map((card) => card.name)]
        .some((text) => text?.toLowerCase().includes(keyword))
    ).map(({ deck, official }) => {
      const result = validateDeck(deck.cards.map((entry) => {
        const def = findCardByNumberOrId(entry.cardNumber || entry.cardId);
        return { ...entry, cardNumber: def?.cardNumber || entry.cardNumber, signalOrb: def?.signalOrb };
      }));
      return { deck, official, result };
    });
  }, [section, userDecks, query]);

  return (
    <AppShell wide className="space-y-6">
      <header className="flex gap-4 items-center justify-between flex-wrap">
        <div>
          <h1 className="text-display-lg sm:text-display font-bold">卡组库</h1>
          <p className="mt-1 text-body-sm text-fg-muted">从官方预组开始，或挑选 50 张卡牌搭配自己的战术。</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => { setImportError(null); setImportModalOpen(true); }}>
            <Upload size={16} />导入代码
          </Button>
          <Button variant="primary" onClick={handleCreateDeck}>
            <Plus size={16} />新建卡组
          </Button>
        </div>
      </header>
      <div className="flex gap-3 items-center justify-between flex-wrap">
        <div className="collection-switch text-body-sm">
          {([['all', '全部'], ['mine', `我的卡组 ${userDecks.length}`], ['preset', `官方预组 ${PRESET_DECKS.length}`]] as const)
            .map(([key, label]) => (
              <button type="button" key={key} className="px-3" aria-pressed={section === key}
                onClick={() => { setSection(key); setNotice(''); }}>
                {label}
              </button>
            ))}
        </div>
        <Input type="search" containerClassName="sm:max-w-xs" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="按卡组名或卡名搜索" aria-label="搜索卡组" leftSlot={<Search size={16} />} />
      </div>
      {notice && <p role="status" className="text-body-sm text-cobalt-ink">{notice}</p>}
      {decks.length === 0 && (
        <section className="art-orbit rounded-dialog text-center px-4 py-12 space-y-4">
          <Layers size={32} className="mx-auto text-cobalt-ink" />
          <h2 className="text-title font-semibold">{query ? '没有找到匹配的卡组' : '你的第一副卡组从这里开始'}</h2>
          <Button variant="secondary" onClick={() => { setQuery(''); setSection('all'); }}>
            {query ? '查看全部卡组' : '挑选官方预组'}
          </Button>
        </section>
      )}
      <section aria-label="卡组列表" className="deck-shelf">
        {decks.map(({ deck, official, result }) => (
          <article key={deck.id} className="flex flex-col rounded-dialog bg-surface border border-hairline-subtle shadow-ceramic overflow-hidden hover:border-cobalt-border">
            <DeckFan deck={deck} />
            <div className="flex flex-col flex-1 p-5 gap-3">
              <div className="flex items-center justify-between gap-2">
                <Badge variant={official ? 'cobalt' : result.isValid ? 'emerald' : 'amber'}>
                  {official ? '官方预组' : result.isValid ? '可以出战' : '待完善'}
                </Badge>
                <span className="text-caption font-mono text-fg-muted">{result.totalCards} / 50 张</span>
              </div>
              <h2 className="text-title-sm font-bold truncate" title={deck.name}>
                <Link className="hover:text-cobalt-ink" href={`/decks/${deck.id}`}>{deck.name}</Link>
              </h2>
              <p className="text-body-sm text-fg-secondary line-clamp-2">{deck.description || '尚未添加卡组说明'}</p>
              <div className="flex gap-2 flex-wrap text-caption font-semibold items-center mt-auto">
                <span className="text-orbTint-red-ink rounded-full bg-orbTint-red-soft py-1 px-2">红 {result.redOrbCount}</span>
                <span className="text-orbTint-blue-ink rounded-full bg-orbTint-blue-soft py-1 px-2">蓝 {result.blueOrbCount}</span>
                <span className="text-orbTint-yellow-ink rounded-full bg-orbTint-yellow-soft py-1 px-2">黄 {result.yellowOrbCount}</span>
                {!official && <span className="ml-auto text-fg-muted font-normal">{new Date(deck.createdAt).toLocaleDateString()}</span>}
              </div>
              <div className="border-t border-hairline-subtle pt-3 flex justify-between items-center gap-1">
                <div className="flex gap-1">
                  <Button variant={official ? 'secondary' : 'icon'} size="sm" aria-label="复制卡组" title="复制卡组"
                    onClick={() => handleCloneDeck(deck)}>
                    <Copy size={15} />{official && '复制到我的卡组'}
                  </Button>
                  {!official && (
                    <>
                      <Button variant="icon" size="sm" aria-label="导出卡组代码" title="导出卡组代码"
                        onClick={() => { setCopySuccess(false); setExportModalDeck(deck); }}>
                        <FileCode size={15} />
                      </Button>
                      <Button variant="icon" size="sm" aria-label="删除卡组" title="删除卡组"
                        onClick={() => setDeleteTargetDeck(deck)} className="hover:text-vermilion-ink">
                        <Trash2 size={15} />
                      </Button>
                    </>
                  )}
                </div>
                <Link className="flex items-center gap-1.5 text-cobalt-ink font-semibold text-body-sm hover:underline"
                  href={`/decks/${deck.id}`}>
                  {official ? <>查看卡表 <ArrowRight size={16} /></> : <><Edit3 size={15} />编辑卡组</>}
                </Link>
              </div>
            </div>
          </article>
        ))}
      </section>

      {/* 删除确认弹窗 */}
      <Dialog
        open={Boolean(deleteTargetDeck)}
        onClose={() => setDeleteTargetDeck(null)}
        title="确认删除自建卡组"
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
