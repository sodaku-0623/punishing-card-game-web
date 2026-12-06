# 《战双帕弥什 卡牌对战》设计规范 · 巴比伦尼亚白瓷协议 V2.0 (Babylonia Porcelain Archive)

> 本文件为 `apps/web` 全站视觉与交互系统的唯一权威设计规范。彻底废除旧版黑灰战术框（`HudBrackets` / `clip-corner` 切角 / 红色霓虹扫光），采用**白昼默认「巴比伦尼亚·白瓷档案室」**与**一等公民夜间「轨道暗面·碳黑终端」**双主题体系。

---

## 1. 设计理念与双主题架构

| 维度 | 白昼模式（默认 `data-theme="light"`） | 夜间模式（`data-theme="dark"`） |
| --- | --- | --- |
| **核心隐喻** | 空中花园洁净哑光烧结白瓷实验室 + 瑞士建筑档案 | 轨道太空站阳极氧化精铣碳黑控制台 |
| **画布基底** | 冷调白瓷 `#F3F5F8` + `24px / 96px` 建筑细网格 | 轨道深碳 `#0B0F16` + 克制钛白微格线 |
| **容器形态** | 白瓷细线框 (`rounded-sm`/`md`/`panel`/`dialog`) + 顶部光学折光阴影 (`shadow-ceramic`) | 精铣接缝边框 + 顶部 `6%` 微倒角高光 |
| **色彩纪律** | 信号钴蓝 (`--accent-cobalt`) 主司行动与交互；帕弥什朱红 (`--accent-vermilion`) 专司战斗/攻击/侵蚀告警；钛金琥珀 (`--accent-amber`) 专司自由时点/异画/升变；三色信号球保持官方固定色 | 保持高对比 AA+ 发光明度校正，白瓷卡片在暗桌上依然通过细腻边线脱颖而出 |
| **零遮挡卡面** | 卡图区严禁黑渐变遮罩或堆砌角标；编号、卡名与数值移至卡外铭牌或底部清晰读数栏 | 与白昼同一结构，不降暗待机卡片 |

---

## 2. 双主题语义 CSS 变量（RGB 三元组）

全部语义色在 `apps/web/src/app/globals.css` 以 `:root` / `:root[data-theme="light"]` 和 `:root[data-theme="dark"]` 声明为 RGB 空格三元组，并经 `apps/web/tailwind.config.ts` 注册支持 `/<alpha>` 透明度语法：

- **背景画布与表面**：`canvas` (`--bg-canvas`)、`surface` (`--bg-surface`)、`surface-2` (`--bg-surface-2`)、`sunken` (`--bg-sunken`)、`elevated` (`--bg-elevated`)、`glass` (`--bg-glass`)、`glass-board` (`--bg-glass-board`)、`scrim` (`--bg-scrim`)、`board` (`--bg-board`)、`board-zone` (`--bg-board-zone`)。
- **文字墨水**：`ink-primary`、`ink-secondary`、`ink-muted`、`ink-subtle`、`ink-inverse`、`ink-on-accent`、`ink-on-amber`。
- **瑞士细线**：`hairline-primary`、`hairline-subtle`、`hairline-strong`、`hairline-ink`。
- **语义信号色**：
  - `cobalt` (`DEFAULT` / `hover` / `soft` / `border` / `ink`)：主行动、我方回合、可部署/升变提示
  - `vermilion` (`DEFAULT` / `hover` / `soft` / `border` / `ink`)：战斗攻击、侵蚀警戒、投降/销毁
  - `amber` (`DEFAULT` / `bright` / `soft` / `border` / `ink`)：自由时点/瞬时窗口、平局/胜者皇冠、特殊异画
  - `emerald` (`DEFAULT` / `hover` / `soft` / `border` / `ink`)：准备就绪、50张合规、PP/DP 增益、【出】关键词
  - `frost` (`--status-frost`)：10.15 冰冻状态
  - `airborne` (`--status-airborne`)：10.18 浮空状态与能力胶囊
- **官方三色信号球**：`colors.orb` 严格锁定 `{ red: '#E94F51', blue: '#1A8BD2', yellow: '#AE7C07' }`；配套浅底、边框与高对比文本由 `orbTint` 提供。

---

## 3. 排版与圆角标尺

### 字体族
- `font-display`：`Montserrat Variable` + 系统中文黑体（建筑大标题、编号、统计数字）
- `font-sans`：系统中文无衬线（正文字体）
- `font-mono` / `font-num`：`JetBrains Mono Variable` 配合 `tabular-nums`（卡号、费用、PP/DP、房号、计时）

### 圆角与阴影（严格避免 `rounded-lg/xl/2xl` 违规扫描）
- `rounded-xs` (`2px`)、`rounded-card` (`2px`)：缩略卡角、进度条微芯
- `rounded-sm` (`4px`)：按钮、输入框、下拉选择器、快捷键帽
- `rounded-md` (`6px`)：战场卡槽、常规陶瓷卡片
- `rounded-panel` (`8px`)：标准白瓷模块、房间卡片、构筑卡组块
- `rounded-dialog` (`12px`)：模态浮窗、主展示展台框
- `rounded-full`：状态胶囊、主题切换开关、信号球晶粒
- 阴影：`shadow-ceramic`（双层建筑微高光）、`shadow-float`（浮层扩散）、`shadow-card-physical`（桌面实体卡落影）、`shadow-inset-well`（凹槽内影）。

---

## 4. 防回潮工程守则

1. `apps/web/src/app/**` 与 `apps/web/src/components/**` 严禁写入裸 HEX (`#...`)、`rgb()`/`rgba()`、任意方括号类 (`bg-[...]`、`text-[...]`、`border-[...]`、`shadow-[...]`) 与 `rounded-lg/xl/2xl`。
2. 禁止恢复使用 `HudBrackets`、45° 切角 `clip-corner*` 与高饱和红色常驻边框。
3. 所有非对局外围页面一律包裹在含显眼 `ThemeToggle` 的新 `AppShell` 中；对局页 (`/game/[id]`) 与回放工作室 (`/replay/[id]`) 在顶部状态栏内置 `ThemeToggle compact` 一键昼夜切换。
4. 切主题通过 `<head>` 同步内联脚本预注入 `data-theme`（默认 `light`）并持久化到 `localStorage['pgr-tcg-theme']`，实现首屏零闪烁（Zero-FOUC）及跨标签同步。
