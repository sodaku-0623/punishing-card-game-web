/**
 * 卡牌图鉴页面的筛选、检索、视图与分页状态管理工具。
 *
 * 采用「URL 查询参数同步（主源） + sessionStorage 一次性快照（兜底与滚动位置恢复）」双层机制，
 * 保证玩家进入卡牌详情再返回图鉴（含点击返回链接、浏览器后退、顶栏导航或新标签页打开详情后返回）时，
 * 完整恢复离开前的搜索词、筛选标签、排序、视图模式、筛选面板折叠状态、页数与滚动位置。
 */

export const PACKAGE_OPTIONS = [
  { id: 'ALL', label: '全部卡包' },
  { id: 'BP01-命运交锋', label: 'BP01-命运交锋' },
  { id: 'BP02-星海时溯', label: 'BP02-星海时溯' },
  { id: 'BP03-誓焰破晓', label: 'BP03-誓焰破晓' },
  { id: 'BP04-终焉月冕', label: 'BP04-终焉月冕' },
  { id: 'PR-推广卡', label: 'PR-推广卡' },
  { id: 'ST01-灰鸦小队预组', label: 'ST01-灰鸦小队预组' },
  { id: 'ST02-升格者小队预组', label: 'ST02-升格者小队预组' },
  { id: 'ST03-三头犬小队预组', label: 'ST03-三头犬小队预组' },
  { id: 'ST04-突击鹰小队预组', label: 'ST04-突击鹰小队预组' },
  { id: 'ST05-比安卡·晖暮预组', label: 'ST05-比安卡·晖暮预组' },
  { id: 'ST06-亚里沙·回音预组', label: 'ST06-亚里沙·回音预组' },
] as const;

export const RARITY_OPTIONS = ['ALL', 'C', 'R', 'SR', 'PR', 'ST', 'U'] as const;
export const VARIANT_OPTIONS = ['ALL', 'C★', 'R★', 'R★★', 'SR★', 'SR★★', 'SR★★★'] as const;

export const KIND_OPTIONS = [
  { id: 'ALL', label: '全部种类' },
  { id: '角色牌', label: '角色牌' },
  { id: '升变角色牌', label: '升变角色牌' },
  { id: '战术牌', label: '战术牌' },
  { id: '普通战术牌', label: '普通战术牌' },
  { id: '瞬时战术牌', label: '瞬时战术牌' },
  { id: '道具牌', label: '道具牌' },
  { id: '装备牌', label: '装备牌' },
  { id: '辅助机牌', label: '辅助机牌' },
  { id: '普通', label: '普通' },
  { id: '装备', label: '装备' },
  { id: '辅助机', label: '辅助机' },
  { id: '协战', label: '协战' },
] as const;

export const ATTR_OPTIONS = [
  { id: 'ALL', label: '全部' },
  { id: '火', label: '火' },
  { id: '冰', label: '冰' },
  { id: '雷', label: '雷' },
  { id: '暗', label: '暗' },
  { id: '物理', label: '物理' },
  { id: '空', label: '空' },
  { id: '无', label: '无' },
] as const;

