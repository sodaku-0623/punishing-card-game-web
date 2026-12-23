import type { Metadata } from 'next';

export const site = 'https://zhanshuangtcg.ikemiyasouta.site';

export const pages = {
  '/': ['战双帕弥什·卡牌对战', '星轨竞技场是《战双帕弥什 卡牌对战》玩家社区。查卡牌图鉴、学习规则、构筑卡组，邀请好友在线对战，赛后逐步回放。'],
  '/guide': ['新手指南', '从胜负条件和开局调度学起，了解牌组构筑、回合流程、战斗结算、信号球三消和常用关键词。'],
  '/cards': ['卡牌图鉴', '浏览战双卡牌图鉴，按卡名或编号查找卡牌，查看卡面和技能效果，为构筑卡组挑选合适的牌。'],
  '/decks': ['卡组库', '查看战双卡牌预组，了解每套牌的组成，选择预组或创建自己的卡组，准备在线对战。'],
  '/rooms': ['对战大厅', '和朋友在线玩战双 TCG。创建双人对战房间，或输入房间号加入好友的对局。'],
};

export function pageMetadata(path: keyof typeof pages): Metadata {
  const [heading, description] = pages[path];
  const title = heading + '丨星轨竞技场';
  const url = new URL(path, site).href;
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: '星轨竞技场', locale: 'zh_CN', type: 'website' },
  };
}
