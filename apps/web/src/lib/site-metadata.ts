import type { Metadata } from 'next';
import type { CardData } from '@/lib/cards-data';
import { formatCardType, getAttributeDisplay } from '@/lib/cards-data';
import { getCardFullImageUrl } from '@/lib/card-image';

export const site = 'https://zhanshuangtcg.ikemiyasouta.site';
export const siteName = '星轨竞技场';

// 复用仓库已有的主视觉图作为社交分享封面 (2560×1440)
const OG_IMAGE = '/official-arena-hd.jpg';
const OG_IMAGE_WIDTH = 2560;
const OG_IMAGE_HEIGHT = 1440;
const OG_IMAGE_ALT = '战双帕弥什卡牌对战场地';

export const pages = {
  '/': ['战双帕弥什卡牌对战（战双TCG）', '星轨竞技场是《战双帕弥什卡牌对战》（战双TCG）的玩家社区。在这里查战双卡牌图鉴、学习规则、构筑卡组，邀请好友在线对战，赛后逐步回看每个回合。'],
  '/guide': ['新手指南', '战双卡牌怎么玩？跟着战双TCG新手指南，从组牌、开局调度到攻击与阻挡，逐步学会信号球三消、伤害结算和胜负判定。'],
  '/cards': ['卡牌图鉴', '在战双卡牌图鉴中按卡名、卡号、特征或效果查卡。查看《战双帕弥什卡牌对战》的卡面和技能说明，为你的卡组挑选角色与装备。'],
  '/decks': ['卡组库', '战双TCG怎么组卡？浏览战双卡牌预组，查看每套牌的卡表和用牌数量，或从零开始构筑自己的卡组，和好友实战试牌。'],
  '/rooms': ['对战大厅', '和好友在线玩战双TCG。进入《战双帕弥什卡牌对战》对战大厅，创建双人房间或输入房间号加入，选好卡组后开始对战。'],
};

export const DEFAULT_OG_IMAGE = {
  url: new URL(OG_IMAGE, site).href,
  width: OG_IMAGE_WIDTH,
  height: OG_IMAGE_HEIGHT,
  alt: OG_IMAGE_ALT,
};

// 子页标题带上用户搜索词（战双卡牌 / 战双TCG / 卡牌图鉴），首页仍用 pages 里的主关键词标题
const pageTitles: Partial<Record<keyof typeof pages, string>> = {
  '/guide': '战双卡牌新手指南：规则、组牌与对战流程丨' + siteName,
  '/cards': '战双帕弥什卡牌图鉴：490 张官方卡牌效果查询丨' + siteName,
  '/decks': '战双TCG卡组库：官方预组与卡组构筑校验丨' + siteName,
  '/rooms': '战双帕弥什卡牌对战大厅：在线联机对战丨' + siteName,
};

export function pageMetadata(path: keyof typeof pages): Metadata {
  const [heading, description] = pages[path];
  const title = pageTitles[path] ?? heading + '丨' + siteName;
  const url = new URL(path, site).href;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, siteName, locale: 'zh_CN', type: 'website',
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: { card: 'summary_large_image', title, description, images: [DEFAULT_OG_IMAGE.url] },
  };
}

function truncate(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? clean.slice(0, maxLength - 1) + '…' : clean;
}

/** 卡牌详情页的独立标题、摘要、canonical 与分享图，供长尾搜索按卡名和卡号命中 */
export function cardPageMetadata(card: CardData): Metadata {
  const attr = getAttributeDisplay(card.attribute, card.attributeName);
  const type = formatCardType(card.cardType, card.isInstant);
  const stats = card.basePP !== undefined || card.baseDP !== undefined
    ? `，基础 PP ${card.basePP ?? 0} / DP ${card.baseDP ?? 0}`
    : '';
  const description = truncate(
    `${card.cardNumber}「${card.name}」是《战双帕弥什卡牌对战》的${attr.fullName}${type}，费用 ${card.cost}${stats}。${card.rulesText}`,
    150,
  );
  const title = `${card.name}（${card.cardNumber}）卡牌效果丨${siteName}`;
  const url = new URL(`/cards/${encodeURIComponent(card.cardNumber)}`, site).href;
  const image = new URL(getCardFullImageUrl(card.imageUrl, card.cardNumber), site).href;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, siteName, locale: 'zh_CN', type: 'article',
      images: [{ url: image, alt: `${card.name} 卡牌` }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}