export const COST_OPTIONS = ['ALL', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;

export const SORT_OPTIONS = [
  'NUMBER_ASC',
  'NUMBER_DESC',
  'COST_ASC',
  'COST_DESC',
  'PP_DESC',
  'DP_DESC',
] as const;

export const VIEW_MODE_OPTIONS = ['GRID', 'TABLE'] as const;
export const PAGE_SIZE_OPTIONS = [24, 48, 96, 0] as const;

export type CardsSortBy = (typeof SORT_OPTIONS)[number];
export type CardsViewMode = (typeof VIEW_MODE_OPTIONS)[number];
export type CardsPageSize = (typeof PAGE_SIZE_OPTIONS)[number];

export interface CardsBrowserState {
  searchQuery: string;
  selectedPackage: string;
  selectedRarity: string;
  selectedVariant: string;
  selectedKind: string;
  selectedAttr: string;
  selectedCost: string;
  sortBy: CardsSortBy;
  viewMode: CardsViewMode;
  filtersOpen: boolean;
  currentPage: number;
  pageSize: CardsPageSize;
}

export interface CardsBrowserSnapshot {
  state: CardsBrowserState;
  scrollY: number;
  pendingDetailReturn: boolean;
  savedAt: number;
}

export const DEFAULT_CARDS_BROWSER_STATE: CardsBrowserState = {
  searchQuery: '',
  selectedPackage: 'ALL',
  selectedRarity: 'ALL',
  selectedVariant: 'ALL',
  selectedKind: 'ALL',
  selectedAttr: 'ALL',
  selectedCost: 'ALL',
  sortBy: 'NUMBER_ASC',
  viewMode: 'GRID',
  filtersOpen: true,
  currentPage: 1,
  pageSize: 48,
};

export const CARDS_BROWSER_STORAGE_KEY = 'zs_cards_browser_state_v1';

const CARDS_BROWSER_QUERY_KEYS = [
  'q',
  'pkg',
  'rarity',
  'variant',
  'kind',
  'attr',
  'cost',
  'sort',
  'view',
  'filters',
  'size',
  'page',
] as const;

const PACKAGE_ID_SET = new Set<string>(PACKAGE_OPTIONS.map((o) => o.id));
const RARITY_SET = new Set<string>(RARITY_OPTIONS);
const VARIANT_SET = new Set<string>(VARIANT_OPTIONS);
const KIND_ID_SET = new Set<string>(KIND_OPTIONS.map((o) => o.id));
const ATTR_ID_SET = new Set<string>(ATTR_OPTIONS.map((o) => o.id));
const COST_SET = new Set<string>(COST_OPTIONS);
const SORT_SET = new Set<string>(SORT_OPTIONS);
const VIEW_MODE_SET = new Set<string>(VIEW_MODE_OPTIONS);
const PAGE_SIZE_SET = new Set<number>(PAGE_SIZE_OPTIONS);

type SearchParamsLike = Pick<URLSearchParams, 'get'> | string | null | undefined;

function toSearchParams(input: SearchParamsLike): URLSearchParams | null {
  if (!input) return null;
  if (typeof input === 'string') {
    const trimmed = input.startsWith('?') ? input.slice(1) : input;
    return trimmed ? new URLSearchParams(trimmed) : null;
  }
  return input as URLSearchParams;
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
}

function parsePageSize(raw: string | null): CardsPageSize | undefined {
  // 0 表示「全部」，必须严格匹配数字字符串，避免空串被 Number('') 解析为 0
  if (raw === null || !/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return PAGE_SIZE_SET.has(n) ? (n as CardsPageSize) : undefined;
}

/**
 * 对部分图鉴状态进行白名单校验，非法或越界值安全回退到默认配置。
 */
export function sanitizeCardsBrowserState(
  partial?: Partial<CardsBrowserState> | null,
): CardsBrowserState {
  if (!partial || typeof partial !== 'object') {
    return { ...DEFAULT_CARDS_BROWSER_STATE };
  }

  return {
    searchQuery:
      typeof partial.searchQuery === 'string'
        ? partial.searchQuery
        : DEFAULT_CARDS_BROWSER_STATE.searchQuery,
    selectedPackage:
      typeof partial.selectedPackage === 'string' && PACKAGE_ID_SET.has(partial.selectedPackage)
        ? partial.selectedPackage
        : DEFAULT_CARDS_BROWSER_STATE.selectedPackage,
    selectedRarity:
      typeof partial.selectedRarity === 'string' && RARITY_SET.has(partial.selectedRarity)
        ? partial.selectedRarity
        : DEFAULT_CARDS_BROWSER_STATE.selectedRarity,
    selectedVariant:
      typeof partial.selectedVariant === 'string' && VARIANT_SET.has(partial.selectedVariant)
        ? partial.selectedVariant
        : DEFAULT_CARDS_BROWSER_STATE.selectedVariant,
    selectedKind:
      typeof partial.selectedKind === 'string' && KIND_ID_SET.has(partial.selectedKind)
        ? partial.selectedKind
        : DEFAULT_CARDS_BROWSER_STATE.selectedKind,
    selectedAttr:
      typeof partial.selectedAttr === 'string' && ATTR_ID_SET.has(partial.selectedAttr)
        ? partial.selectedAttr
        : DEFAULT_CARDS_BROWSER_STATE.selectedAttr,
    selectedCost:
      typeof partial.selectedCost === 'string' && COST_SET.has(partial.selectedCost)
        ? partial.selectedCost
        : DEFAULT_CARDS_BROWSER_STATE.selectedCost,
    sortBy:
      typeof partial.sortBy === 'string' && SORT_SET.has(partial.sortBy)
        ? (partial.sortBy as CardsSortBy)
        : DEFAULT_CARDS_BROWSER_STATE.sortBy,
    viewMode:
      typeof partial.viewMode === 'string' && VIEW_MODE_SET.has(partial.viewMode)
        ? (partial.viewMode as CardsViewMode)
        : DEFAULT_CARDS_BROWSER_STATE.viewMode,
    filtersOpen:
      typeof partial.filtersOpen === 'boolean'
        ? partial.filtersOpen
        : DEFAULT_CARDS_BROWSER_STATE.filtersOpen,
    currentPage:
      typeof partial.currentPage === 'number' &&
      Number.isInteger(partial.currentPage) &&
      partial.currentPage >= 1
        ? partial.currentPage
        : DEFAULT_CARDS_BROWSER_STATE.currentPage,
    pageSize:
      typeof partial.pageSize === 'number' && PAGE_SIZE_SET.has(partial.pageSize)
        ? (partial.pageSize as CardsPageSize)
        : DEFAULT_CARDS_BROWSER_STATE.pageSize,
  };
}

/**
 * 从 URL 查询参数或查询字符串解析卡牌图鉴状态。
 */
export function parseCardsBrowserState(input: SearchParamsLike): CardsBrowserState {
  const params = toSearchParams(input);
  if (!params) {
    return { ...DEFAULT_CARDS_BROWSER_STATE };
  }

  const rawFilters = params.get('filters');
  let filtersOpen = DEFAULT_CARDS_BROWSER_STATE.filtersOpen;
  if (rawFilters === '0' || rawFilters === 'false') {
    filtersOpen = false;
  } else if (rawFilters === '1' || rawFilters === 'true') {
    filtersOpen = true;
  }

  return sanitizeCardsBrowserState({
    searchQuery: params.get('q') ?? undefined,
    selectedPackage: params.get('pkg') ?? undefined,
    selectedRarity: params.get('rarity') ?? undefined,
    selectedVariant: params.get('variant') ?? undefined,
    selectedKind: params.get('kind') ?? undefined,
    selectedAttr: params.get('attr') ?? undefined,
    selectedCost: params.get('cost') ?? undefined,
    sortBy: (params.get('sort') ?? undefined) as CardsSortBy | undefined,
    viewMode: (params.get('view') ?? undefined) as CardsViewMode | undefined,
    filtersOpen,
    currentPage: parsePositiveInt(params.get('page')),
    pageSize: parsePageSize(params.get('size')),
  });
}

/**
 * 将图鉴状态序列化为只包含非默认项的 URLSearchParams，保持默认 /cards 地址简洁。
 */
export function serializeCardsBrowserState(state: CardsBrowserState): URLSearchParams {
  const safe = sanitizeCardsBrowserState(state);
  const params = new URLSearchParams();

  if (safe.searchQuery.trim()) {
    params.set('q', safe.searchQuery);
  }
  if (safe.selectedPackage !== DEFAULT_CARDS_BROWSER_STATE.selectedPackage) {
    params.set('pkg', safe.selectedPackage);
  }
  if (safe.selectedRarity !== DEFAULT_CARDS_BROWSER_STATE.selectedRarity) {
    params.set('rarity', safe.selectedRarity);
  }
  if (safe.selectedVariant !== DEFAULT_CARDS_BROWSER_STATE.selectedVariant) {
    params.set('variant', safe.selectedVariant);
  }
  if (safe.selectedKind !== DEFAULT_CARDS_BROWSER_STATE.selectedKind) {
    params.set('kind', safe.selectedKind);
  }
  if (safe.selectedAttr !== DEFAULT_CARDS_BROWSER_STATE.selectedAttr) {
    params.set('attr', safe.selectedAttr);
  }
  if (safe.selectedCost !== DEFAULT_CARDS_BROWSER_STATE.selectedCost) {
    params.set('cost', safe.selectedCost);
  }
  if (safe.sortBy !== DEFAULT_CARDS_BROWSER_STATE.sortBy) {
    params.set('sort', safe.sortBy);
  }
  if (safe.viewMode !== DEFAULT_CARDS_BROWSER_STATE.viewMode) {
    params.set('view', safe.viewMode);
  }
  if (safe.filtersOpen !== DEFAULT_CARDS_BROWSER_STATE.filtersOpen) {
    params.set('filters', '0');
  }
  if (safe.pageSize !== DEFAULT_CARDS_BROWSER_STATE.pageSize) {
    params.set('size', String(safe.pageSize));
  }
  if (safe.currentPage !== DEFAULT_CARDS_BROWSER_STATE.currentPage) {
    params.set('page', String(safe.currentPage));
  }

  return params;
}

/**
 * 判断查询参数中是否包含任一已识别的图鉴状态键。
 */
export function hasCardsBrowserQuery(input: SearchParamsLike): boolean {
  const params = toSearchParams(input);
  if (!params) return false;
  return CARDS_BROWSER_QUERY_KEYS.some((key) => params.get(key) !== null);
}

/**
 * 逐字段比较两个图鉴状态是否一致。
 */
export function areCardsBrowserStatesEqual(
  a: CardsBrowserState,
  b: CardsBrowserState,
): boolean {
  return (
    a.searchQuery === b.searchQuery &&
    a.selectedPackage === b.selectedPackage &&
    a.selectedRarity === b.selectedRarity &&
    a.selectedVariant === b.selectedVariant &&
    a.selectedKind === b.selectedKind &&
    a.selectedAttr === b.selectedAttr &&
    a.selectedCost === b.selectedCost &&
    a.sortBy === b.sortBy &&
    a.viewMode === b.viewMode &&
    a.filtersOpen === b.filtersOpen &&
    a.currentPage === b.currentPage &&
    a.pageSize === b.pageSize
  );
}

/**
 * 构造图鉴页面 URL（'/cards' 或 '/cards?...'）。
 */
export function buildCardsBrowserUrl(state: CardsBrowserState): string {
  const query = serializeCardsBrowserState(state).toString();
  return query ? `/cards?${query}` : '/cards';
}

/**
 * 规范化详情页中的 `from` 返回参数：先按白名单解析再重序列化，杜绝开放重定向与非法参数。
 */
export function normalizeCardsReturnQuery(rawFrom: string | null | undefined): string {
  if (!rawFrom) return '';
  return serializeCardsBrowserState(parseCardsBrowserState(rawFrom)).toString();
}

/**
 * 构造卡牌详情页链接，按需携带 `variant` 与规范化后的 `from` 返回参数。
 */
export function buildCardDetailUrl(
  cardNumber: string,
  options?: { variantKey?: string; returnQuery?: string },
): string {
  const basePath = `/cards/${encodeURIComponent(cardNumber)}`;
  const params = new URLSearchParams();
  if (options?.variantKey) {
    params.set('variant', options.variantKey);
  }
  const normalizedReturn = normalizeCardsReturnQuery(options?.returnQuery);
  if (normalizedReturn) {
    params.set('from', normalizedReturn);
  }
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/**
 * 判断路径是否位于卡牌图鉴或其详情页路由下。
 */
export function isCardsRoutePath(pathname: string): boolean {
  return pathname === '/cards' || pathname.startsWith('/cards/');
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * 保存离开图鉴进入详情页前的状态与滚动位置（用于浏览器直接回退/顶栏返回等兜底）。
 */
export function saveCardsBrowserReturnSnapshot(
  state: CardsBrowserState,
  scrollY = 0,
  storage?: Storage,
): void {
  const target = resolveStorage(storage);
  if (!target) return;

  const safeScrollY =
    typeof scrollY === 'number' && Number.isFinite(scrollY) && scrollY > 0
      ? Math.round(scrollY)
      : 0;
  const payload: CardsBrowserSnapshot = {
    state: sanitizeCardsBrowserState(state),
    scrollY: safeScrollY,
    pendingDetailReturn: true,
    savedAt: Date.now(),
  };

  try {
    target.setItem(CARDS_BROWSER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 忽略无痕模式或存储配额异常
  }
}

/**
 * 读取当前暂存的图鉴快照；数据缺失或损坏时返回 null。
 */
export function readCardsBrowserReturnSnapshot(
  storage?: Storage,
): CardsBrowserSnapshot | null {
  const target = resolveStorage(storage);
  if (!target) return null;

  try {
    const raw = target.getItem(CARDS_BROWSER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CardsBrowserSnapshot> | null;
    if (!parsed || typeof parsed !== 'object' || !parsed.state || typeof parsed.state !== 'object') {
      return null;
    }

    const scrollY =
      typeof parsed.scrollY === 'number' && Number.isFinite(parsed.scrollY) && parsed.scrollY > 0
        ? Math.round(parsed.scrollY)
        : 0;
    const savedAt =
      typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
        ? parsed.savedAt
        : 0;

    return {
      state: sanitizeCardsBrowserState(parsed.state),
      scrollY,
      pendingDetailReturn: parsed.pendingDetailReturn === true,
      savedAt,
    };
  } catch {
    return null;
  }
}

/**
 * 一次性消费从详情页返回的待恢复快照（仅当 pendingDetailReturn 为 true 时返回并清除）。
 */
export function consumePendingCardsBrowserReturn(
  storage?: Storage,
): CardsBrowserSnapshot | null {
  const target = resolveStorage(storage);
  if (!target) return null;

  const snapshot = readCardsBrowserReturnSnapshot(target);
  if (!snapshot || !snapshot.pendingDetailReturn) {
    return null;
  }

  try {
    target.removeItem(CARDS_BROWSER_STORAGE_KEY);
  } catch {
    // 忽略存储异常
  }
  return snapshot;
}

/**
 * 清除暂存的图鉴返回快照。
 */
export function clearPendingCardsBrowserReturn(storage?: Storage): void {
  const target = resolveStorage(storage);
  if (!target) return;

  try {
    target.removeItem(CARDS_BROWSER_STORAGE_KEY);
  } catch {
    // 忽略存储异常
  }
}
