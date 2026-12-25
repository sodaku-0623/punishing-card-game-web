import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import {
  CARDS_BROWSER_STORAGE_KEY,
  DEFAULT_CARDS_BROWSER_STATE,
  areCardsBrowserStatesEqual,
  buildCardDetailUrl,
  buildCardsBrowserUrl,
  clearPendingCardsBrowserReturn,
  consumePendingCardsBrowserReturn,
  hasCardsBrowserQuery,
  isCardsRoutePath,
  normalizeCardsReturnQuery,
  parseCardsBrowserState,
  readCardsBrowserReturnSnapshot,
  sanitizeCardsBrowserState,
  saveCardsBrowserReturnSnapshot,
  serializeCardsBrowserState,
  type CardsBrowserState,
} from '@/lib/cards-browser-state';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function mockAuthModule() {
  vi.doMock('@/lib/auth-context', () => ({
    useAuth: () => ({
      user: null,
      token: null,
      isLoading: false,
      isAdmin: false,
      isLoggedIn: false,
      socketEpoch: 0,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
      updateNickname: vi.fn(),
      authFetch: vi.fn(),
    }),
  }));
}

describe('卡牌图鉴筛选、搜索与分页状态保持', () => {
  afterEach(() => {
    vi.doUnmock('next/navigation');
    vi.doUnmock('@/lib/auth-context');
    vi.doUnmock('@/lib/route-id');
    vi.resetModules();
  });

  describe('1. cards-browser-state URL 序列化与容错解析', () => {
    it('默认状态生成无冗余参数的 /cards 链接且可正确往返解析完整 12 项状态', () => {
      expect(serializeCardsBrowserState(DEFAULT_CARDS_BROWSER_STATE).toString()).toBe('');
      expect(buildCardsBrowserUrl(DEFAULT_CARDS_BROWSER_STATE)).toBe('/cards');
      expect(parseCardsBrowserState('')).toEqual(DEFAULT_CARDS_BROWSER_STATE);
      expect(parseCardsBrowserState(new URLSearchParams())).toEqual(DEFAULT_CARDS_BROWSER_STATE);

      const fullState: CardsBrowserState = {
        searchQuery: '露西亚 黎明',
        selectedPackage: 'BP01-命运交锋',
        selectedRarity: 'SR',
        selectedVariant: 'SR★★',
        selectedKind: '升变角色牌',
        selectedAttr: '火',
        selectedCost: '0',
        sortBy: 'PP_DESC',
        viewMode: 'TABLE',
        filtersOpen: false,
        currentPage: 3,
        pageSize: 0,
      };

      const serialized = serializeCardsBrowserState(fullState);
      expect(serialized.get('filters')).toBe('0');
      expect(serialized.get('size')).toBe('0');
      expect(serialized.get('page')).toBe('3');

      const queryString = serialized.toString();
      expect(parseCardsBrowserState(serialized)).toEqual(fullState);
      expect(parseCardsBrowserState(`?${queryString}`)).toEqual(fullState);
      expect(areCardsBrowserStatesEqual(parseCardsBrowserState(queryString), fullState)).toBe(true);
    });

    it('非法查询参数、空 size 与恶意 from 参数均安全净化且不发生开放重定向', () => {
      const messyParams = new URLSearchParams(
        'q=ST01&pkg=INVALID_PKG&rarity=SSR&variant=XXX&kind=BAD&attr=WATER&cost=99&sort=HACK&view=LIST&filters=weird&size=&page=0',
      );
      const parsed = parseCardsBrowserState(messyParams);
      expect(parsed).toEqual({
        ...DEFAULT_CARDS_BROWSER_STATE,
        searchQuery: 'ST01',
      });
      // 空字符串 size 不得被 Number('') 误解析为 0（全部）
      expect(parsed.pageSize).toBe(48);
      expect(parsed.currentPage).toBe(1);

      expect(parseCardsBrowserState('page=-5&size=12')).toEqual(DEFAULT_CARDS_BROWSER_STATE);
      expect(normalizeCardsReturnQuery('https://evil.example.com/phish')).toBe('');
      expect(normalizeCardsReturnQuery('//evil.example.com')).toBe('');
      expect(normalizeCardsReturnQuery('javascript:alert(1)')).toBe('');
      expect(normalizeCardsReturnQuery('?q=ST01&page=2&redirect=//evil.com&pkg=BAD')).toBe(
        'q=ST01&page=2',
      );

      expect(hasCardsBrowserQuery(new URLSearchParams('utm_source=test'))).toBe(false);
      expect(hasCardsBrowserQuery(new URLSearchParams('page=2'))).toBe(true);

      expect(isCardsRoutePath('/cards')).toBe(true);
      expect(isCardsRoutePath('/cards/ST01-001')).toBe(true);
      expect(isCardsRoutePath('/cards-other')).toBe(false);
      expect(isCardsRoutePath('/decks')).toBe(false);

      expect(
        sanitizeCardsBrowserState({
          searchQuery: 123 as unknown as string,
          currentPage: 0,
          pageSize: 999 as unknown as 48,
        }),
      ).toEqual(DEFAULT_CARDS_BROWSER_STATE);
    });

    it('buildCardDetailUrl 正确拼接 variant 与规范化后的 from 参数', () => {
      expect(buildCardDetailUrl('ST01-001')).toBe('/cards/ST01-001');
      expect(
        buildCardDetailUrl('BP01-001', {
          variantKey: 'BP01-SR_BP01-001SR★',
          returnQuery: 'q=露西亚&pkg=BP01-命运交锋&page=2',
        }),
      ).toBe(
        '/cards/BP01-001?variant=BP01-SR_BP01-001SR%E2%98%85&from=q%3D%25E9%259C%25B2%25E8%25A5%25BF%25E4%25BA%259A%26pkg%3DBP01-%25E5%2591%25BD%25E8%25BF%2590%25E4%25BA%25A4%25E9%2594%258B%26page%3D2',
      );
      expect(
        buildCardDetailUrl('ST01-001', {
          variantKey: 'ST01-001',
          returnQuery: 'https://evil.example.com',
        }),
      ).toBe('/cards/ST01-001?variant=ST01-001');
    });

    it('sessionStorage 快照支持保存、读取、一次性消费、清除与损坏 JSON 容错', () => {
      const storage = createMemoryStorage();
      const targetState: CardsBrowserState = {
        ...DEFAULT_CARDS_BROWSER_STATE,
        searchQuery: '露娜',
        selectedAttr: '暗',
        currentPage: 2,
        pageSize: 24,
      };

      saveCardsBrowserReturnSnapshot(targetState, 412.6, storage);
      const peeked = readCardsBrowserReturnSnapshot(storage);
      expect(peeked).not.toBeNull();
      expect(peeked?.state).toEqual(targetState);
      expect(peeked?.scrollY).toBe(413);
      expect(peeked?.pendingDetailReturn).toBe(true);

      const consumed = consumePendingCardsBrowserReturn(storage);
      expect(consumed?.state).toEqual(targetState);
      expect(consumed?.scrollY).toBe(413);
      // 一次性消费后再次读取/消费应返回 null
      expect(readCardsBrowserReturnSnapshot(storage)).toBeNull();
      expect(consumePendingCardsBrowserReturn(storage)).toBeNull();

      // pendingDetailReturn 为 false 时不被消费
      storage.setItem(
        CARDS_BROWSER_STORAGE_KEY,
        JSON.stringify({ state: targetState, scrollY: 100, pendingDetailReturn: false, savedAt: 1 }),
      );
      expect(consumePendingCardsBrowserReturn(storage)).toBeNull();
      clearPendingCardsBrowserReturn(storage);
      expect(storage.getItem(CARDS_BROWSER_STORAGE_KEY)).toBeNull();

      // 损坏 JSON 安全返回 null
      storage.setItem(CARDS_BROWSER_STORAGE_KEY, '{bad-json');
      expect(readCardsBrowserReturnSnapshot(storage)).toBeNull();
    });
  });

  describe('2. CardsBrowserPage 与 CardDetailClient SSR 状态透传与恢复渲染', () => {
    it('CardsBrowserPage 根据 URL 查询参数恢复搜索词、筛选、视图、折叠与第 2 页并把状态写入详情链接', async () => {
      vi.resetModules();
      const query = 'q=露西亚&view=TABLE&filters=0&size=24&page=2';
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/cards',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
        useSearchParams: () => new URLSearchParams(query),
      }));
      mockAuthModule();

      const { default: CardsBrowserPage } = await import('@/app/cards/page');
      const html = renderToString(React.createElement(CardsBrowserPage, {
        searchParams: { q: '露西亚', view: 'TABLE', filters: '0', size: '24', page: '2' },
      })).replace(/<!-- -->/g, '');

      expect(html).toContain('value="露西亚"');
      expect(html).toContain('重置筛选 (1)');
      expect(html).toContain('展开筛选');
      expect(html).not.toContain('PACKAGE // 卡包与预组');
      expect(html).toContain('<table');
      expect(html).toContain('显示 <strong class="text-fg">25-');
      expect(html).toContain('>PAGE</span><span class="font-semibold text-cobalt-ink">02</span>');
      expect(html).toContain('border-cobalt bg-cobalt text-fg-on-accent font-semibold shadow-xs">2</button>');
      expect(html).toContain('from=q%3D%25E9%259C%25B2%25E8%25A5%25BF%25E4%25BA%259A');
      expect(html).toContain('page%3D2');

      // 网格视图下卡片链接同样携带 from 参数与筛选命中结果
      vi.resetModules();
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/cards',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
        useSearchParams: () => new URLSearchParams('pkg=BP01-命运交锋&attr=火&page=2&size=24'),
      }));
      mockAuthModule();
      const { default: GridCardsPage } = await import('@/app/cards/page');
      const gridHtml = renderToString(React.createElement(GridCardsPage, {
        searchParams: { pkg: 'BP01-命运交锋', attr: '火', page: '2', size: '24' },
      })).replace(/<!-- -->/g, '');
      expect(gridHtml).not.toContain('<table');
      expect(gridHtml).toContain('from=pkg%3DBP01-');
      expect(gridHtml).toContain('page%3D2');
    });

    it('CardDetailClient 返回链接、前后切换与关联形态链接均保留并透传合法 from 状态', async () => {
      vi.resetModules();
      const fromQuery = 'q=露西亚&pkg=BP01-命运交锋&page=2';
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/cards/BP01-002',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
        useSearchParams: () => new URLSearchParams({ from: fromQuery }),
      }));
      vi.doMock('@/lib/route-id', () => ({
        useRouteId: () => 'BP01-002',
      }));
      mockAuthModule();

      const { default: CardDetailClient } = await import('@/app/cards/[id]/CardDetailClient');
      const html = renderToString(React.createElement(CardDetailClient, {
        initialFromQuery: fromQuery,
      })).replace(/<!-- -->/g, '');

      const expectedBackHref =
        'href="/cards?q=%E9%9C%B2%E8%A5%BF%E4%BA%9A&amp;pkg=BP01-%E5%91%BD%E8%BF%90%E4%BA%A4%E9%94%8B&amp;page=2"';
      expect(html).toContain(expectedBackHref);
      expect(html).toContain('返回卡牌图鉴');
      // 前后切换卡片链接与关联形态链接保持 from 参数
      expect(html).toContain('/cards/BP01-001?from=');
      expect(html).toContain('/cards/BP01-003?from=');
      const relatedIdx = html.indexOf('RELATED FORMS');
      expect(relatedIdx).toBeGreaterThan(-1);
      expect(html.slice(relatedIdx)).toContain('?from=');
    });

    it('CardDetailClient 卡牌未检出时返回总览也保留 from，且恶意 from 回退为 /cards', async () => {
      vi.resetModules();
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/cards/MISSING-999',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
        useSearchParams: () => new URLSearchParams({ from: 'pkg=ST01-灰鸦小队预组&page=2' }),
      }));
      vi.doMock('@/lib/route-id', () => ({
        useRouteId: () => 'MISSING-999',
      }));
      mockAuthModule();

      const { default: CardDetailClient } = await import('@/app/cards/[id]/CardDetailClient');
      const missingHtml = renderToString(React.createElement(CardDetailClient, {
        initialFromQuery: 'pkg=ST01-灰鸦小队预组&page=2',
      })).replace(/<!-- -->/g, '');
      expect(missingHtml).toContain('卡牌档案未检出');
      expect(missingHtml).toContain(
        'href="/cards?pkg=ST01-%E7%81%B0%E9%B8%A6%E5%B0%8F%E9%98%9F%E9%A2%84%E7%BB%84&amp;page=2"',
      );

      // 恶意 from 必须被净化回退为 /cards
      vi.resetModules();
      vi.doMock('next/navigation', () => ({
        usePathname: () => '/cards/ST01-001',
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
        useSearchParams: () => new URLSearchParams({ from: 'https://evil.example.com' }),
      }));
      vi.doMock('@/lib/route-id', () => ({
        useRouteId: () => 'ST01-001',
      }));
      mockAuthModule();

      const { default: SafeCardDetailClient } = await import('@/app/cards/[id]/CardDetailClient');
      const safeHtml = renderToString(React.createElement(SafeCardDetailClient, {
        initialFromQuery: 'https://evil.example.com',
      })).replace(/<!-- -->/g, '');
      expect(safeHtml).toContain('href="/cards"');
      expect(safeHtml).not.toContain('evil.example.com');
    });
  });
});
