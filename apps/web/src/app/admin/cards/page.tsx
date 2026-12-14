'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CardType, ElementAttribute, SignalOrbType } from '@zhanshuang/shared';
import { ChevronLeft, ChevronRight, History, Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { type CardData, formatCardType, getAttributeDisplay } from '@/lib/cards-data';
import { useAuth } from '@/lib/auth-context';
import { getCardThumbnailUrl, handleThumbnailError } from '@/lib/card-image';
import { Button, Dialog, Input } from '@/components/ui';
import { AdminShell, edgeDeployment } from '../AdminShell';

interface CardVersionItem {
  id: string;
  versionNumber: number;
  snapshotData?: Partial<CardData> & { errataReason?: string };
  createdAt: string;
}

const pageSize = 24;
const control = 'min-w-0 rounded-md border border-hairline-primary bg-surface px-3 py-2 text-body-sm text-fg focus:border-cobalt';
const orderedTypes = Object.values(CardType);
const attributes = Object.values(ElementAttribute);
const orbColors = {
  [SignalOrbType.RED]: '红',
  [SignalOrbType.BLUE]: '蓝',
  [SignalOrbType.YELLOW]: '黄',
};

function Editor({ card, onClose, onSaved }: {
  card: CardData | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { authFetch } = useAuth();
  const [type, setType] = useState(card?.cardType ?? CardType.ROLE);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const close = useCallback(() => { if (!saving) onClose(); }, [onClose, saving]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || edgeDeployment) return;
    const values = new FormData(event.currentTarget);
    const field = (key: string) => String(values.get(key) ?? '').trim();
    const cardNumber = card?.cardNumber ?? field('cardNumber');
    if (!cardNumber || !field('name') || (card && !field('errataReason'))) {
      setError('请填写卡号、卡名及必要的勘误说明。');
      return;
    }
    const payload = {
      cardNumber: card ? undefined : cardNumber,
      name: field('name'), cardType: type, attribute: field('attribute'),
      cost: Number(field('cost')),
      basePP: field('basePP') ? Number(field('basePP')) : null,
      baseDP: field('baseDP') ? Number(field('baseDP')) : null,
      isInstant: values.has('isInstant'),
      signalOrb: field('signalOrb') || null,
      traits: field('traits').split(/[,，]/).map((value) => value.trim()).filter(Boolean),
      rulesText: field('rulesText'),
      flavorText: field('flavorText') || null,
      imageUrl: field('imageUrl') || null,
      errataReason: card ? field('errataReason') : undefined,
    };
    setError('');
    setSaving(true);
    try {
      const response = await authFetch(card ? `/api/admin/cards/${encodeURIComponent(cardNumber)}` : '/api/admin/cards', {
        method: card ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setError(result.error || '保存失败，请核对输入。');
        return;
      }
      onSaved(`${cardNumber} ${card ? '已更新并生成版本记录。' : '已创建。'}`);
    } catch {
      setError('没有收到保存结果，请刷新卡表后核对。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={close} size="lg" title={card ? `编辑 ${card.cardNumber}` : '新建卡牌'}
      footer={<>
        <Button variant="secondary" onClick={close} disabled={saving}>取消</Button>
        <Button type="submit" form="admin-card-editor" variant="primary" loading={saving}>{card ? '保存新版本' : '创建卡牌'}</Button>
      </>}>
      <form id="admin-card-editor" onSubmit={submit} className="grid gap-4 text-body-sm text-fg-secondary sm:grid-cols-2">
        {!card && <Input name="cardNumber" label="卡牌编号" required placeholder="例如 EX01-001" />}
        <Input name="name" label="卡牌名称" required defaultValue={card?.name} />
        <Input name="cost" label="费用" type="number" min="0" required defaultValue={card?.cost ?? 3} />
        <label className="flex flex-col gap-1.5">
          卡牌类型
          <select name="cardType" value={type} onChange={(e) => setType(e.target.value as CardType)} className={control}>
            {orderedTypes.map((item) => <option key={item} value={item}>{formatCardType(item)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          属性
          <select name="attribute" defaultValue={card?.attribute ?? ElementAttribute.PHYSICAL} className={control}>
            {attributes.map((item) => <option key={item} value={item}>{getAttributeDisplay(item).name}</option>)}
          </select>
        </label>
        {(type === CardType.ROLE || type === CardType.EQUIPMENT) &&
          <Input name="basePP" label="基本 PP" type="number" defaultValue={card ? card.basePP : 3000} />}
        {type === CardType.ROLE && <Input name="baseDP" label="基本 DP" type="number" min="0" defaultValue={card ? card.baseDP : 1} />}
        <label className="flex flex-col gap-1.5">
          信号球
          <select name="signalOrb" defaultValue={card?.signalOrb ?? ''} className={control}>
            <option value="">无信号球标记</option>
            {Object.entries(orbColors).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isInstant" defaultChecked={card?.isInstant} className="h-4 w-4 accent-cobalt" /> 瞬时
        </label>
        <Input label="特征（用逗号分隔）" name="traits" defaultValue={card?.traits?.join('，')} />
        <Input label="卡图地址" name="imageUrl" defaultValue={card?.imageUrl ?? ''} />
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          规则效果
          <textarea rows={4} className={control} name="rulesText" defaultValue={card?.rulesText ?? ''} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          背景描述
          <textarea rows={2} className={control} name="flavorText" defaultValue={card?.flavorText ?? ''} />
        </label>
        {card && <Input containerClassName="sm:col-span-2" name="errataReason" required label="勘误说明（保存到版本记录）" />}
        {error && <p role="alert" className="text-vermilion-ink sm:col-span-2">{error}</p>}
      </form>
    </Dialog>
  );
}

function HistoryDialog({ card, onClose }: { card: CardData; onClose: () => void }) {
  const { authFetch } = useAuth();
  const [versions, setVersions] = useState<CardVersionItem[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let canceled = false;
    async function load() {
      try {
        const response = await authFetch(`/api/admin/cards/${encodeURIComponent(card.cardNumber)}/versions`);
        const result = await response.json();
        if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error();
        if (!canceled) setVersions(result.data);
      } catch {
        if (!canceled) setError(true);
      }
    }
    void load();
    return () => { canceled = true; };
  }, [authFetch, card.cardNumber]);
  return (
    <Dialog open size="lg" onClose={onClose} title={`${card.name} · 版本记录`} subtitle={card.cardNumber}>
      {error ? <p role="alert" className="text-vermilion-ink">读取历史版本失败。</p> :
        !versions ? <p role="status">正在读取…</p> :
        !versions.length ? <p>暂无历史版本记录。</p> :
        <ol className="divide-y divide-hairline-subtle">
          {versions.map(({ id, versionNumber, snapshotData, createdAt }) => (
            <li key={id || versionNumber} className="space-y-2 py-4 text-body-sm text-fg-secondary">
              <div className="flex flex-wrap justify-between gap-2">
                <strong className="text-cobalt-ink">版本 {versionNumber}</strong>
                <time className="font-num text-caption text-fg-muted">{new Date(createdAt).toLocaleString()}</time>
              </div>
              {snapshotData?.errataReason && <p className="break-words font-semibold text-fg">{snapshotData.errataReason}</p>}
              <p className="font-num">费用 {snapshotData?.cost ?? '—'}　PP {snapshotData?.basePP ?? '—'}　DP {snapshotData?.baseDP ?? '—'}</p>
              <p className="select-text whitespace-pre-line break-words">{snapshotData?.rulesText}</p>
            </li>
          ))}
        </ol>
      }
    </Dialog>
  );
}

export default function AdminCardsPage() {
  const { authFetch, isAdmin } = useAuth();
  const [cards, setCards] = useState<CardData[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [attribute, setAttribute] = useState('');
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<{ card: CardData | null } | null>(null);
  const [history, setHistory] = useState<CardData | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const closeEditor = useCallback(() => setEditor(null), []);
  const closeHistory = useCallback(() => setHistory(null), []);

  const refresh = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const response = await authFetch('/api/admin/cards?take=1000');
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) throw new Error();
      setCards(result.data);
      setTotal(result.total ?? result.data.length);
    } catch {
      setError('无法读取最新卡表，请刷新重试。');
    } finally {
      setLoading(false);
    }
  }, [authFetch, isAdmin]);
  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = useMemo(() => {
    const text = query.toLowerCase().trim();
    return cards.filter((card) => (!type || type === card.cardType) && (!attribute || attribute === card.attribute) &&
      (!text || [card.cardNumber, card.name, card.rulesText].some((value) => value?.toLowerCase().includes(text))));
  }, [cards, query, type, attribute]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const move = (target: number) => {
    setPage(target);
    list.current?.scrollIntoView({ block: 'start' });
  };

  return (
    <AdminShell path="/admin/cards" action={<>
      <Button variant="secondary" onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4" /> 刷新</Button>
      {!edgeDeployment && <Button variant="primary" onClick={() => setEditor({ card: null })}><Plus className="h-4 w-4" /> 新建卡牌</Button>}
    </>}>
      {edgeDeployment && <p className="text-body-sm text-fg-secondary">Cloudflare 版卡表随代码部署，当前为只读模式。</p>}
      {notice && <p role="status" className="text-body-sm text-emerald-ink">{notice}</p>}
      {error && <p role="alert" className="text-body-sm text-vermilion-ink">{error}</p>}
      {total > cards.length && <p className="text-body-sm text-amber-ink">受接口读取上限影响，当前可筛选前 {cards.length} 张卡。</p>}
      <div ref={list} className="scroll-mt-24 rounded-dialog border border-hairline-primary bg-surface">
        <div className="flex flex-col gap-3 border-b border-hairline-subtle p-4 md:flex-row md:items-center">
          <Input aria-label="查找卡牌" containerClassName="flex-1" placeholder="按卡号、名称或效果搜索" leftSlot={<Search className="h-4 w-4" />}
            value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
          <div className="grid grid-cols-2 gap-2">
            <select aria-label="筛选类型" className={control} value={type} onChange={(e) => { setType(e.target.value); setPage(0); }}>
              <option value="">全部类型</option>
              {orderedTypes.map((item) => <option key={item} value={item}>{formatCardType(item)}</option>)}
            </select>
            <select aria-label="筛选属性" className={control} value={attribute} onChange={(e) => { setAttribute(e.target.value); setPage(0); }}>
              <option value="">全部属性</option>
              {attributes.map((item) => <option key={item} value={item}>{getAttributeDisplay(item).name}</option>)}
            </select>
          </div>
          <Button variant="ghost" onClick={() => { setType(''); setAttribute(''); setQuery(''); setPage(0); }}>重置</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-2 px-4 py-2 text-body-sm text-fg-secondary">
          <span>{loading ? '正在读取…' : `找到 ${filtered.length} 张卡牌`}</span>
          <span className="font-num">{current + 1} / {pages}</span>
        </div>
        {!loading && !error && filtered.length === 0 && <p className="py-12 text-center text-body-md text-fg-muted">没有符合条件的卡牌，请调整筛选。</p>}
        <ul className="divide-y divide-hairline-subtle">
          {filtered.slice(current * pageSize, (current + 1) * pageSize).map((card) => (
            <li key={card.cardNumber} className="flex flex-wrap items-center gap-3 p-4 transition-colors hover:bg-surface-2/60">
              <img src={getCardThumbnailUrl(card.imageUrl, card.cardNumber)} alt={card.name} loading="lazy"
                onError={(event) => handleThumbnailError(event, card.imageUrl, card.cardNumber)}
                className="aspect-card w-12 shrink-0 rounded-card bg-sunken object-contain" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Link href={`/cards/${encodeURIComponent(card.cardNumber)}`} target="_blank" rel="noopener noreferrer"
                    className="break-words text-body-md font-semibold text-fg hover:text-cobalt-ink">{card.name}</Link>
                  <span className="font-num text-caption text-fg-muted">{card.cardNumber}</span>
                </div>
                <p className="mt-1 text-body-sm text-fg-secondary">
                  {getAttributeDisplay(card.attribute, card.attributeName).name} · {formatCardType(card.cardType, card.isInstant)} · {card.cost} 费
                  {card.basePP != null && ` · PP ${card.basePP}`}
                  {card.baseDP != null && ` · DP ${card.baseDP}`}
                </p>
                {card.rulesText && (
                  <details className="mt-1 text-body-sm text-fg-secondary">
                    <summary className="cursor-pointer text-cobalt-ink">查看效果</summary>
                    <p className="mt-2 select-text whitespace-pre-line break-words">{card.rulesText}</p>
                  </details>
                )}
              </div>
              {!edgeDeployment && (
                <div className="flex w-full justify-end gap-2 sm:w-auto">
                  <Button variant="ghost" size="sm" onClick={() => setHistory(card)}><History className="h-4 w-4" /> 版本</Button>
                  <Button variant="secondary" size="sm" disabled={loading || Boolean(error)} onClick={() => setEditor({ card })}>
                    <Pencil className="h-4 w-4" /> 编辑
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="卡表翻页" className="flex flex-wrap items-center justify-center gap-3 border-t border-hairline-primary p-4">
            <Button variant="ghost" disabled={current === 0} onClick={() => move(current - 1)}><ChevronLeft className="h-4 w-4" /> 上一页</Button>
            <span className="font-num text-body-sm text-fg-secondary">{current + 1} / {pages}</span>
            <Button variant="ghost" disabled={current + 1 === pages} onClick={() => move(current + 1)}>下一页 <ChevronRight className="h-4 w-4" /></Button>
          </nav>
        )}
      </div>
      {editor && <Editor card={editor.card} onClose={closeEditor}
        onSaved={(message) => { setNotice(message); closeEditor(); void refresh(); }} />}
      {history && <HistoryDialog card={history} onClose={closeHistory} />}
    </AdminShell>
  );
}
