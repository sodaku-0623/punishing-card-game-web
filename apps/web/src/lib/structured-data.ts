import { site, siteName, pages } from '@/lib/site-metadata';

type Schema = Record<string, unknown>;

const publisher = { '@type': 'Organization', name: siteName, url: site + '/', logo: site + '/icon.svg' };

export function websiteSchema(): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName,
    alternateName: ['战双卡牌', '战双TCG', '战双帕弥什卡牌对战'],
    url: site + '/',
    inLanguage: 'zh-CN',
    description: pages['/'][1],
    publisher,
  };
}

export function breadcrumbSchema(items: { name: string; path: string }[]): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(({ name, path }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: new URL(path, site).href,
    })),
  };
}

export function faqSchema(items: readonly { question: string; answer: string }[]): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(({ question, answer }) => ({
      '@type': 'Question',
      name: question,
      acceptedAnswer: { '@type': 'Answer', text: answer },
    })),
  };
}

export function pageSchema(options: {
  type?: 'WebPage' | 'CollectionPage';
  name: string;
  description: string;
  path: string;
}): Schema {
  const { type = 'WebPage', name, description, path } = options;
  return {
    '@context': 'https://schema.org',
    '@type': type,
    name,
    description,
    url: new URL(path, site).href,
    inLanguage: 'zh-CN',
    isPartOf: { '@type': 'WebSite', name: siteName, url: site + '/' },
  };
}
