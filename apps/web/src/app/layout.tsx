import type { Metadata } from 'next';
// 字体随依赖打包自托管，不依赖 Google Fonts (便携版与内网环境可离线使用)
import '@fontsource-variable/montserrat';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import '../styles/theme-tokens.css';
import '../styles/orbit.css';
import { AuthProvider } from '@/lib/auth-context';
import { ThemeProvider } from '@/lib/theme-context';
import { DEFAULT_OG_IMAGE, site, siteName } from '@/lib/site-metadata';

export const metadata: Metadata = {
  metadataBase: new URL(site),
  // 预览域名与卡图域名不同，跨站资源请求不携带预览地址。
  referrer: 'same-origin',
  title: '战双帕弥什卡牌对战（战双TCG）丨星轨竞技场',
  description: '《战双帕弥什 卡牌对战》玩家社区平台，支持双人在线对战、卡组构筑和逐步复盘',
  applicationName: siteName,
  keywords: ['战双帕弥什卡牌对战', '战双TCG', '战双帕弥什', '卡牌对战', '在线对战', '卡组构筑', '卡牌图鉴'],
  verification: {
    google: 'f7QNxORApJD4S48zhQ7bT5XA2EscPJDhZ27zfq_pDzk',
    other: { 'msvalidate.01': 'FEE5EE156EB5255CFE2B3888A2EEC77E' },
  },
  openGraph: {
    type: 'website',
    siteName,
    locale: 'zh_CN',
    title: '战双帕弥什卡牌对战（战双TCG）丨星轨竞技场',
    description: '《战双帕弥什 卡牌对战》玩家社区平台，支持双人在线对战、卡组构筑和逐步复盘',
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: { card: 'summary_large_image' },
};

const THEME_INIT_SCRIPT = `(function(){try{var k='pgr-tcg-theme';var s=window.localStorage.getItem(k);var t=(s==='dark'||s==='light')?s:'light';document.documentElement.setAttribute('data-theme',t);document.documentElement.classList.toggle('dark',t==='dark');}catch(e){document.documentElement.setAttribute('data-theme','light');document.documentElement.classList.remove('dark');}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-canvas text-fg antialiased selection:bg-cobalt/20 selection:text-fg">
        <ThemeProvider>
          <AuthProvider>{children}</AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
