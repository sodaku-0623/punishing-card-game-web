import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatCardCdnUrl,
  getCardFullImageUrl,
  getCardThumbnailUrl,
  handleFullImageError,
  handleThumbnailError,
} from '@/lib/card-image';

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — 纯 ESM 构建辅助脚本，直接验证其解析逻辑
import { parseWranglerCardCdn, resolveCfCardCdn } from '../../../scripts/lib/cf-card-cdn.mjs';

function makeMockImgEvent(initialSrc: string) {
  const img = {
    src: initialSrc,
    dataset: {} as Record<string, string>,
  } as unknown as HTMLImageElement;

  const event = {
    currentTarget: img,
    target: img,
  } as unknown as React.SyntheticEvent<HTMLImageElement, Event>;

  return { img, event };
}

describe('CF 卡图 CDN 配置解析与前端降级安全', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('resolveCfCardCdn：未传环境变量时回退读取 apps/worker/wrangler.toml [vars]，显式环境变量优先', () => {
    const wranglerTomlPath = path.resolve(__dirname, '../../worker/wrangler.toml');
    const resolvedFromToml = resolveCfCardCdn({ env: {}, wranglerTomlPath });
    expect(resolvedFromToml.cardCdn).toBe('https://card.ikemiyasouta.site');
    expect(resolvedFromToml.source).toContain('wrangler.toml');

    const resolvedWhenEmptyEnv = resolveCfCardCdn({
      env: { NEXT_PUBLIC_CARD_CDN: '   ' },
      wranglerTomlPath,
    });
    expect(resolvedWhenEmptyEnv.cardCdn).toBe('https://card.ikemiyasouta.site');

    const resolvedFromEnv = resolveCfCardCdn({
      env: { NEXT_PUBLIC_CARD_CDN: 'https://custom-r2.example.com///' },
      wranglerTomlPath,
    });
    expect(resolvedFromEnv).toEqual({
      cardCdn: 'https://custom-r2.example.com',
      source: '环境变量 NEXT_PUBLIC_CARD_CDN',
    });

    const parsed = parseWranglerCardCdn(`
      [vars]
      # 注释 # 不应干扰
      CARD_CDN = "https://cdn-from-card-cdn.example.com/"
      [previews.vars]
      NEXT_PUBLIC_CARD_CDN = "https://preview-only.example.com"
    `);
    expect(parsed).toBe('https://cdn-from-card-cdn.example.com');
  });

  it('无 NEXT_PUBLIC_CARD_CDN 时保持自建 Node 本地相对路径与单次防循环降级', () => {
    expect(formatCardCdnUrl('/cards/BP01-SR_BP01-001SR★.png')).toBe(
      '/cards/BP01-SR_BP01-001SR%E2%98%85.png',
    );
    expect(getCardThumbnailUrl('/cards/BP01-SR_BP01-001SR★.png', 'BP01-001')).toBe(
      '/cards/thumbs/BP01-SR_BP01-001SR%E2%98%85.jpg',
    );

    const { img, event } = makeMockImgEvent('http://localhost:3000/cards/thumbs/BP01-SR_BP01-001SR%E2%98%85.jpg');
    handleThumbnailError(event, '/cards/BP01-SR_BP01-001SR★.png', 'BP01-001');
    expect(img.src).toBe('/cards/BP01-SR_BP01-001SR%E2%98%85.png');
    expect(img.dataset.fallbackTried).toBe('true');

    // 第二次失败不会继续改写或无限循环
    handleThumbnailError(event, '/cards/BP01-SR_BP01-001SR★.png', 'BP01-001');
    expect(img.src).toBe('/cards/BP01-SR_BP01-001SR%E2%98%85.png');

    // 大图与目标相同时不触发循环
    const alreadyBase = makeMockImgEvent('http://localhost:3000/cards/BP01-001.png');
    handleFullImageError(alreadyBase.event, 'BP01-001');
    expect(alreadyBase.img.src).toBe('http://localhost:3000/cards/BP01-001.png');
    expect(alreadyBase.img.dataset.fallbackTried).toBeUndefined();
  });

  it('配置 NEXT_PUBLIC_CARD_CDN 时正确拼接 R2 地址并防止详情大图 onError 无限循环', async () => {
    vi.stubEnv('NEXT_PUBLIC_CARD_CDN', 'https://card.ikemiyasouta.site/');
    vi.resetModules();
    const cdnModule = await import('@/lib/card-image');

    expect(cdnModule.getCardThumbnailUrl('/cards/BP01-SR_BP01-001SR★.png', 'BP01-001')).toBe(
      'https://card.ikemiyasouta.site/cards/thumbs/BP01-SR_BP01-001SR%E2%98%85.jpg',
    );
    expect(cdnModule.getCardFullImageUrl('/cards/thumbs/BP01-001.jpg', 'BP01-001')).toBe(
      'https://card.ikemiyasouta.site/cards/BP01-001.png',
    );

    const { img, event } = makeMockImgEvent(
      'https://card.ikemiyasouta.site/cards/BP01-SR_BP01-001SR%E2%98%85.png',
    );
    cdnModule.handleFullImageError(event, 'BP01-001');
    expect(img.src).toBe('https://card.ikemiyasouta.site/cards/BP01-001.png');
    expect(img.dataset.fallbackTried).toBe('true');

    // 基础原图再失败时不再重置 src，避免浏览器无限重试
    img.src = 'https://card.ikemiyasouta.site/cards/BP01-001.png?cacheBust=1';
    cdnModule.handleFullImageError(event, 'BP01-001');
    expect(img.src).toBe('https://card.ikemiyasouta.site/cards/BP01-001.png?cacheBust=1');
  });
});
