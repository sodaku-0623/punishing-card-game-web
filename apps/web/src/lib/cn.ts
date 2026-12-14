import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// 向 tailwind-merge 注册 V2.0 及兼容字号阶梯，避免与 text-fg / text-cobalt-ink 等颜色类冲突
const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [
        {
          text: [
            'display-2xl',
            'display-xl',
            'display-lg',
            'title-md',
            'eyebrow',
            'micro',
            'label-sm',
            'body-md',
            'hud',
            'caption',
            'body-sm',
            'body',
            'title-sm',
            'title',
            'stat',
            'display',
            'hero',
            'banner',
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return customTwMerge(clsx(inputs));
}
