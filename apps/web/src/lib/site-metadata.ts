import type { Metadata } from 'next';

export const site = 'https://zhanshuangtcg.ikemiyasouta.site';

export const pages = {
  '/': ['战双帕弥什·卡牌对战', '星轨竞技场是《战双帕弥什卡牌对战》（战双TCG）的玩家社区。在这里查战双卡牌图鉴、学习规则、构筑卡组，邀请好友在线对战，赛后逐步回看每个回合。'],
  '/guide': ['新手指南', '战双卡牌怎么玩？跟着战双TCG新手指南，从组牌、开局调度到攻击与阻挡，逐步学会信号球三消、伤害结算和胜负判定。'],
  '/cards': ['卡牌图鉴', '在战双卡牌图鉴中按卡名、卡号、特征或效果查卡。查看《战双帕弥什卡牌对战》的卡面和技能说明，为你的卡组挑选角色与装备。'],
  '/decks': ['卡组库', '战双TCG怎么组卡？浏览战双卡牌预组，查看每套牌的卡表和用牌数量，或从零开始构筑自己的卡组，和好友实战试牌。'],
  '/rooms': ['对战大厅', '和好友在线玩战双TCG。进入《战双帕弥什卡牌对战》对战大厅，创建双人房间或输入房间号加入，选好卡组后开始对战。'],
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
