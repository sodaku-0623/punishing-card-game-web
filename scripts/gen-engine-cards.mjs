import fs from 'node:fs';
import path from 'node:path';

// 读取 official-cards.ts
const officialCardsPath = path.resolve('packages/database/src/seed/official-cards.ts');
const targetPath = path.resolve('packages/game-engine/src/database/official-cards-data.ts');

const content = fs.readFileSync(officialCardsPath, 'utf8');

// 提取 OFFICIAL_SEED_CARDS 数组部分
const startIdx = content.indexOf('export const OFFICIAL_SEED_CARDS: CardCreateInput[] = [');
if (startIdx === -1) {
  console.error('Cannot find OFFICIAL_SEED_CARDS in', officialCardsPath);
  process.exit(1);
}

// 转换规则：
// CardTypeEnum.ROLE -> CardType.ROLE
// ElementAttributeEnum.FIRE -> ElementAttribute.FIRE
// SignalOrbTypeEnum.RED -> SignalOrbType.RED
// 加入 id 字段 (如果无 id，则使用 c-${cardNumber.toLowerCase()})
// 加入 abilities: []
// 为升变卡配置 ascensionConfig
let converted = content.substring(startIdx + 'export const OFFICIAL_SEED_CARDS: CardCreateInput[] = ['.length);
// 替换枚举名
converted = converted.replace(/CardTypeEnum\./g, 'CardType.');
converted = converted.replace(/ElementAttributeEnum\./g, 'ElementAttribute.');
converted = converted.replace(/SignalOrbTypeEnum\./g, 'SignalOrbType.');

// 写入输出文件
const outputContent = `import { CardVersionData, CardType, ElementAttribute, SignalOrbType } from '@zhanshuang/shared';
import { parseAscensionConfig } from './ascension-parser.js';
import { parseAssistConfig } from './assist-parser.js';

export { parseAscensionConfig, parseAssistConfig };

const RAW_OFFICIAL_CARDS: any[] = [${converted}

function toUrlSafeCardId(cardNumber: string): string {
  return \`c-\${cardNumber
    .replace(/【冠军】/g, '-champion')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')}\`;
}

export const OFFICIAL_CARDS_DATA: CardVersionData[] = RAW_OFFICIAL_CARDS.map((c) => ({
  id: c.id || toUrlSafeCardId(c.cardNumber),
  cardNumber: c.cardNumber,
  name: c.name,
  cardType: c.cardType,
  attribute: c.attribute,
  cost: c.cost,
  basePP: c.basePP ?? undefined,
  baseDP: c.baseDP ?? undefined,
  signalOrb: c.signalOrb ?? undefined,
  traits: c.traits || [],
  isInstant: !!c.isInstant,
  ascensionConfig: parseAscensionConfig(c.rulesText),
  assistConfig: parseAssistConfig(c.rulesText || ''),
  abilities: [],
  rulesText: c.rulesText || '',
  flavorText: c.flavorText ?? undefined,
  imageUrl: c.imageUrl,
}));
`;

fs.writeFileSync(targetPath, outputContent, 'utf8');
console.log('Successfully generated official-cards-data.ts at', targetPath);
