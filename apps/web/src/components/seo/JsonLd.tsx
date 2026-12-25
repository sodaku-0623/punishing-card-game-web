import React from 'react';

/** 输出 JSON-LD 结构化数据；转义 `<` 防止卡牌效果文本提前闭合 script 标签 */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
