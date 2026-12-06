import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const rgb = (token: string) => `rgb(var(${token}) / <alpha-value>)`;

// 设计 Token 唯一来源，全面响应 data-theme="light" | "dark"
const designTokens = {
  colors: {
    /* ── BABYLONIA V2 新语义表面 ── */
    canvas: rgb('--bg-canvas'),
    surface: {
      DEFAULT: rgb('--bg-surface'),
      2: rgb('--bg-surface-2'),
    },
    sunken: rgb('--bg-sunken'),
    elevated: rgb('--bg-elevated'),
    glass: {
      DEFAULT: rgb('--bg-glass'),
      board: rgb('--bg-glass-board'),
    },
    scrim: rgb('--bg-scrim'),
    board: {
      DEFAULT: rgb('--bg-board'),
      zone: rgb('--bg-board-zone'),
    },

    /* ── 新文字墨水层（兼容现有 fg.* 及新增 inkText.*） ── */
    fg: {
      DEFAULT: rgb('--ink-primary'),
      secondary: rgb('--ink-secondary'),
      muted: rgb('--ink-muted'),
      disabled: rgb('--ink-subtle'),
      inverse: rgb('--ink-inverse'),
      'on-accent': rgb('--ink-on-accent'),
      'on-amber': rgb('--ink-on-amber'),
    },

    /* ── 新瑞士细线边框 ── */
    hairline: {
      primary: rgb('--border-primary'),
      subtle: rgb('--border-subtle'),
      strong: rgb('--border-strong'),
      ink: rgb('--border-ink'),
    },

    /* ── 新语义主功能色 ── */
    cobalt: {
      DEFAULT: rgb('--accent-cobalt'),
      hover: rgb('--accent-cobalt-hover'),
      soft: rgb('--accent-cobalt-soft'),
      border: rgb('--accent-cobalt-border'),
      ink: rgb('--accent-cobalt-ink'),
    },
    vermilion: {
      DEFAULT: rgb('--accent-vermilion'),
      hover: rgb('--accent-vermilion-hover'),
      soft: rgb('--accent-vermilion-soft'),
      border: rgb('--accent-vermilion-border'),
      ink: rgb('--accent-vermilion-ink'),
    },
    amber: {
      DEFAULT: rgb('--accent-amber'),
      bright: rgb('--accent-amber-bright'),
      soft: rgb('--accent-amber-soft'),
      border: rgb('--accent-amber-border'),
      ink: rgb('--accent-amber-ink'),
    },
    emerald: {
      DEFAULT: rgb('--accent-emerald'),
      hover: rgb('--accent-emerald-hover'),
      soft: rgb('--accent-emerald-soft'),
      border: rgb('--accent-emerald-border'),
      ink: rgb('--accent-emerald-ink'),
    },
    frost: rgb('--status-frost'),
    airborne: rgb('--status-airborne'),

    /* ── 三色信号球官方标准色（守卫单测锁定取值）与胶囊配套浅底 ── */
    orb: {
      red: '#E94F51',
      blue: '#1A8BD2',
      yellow: '#AE7C07',
    },
    orbTint: {
      'red-soft': rgb('--orb-red-soft'),
      'red-border': rgb('--orb-red-border'),
      'red-ink': rgb('--orb-red-ink'),
      'blue-soft': rgb('--orb-blue-soft'),
      'blue-border': rgb('--orb-blue-border'),
      'blue-ink': rgb('--orb-blue-ink'),
      'yellow-soft': rgb('--orb-yellow-soft'),
      'yellow-border': rgb('--orb-yellow-border'),
      'yellow-ink': rgb('--orb-yellow-ink'),
    },

    /* ── 过渡期语义桥接（未改造模块或后台管理自动适配双主题） ── */
    ink: {
      950: 'rgb(var(--legacy-ink-950) / <alpha-value>)',
      925: 'rgb(var(--legacy-ink-925) / <alpha-value>)',
      900: 'rgb(var(--legacy-ink-900) / <alpha-value>)',
      850: 'rgb(var(--legacy-ink-850) / <alpha-value>)',
      800: 'rgb(var(--legacy-ink-800) / <alpha-value>)',
      750: 'rgb(var(--legacy-ink-750) / <alpha-value>)',
      700: 'rgb(var(--legacy-ink-700) / <alpha-value>)',
      600: 'rgb(var(--legacy-ink-600) / <alpha-value>)',
    },
    line: {
      subtle: 'var(--legacy-line-subtle)',
      DEFAULT: 'var(--legacy-line)',
      strong: 'var(--legacy-line-strong)',
      crimson: rgb('--accent-vermilion-border'),
      teal: rgb('--accent-cobalt-border'),
      gold: rgb('--accent-amber-border'),
    },
    overlay: 'var(--legacy-overlay)',
    crimson: {
      400: rgb('--accent-vermilion-ink'),
      500: rgb('--accent-vermilion'),
      hover: rgb('--accent-vermilion-hover'),
      700: rgb('--accent-vermilion-hover'),
      900: rgb('--accent-vermilion-soft'),
    },
    steel: {
      950: 'rgb(var(--legacy-steel-950) / <alpha-value>)',
      900: 'rgb(var(--legacy-steel-900) / <alpha-value>)',
      800: 'rgb(var(--legacy-steel-800) / <alpha-value>)',
      700: 'rgb(var(--legacy-steel-700) / <alpha-value>)',
      500: 'rgb(var(--legacy-steel-500) / <alpha-value>)',
      300: 'rgb(var(--legacy-steel-300) / <alpha-value>)',
    },
    teal: {
      400: rgb('--accent-cobalt-ink'),
      900: rgb('--accent-cobalt-soft'),
    },
    gold: {
      300: rgb('--accent-amber-ink'),
      900: rgb('--accent-amber-soft'),
    },
    success: rgb('--accent-emerald'),
  },

  fontSize: {
    /* V2.0 排版标尺 */
    'display-2xl': ['3.5rem', { lineHeight: '1.04', letterSpacing: '-0.03em', fontWeight: '700' }],
    'display-xl': ['2.5rem', { lineHeight: '1.08', letterSpacing: '-0.025em', fontWeight: '700' }],
    'display-lg': ['1.75rem', { lineHeight: '1.18', letterSpacing: '-0.02em', fontWeight: '700' }],
    'title-md': ['1.25rem', { lineHeight: '1.30', letterSpacing: '-0.015em', fontWeight: '600' }],
    eyebrow: ['0.6875rem', { lineHeight: '1.20', letterSpacing: '0.12em', fontWeight: '600' }],
    micro: ['0.625rem', { lineHeight: '1.20', letterSpacing: '0.06em', fontWeight: '600' }],
    'label-sm': ['0.75rem', { lineHeight: '1.35', letterSpacing: '0.01em', fontWeight: '500' }],
    'body-md': ['0.875rem', { lineHeight: '1.55', letterSpacing: '0', fontWeight: '400' }],
    /* 兼容阶梯（避免回归破坏） */
    hud: ['10px', { lineHeight: '12px', letterSpacing: '0.12em' }],
    caption: ['12px', { lineHeight: '16px' }],
    'body-sm': ['13px', { lineHeight: '20px' }],
    body: ['14px', { lineHeight: '22px' }],
    'title-sm': ['16px', { lineHeight: '24px' }],
    title: ['20px', { lineHeight: '28px' }],
    stat: ['26px', { lineHeight: '30px', letterSpacing: '-0.02em' }],
    display: ['32px', { lineHeight: '40px' }],
    hero: ['44px', { lineHeight: '1.14', letterSpacing: '-0.02em' }],
    banner: ['56px', { lineHeight: '1.02', letterSpacing: '-0.03em' }],
  },

  fontFamily: {
    sans: [
      '-apple-system',
      'BlinkMacSystemFont',
      '"Segoe UI"',
      'Roboto',
      '"Helvetica Neue"',
      'Arial',
      '"Noto Sans SC"',
      '"Source Han Sans SC"',
      '"PingFang SC"',
      '"Hiragino Sans GB"',
      '"Microsoft YaHei"',
      'sans-serif',
    ],
    display: [
      '"Montserrat Variable"',
      '"PingFang SC"',
      '"Hiragino Sans GB"',
      '"Microsoft YaHei"',
      'sans-serif',
    ],
    mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'Consolas', 'monospace'],
    num: ['"JetBrains Mono Variable"', 'ui-monospace', 'Consolas', 'monospace'],
  },

  borderRadius: {
    card: '2px',
    xs: '0.125rem',
    sm: '4px',
    md: '6px',
    panel: '8px',
    dialog: '12px',
  },

  boxShadow: {
    xs: '0 1px 2px rgb(var(--ink-primary) / 0.06)',
    ceramic: 'var(--shadow-ceramic)',
    float: 'var(--shadow-float)',
    'card-physical': 'var(--shadow-card-physical)',
    'inset-well': 'var(--shadow-inset-well)',
    overlay: 'var(--shadow-float)',
    'inset-top': 'var(--shadow-ceramic)',
    'card-lift': 'var(--shadow-float)',
    'glow-crimson': '0 0 0 2px rgb(var(--accent-vermilion) / 0.25), 0 6px 16px -4px rgb(var(--accent-vermilion) / 0.25)',
    'glow-teal': '0 0 0 2px rgb(var(--accent-cobalt) / 0.25), 0 6px 16px -4px rgb(var(--accent-cobalt) / 0.25)',
  },

  zIndex: {
    sticky: '10',
    dropdown: '20',
    overlay: '40',
    modal: '50',
    toast: '60',
    banner: '70',
  },

  transitionDuration: {
    fast: '150ms',
    base: '240ms',
    slow: '450ms',
  },

  transitionTimingFunction: {
    enter: 'cubic-bezier(0.22, 1, 0.36, 1)',
    exit: 'cubic-bezier(0.4, 0, 1, 1)',
  },
} satisfies NonNullable<Config['theme']>;

const config: Config = {
  darkMode: ['class', '[data-theme="dark"]'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      ...designTokens,
      spacing: {
        18: '4.5rem',
        22: '5.5rem',
        26: '6.5rem',
        30: '7.5rem',
        34: '8.5rem',
        76: '19rem',
        104: '26rem',
        108: '27rem',
      },
      maxWidth: {
        shell: '1240px',
        'shell-wide': '1440px',
      },
      aspectRatio: {
        card: '63 / 88',
      },
    },
  },
  plugins: [animate],
};

export default config;
