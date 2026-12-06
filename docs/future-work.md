# 后续工作 (Future Work)

> 更新于 2026-12-05（Stage 0 ~ Stage 5C 已完成），基于 [2026-11 全项目深度审计报告](review/2026-11-full-audit.md) 整合重构，承接 [规则引擎内核审查报告](review/2026-10-engine-review.md) 与 [综合审查报告](review/2026-10-comprehensive-review.md)。
> 规则条款编号均指向 [规则整理](rules/rule-specification.md)。

---

## 一、当前进度基线与客观现状

### 1.1 已交付里程碑

| 项目 | PR |
| --- | --- |
| 回放接口不再暴露进行中对局的随机种子 | #13 |
| 决策校验、失败行动整体回滚、行动合法性检查 | #14 |
| 攻击与结束阶段可挂起的步骤流程，轮流使用【瞬时】 | #16 |
| 官方预组 ST01~ST03 全部 42 张卡按卡牌文本实现 | #17 |
| 区域状态、费用统计、升变条件、关键字词条 | #18 |
| 前端 PGR 未来科幻视觉重构 (组件体系、页面与对局界面迁移) | #25 |
| 自动能力触发框架 (8.5/8.7)、统一持续效果层 (8.9)、随机压测与隐藏信息防泄漏、决策多选顺位与待机触发展示 | #26 |
| 声明式效果原语 + 运行时校验器、ST01~ST03 全量迁移、近似效果前端标记、官方 Q&A 用例首版 | #27 |
| 替代效果与禁止效果统一引擎 (8.10 / 1.3.3)、10.15 冰冻状态与「视为」持续效果 | #28 |
| 8.13 协战、10.18 浮空、10.8 非战术瞬时、10.2.1.b 条件充能自、自选费用与 490 卡升变补全 | #29 |
| 490 张卡高频声明式原语补齐与官方预组 ST04~ST06 全部 41 张卡迁移 (ST01~ST06 共 83 张) | #30 |
| BP01 第一批 47 张卡声明式迁移 (灰鸦小队/升格者/七实与帕瓦/三头犬与突击鹰/全部信号球，累计 130 张) | #31 |
| BP01 第二批剩余 41 张卡声明式迁移 (深红囚影双太刀/曲·雀翎与万世铭/赛琳娜与梦赴光寥之乡，BP01 88/88 完成，累计 171 张) | #32 |
| 剩余 4 包共 319 张卡声明式注册 (`BP02` 91 / `BP03` 90 / `BP04` 89 / `PR` 49) 与莉莉丝自定义处理器接入，全表 490/490 完成注册 | #33 |
| Stage 0：双后端游客签名防冒充、REST/Socket 安全加固与卡表特征/命名/构筑漏洞修复 | #34 |
| Stage 1A：PendingChoice 弹窗修复、协战/非战术瞬时/辅助机/独立装备/信号球重构与 CF 断线重连修复 | #35 |
| Stage 1B-1：瞬时越权止血、暗区防泄密、弃牌白嫖拦截与 ST04/BP01 关键规则修复 | #36 |
| 补回新手指南与对局规则弹窗缺失的官方插图与卡牌示例图 | #37 |
| Stage 1B-2：全表 19 张白板/空桩/死分支/必败卡修复 | #38 |
| Stage 2A：隐藏信息全链路脱敏与 `PEEK_TOP` 私密查看 | #39 |
| Stage 2B：SBA 防死循环熔断、阶段机挂起、置换排序与【出】能力统一入触发栈 | #40 |
| Stage 2C-1：8.9 持续效果层、8.3.4/9.5 规则、6.5.1.d 顺序与持久化 `choiceIdSeq` 收口 | #41 |
| Stage 2C-2：可挂起【贯通】/直伤/攻击充能与特殊机制闭环 | #42 |
| Stage 2D：Cloudflare `RoomDO`/Node 双后端防 DoS、校验与协议一致化 | #43 |
| Stage 3A：全区域【起】与特殊升变 UI（手牌/墓地/费用/下方/变身角色） | #44 |
| Stage 3B：结束阶段瞬时操作条、详情面板实时数值、Tailwind 修复与快捷键互斥修复 | #45 |
| Stage 3C：持续效果层/索引缓存 10ms CPU 性能优化、服务端资源保护与 CI 加固 | #46 |
| Stage 4A-1：DSL 解释器模块化拆分、校验器交叉检查与死代码清理 | #47 |
| Stage 4A-2：通用 DSL 原语补全与可挂起通用 `REPLACEMENT` 框架 | #48 |
| Stage 4B：`ST01~ST06` 与 `BP01` 全 171 卡精准度清零与真打覆盖 | #49 |
| Stage 4C：`BP02` 全 91 卡精准度清零与真打覆盖 | #50 |
| Stage 4D：`BP03` 全 90 卡精准度清零与真打覆盖 | #51 |
| Stage 4E-1：`BP04` 全 89 卡精准度清零与真打覆盖 | #52 |
| Stage 4E-2：`PR` 全 49 卡精准度清零、受限注释清零与真打覆盖 | #53 |
| Stage 5A-1：规则条款与全量 71 条官方 Q&A 真打覆盖、脱敏与 SBA 9.5.3/9.5.4 加固、旧测试清理 | #54 |
| Stage 5A-2：全 490 卡池模糊测试升级、确定性回放回归、`game-store`/热键交互单测与 Windows `workerd` E2E 修复 | Stage 5A-2 |
| Stage 5B-1：拆分 `GameClient` 架构、修复重渲染与 `AuthProvider`/`RoomClient` 状态缺陷 | #56 |
| Stage 5B-2：`costCardInstanceIds` 自选费用 UI、双后端回放 `deckCardNumbers` 与真实 `ReplayClient`、「报告规则问题」入口、`combatLogs` 全 26 事件补全及视觉/无障碍收尾 | #57 |
| Stage 5C-1：Node 版 Prisma/PostgreSQL 持久化接入（`schema.prisma` 异画/快照/去阻断外键、`Prisma*Repository` 补齐、`STORAGE_DRIVER` 切换与默认内存零回归） | #58 |
| Stage 5C-2：部署脚本加固（`build-cf-static`/`download-cards`/`package-portable`/`start-prod`）、脚本个人路径与硬编码口令清零、Docker/CORS 卫生、未跟踪文档清理与官方规则同步流程收口 | Stage 5C-2 |

### 1.2 当前真实成熟度

- **规则引擎内核与脱敏**：官方全表 **490/490 张卡**（`ST01~ST06`、`BP01~BP04`、`PR`）均已完成声明式注册与分包精准度清零（Stage 4B~4E），DSL 解释器完成模块化拆分并启用构建期交叉校验；持续效果层 8.9、触发器 8.5/8.7、置换 8.10、SBA 9.5、可挂起阶段机/战斗、全链路脱敏与 10ms CPU 性能缓存均已闭环；规则条款与全部 **71/71 官方 Q&A** 已完成实打用例化，并建立全 490 卡池模糊测试（含 12 类探针深层回滚与事件/己方背面球脱敏）与确定性回放回归基线。
- **双后端与验证基线**：Node (`apps/server`) 与 Cloudflare (`apps/worker`) 的游客 JWT、强鉴权、IP/WS 限流、包体上限、协议一致性、DO 状态恢复及回放完整卡组序列 `deckCardNumbers` 均已就位；CI 已覆盖 `build` / `typecheck` / `lint` / `test` / `build:cf-static`，Windows 本地 `apps/worker` 已迁移至 `unstable_startWorker` 稳定跑通全部 E2E 用例。Node 版后端已支持经 `STORAGE_DRIVER=prisma` 接入 PostgreSQL/Prisma 持久化（默认保留内存零回归）与 `CORS_ORIGIN` 白名单/通配切换。
- **前端交互与视觉收尾**：协战、非战术瞬时、辅助机/单独装备、全区域【起】、特殊升变、单张 3 球三消、弹窗防死锁、`GameClient.tsx` 架构拆分与重渲染治理、`costCardInstanceIds` 手选费用点选与 `BP03-080` 暗费优先校验、真实 `GameEngine` 逐帧回放器 `ReplayClient`、「报告规则问题」脱敏诊断导出、`combatLogs` 全 26 种事件格式化、裸色/阴影清零、竖屏横屏提示、`orb-*` 校色及色弱标记、`no-restricted-syntax` ESLint 与静态门禁单测均已就位；Node 版持久化及自建/便携/Docker/CF 部署卫生与规则同步流程均已收口，仅余 PR 合并后由管理员清理远端残留分支，以及对外发布前的 **第六节双端真机联机验收**。

---

## 二、P0 阻断级止血项（对外发布/后续迭代前必须优先完成）

### 2.1 安全与作弊漏洞止血（建议 1~2 个 PR）

- [x] **双后端游客签名凭据防冒充**（`apps/server/src/socket/gateway.ts`、`apps/worker/src/room-do.ts`、新增 `/api/auth/guest`）：由服务端签发短期游客 JWT，握手只信任验签后的登录/游客 JWT，彻底废弃明文自报 `userId`/`guestId`，堵住通过 `/api/rooms` 获取他人 ID 后偷看手牌、代投降及绕过密码房的漏洞。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **Node 版卡组与房间 REST 强鉴权**（`apps/server/src/app.ts`）：`POST/PUT/DELETE /api/decks` 强制挂载 `verifyUser`，以 `req.user.userId` 为唯一归属并硬拦截系统预组；移除或管理员锁定 `POST/DELETE /api/rooms`（压测脚本改走 Socket 建房）。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **Socket / WS 入口参数解构移入 `try` 块**（`apps/server/src/socket/gateway.ts:169,238,268,353,420`、`apps/worker/src/room-do.ts:181-187`）：统一接收 `unknown` 负载并在 `try` 内校验非空 plain object，消除单包 `null`/`undefined` 远程击溃进程风险。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **开局调度重复 ID 校验防抽空牌库**（`packages/game-engine/src/engine.ts:2406-2427`）：校验 `new Set(toBottom).size === toBottom.length`，堵住传入重复 ID 一次抽空牌库的作弊漏洞。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **Node 版恢复 8.13 协战能力**（`apps/server/src/services/game-session-manager.ts:49-65`）：`registerCardEntity` 补传 `assistConfig: parseAssistConfig(card.rulesText || '')` 与 `imageUrl`。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **便携版打包禁用本地 `.env`**（`scripts/package-portable.mjs:65-71`）：严禁将本机 `.env` 打入发布压缩包，改为复制 `.env.example` 并在首次启动时随机生成实例独立的 `JWT_SECRET` 与 `ADMIN_PASSWORD`。（已在 `fix/stage0-security-and-card-data` 完成）

### 2.2 官方卡表数据残余缺陷与构筑漏洞修复（建议 1 个 PR）

- [x] **修复卡表特征缺失与命名/文本污染**（`packages/game-engine/src/database/official-cards-data.ts`、`effects/continuous-effects.ts`、`scripts/generate-cards.mjs`）：（已在 `fix/stage0-security-and-card-data` 修复三处卡表数据源与 `normalizeCardName`）
  - 补全 `ST04-002/005/006/009` 的 `"突击鹰小队"` 特征，恢复 ST04 整套检索与护盾联动；
  - 扩展 `normalizeCardName` 支持连续空白（修复 `BP02-028` `"拉弥亚·深谣  强压层流"` 双空格断裂）；
  - 清理 26 张卡规则文本残留的 35 处爬虫 `icon` 字样（含 `BP03` 24 张卡），修正 `PR-041/044`、`BP02-033`、`BP02-048`、`BP04-023`、`BP04-061`、`ST05-011` 文本错漏。
- [x] **修复 `【冠军】` 异画 8 张同名构筑漏洞与 URL 安全 ID**（`packages/game-rules/src/validators/deck.ts:26-28`、`implementation-status.ts:195`、`official-cards-data.ts`）：`extractCoreCardNumber` 同步剥离 `【冠军】` 后缀防止 4+4=8 张违规构筑，将 `c-bp02-022【冠军】` 等卡 ID 规范为纯 URL 安全字符。（已在 `fix/stage0-security-and-card-data` 完成）
- [x] **启用注册表与官方卡表构建期交叉校验**（`packages/game-engine/src/effects/dsl/specs/starter-decks.ts`、`validator.ts`）：校验时传入 `cardDb` 并补齐新增字段校验。（已在 `fix/stage0-security-and-card-data` 完成）

### 2.3 前端致命交互断链与弹窗死锁修复（建议 2~3 个 PR）

- [x] **修复 `PendingChoiceModal` 三大卡死/裁切 Bug 与层级遮挡**（`apps/web/src/components/game/PendingChoiceModal.tsx`、`GameClient.tsx`）：传 `key={activePendingChoice.id}` 并监听重置 `selectedIds`；遵循 8.6.3 `minRequired = Math.min(minSelections, eligibleOptions.length)`；横向画廊改 `justify-start` 消除全牌组检索左侧裁切；错误横幅从 `z-50` 提至 `z-toast` (60)。（已在 `fix/stage1-frontend-interactive-bugs` 完成）
- [x] **接入 `PERFORM_ASSIST`（8.13 协战）与 `USE_INSTANT`（10.8 非战术瞬时）**（`GameClient.tsx`、`CardContextMenu.tsx`、`BattlefieldArenaView.tsx`、`AssistModal.tsx`、`CostZoneModal.tsx`、`battle-actions.ts`）：恢复 ST06/BP04 协战与 `BP03-054`/`BP04-004`/`007`/`028` 的网页端可操作性。（已在 `fix/stage1-frontend-interactive-bugs` 完成）
- [x] **渲染战场辅助机 (`assistCardId`) 与单独占位装备 (`standaloneEquipmentId`) 并接入 `EQUIP_ITEM`**（`BattlefieldArenaView.tsx`、`BattlefieldSlotView.tsx`、`GameClient.tsx`、`CardContextMenu.tsx`）。（已在 `fix/stage1-frontend-interactive-bugs` 完成）
- [x] **重构信号球区 `SignalOrbQueueView` 交互与规则**：严格校验物理相邻（4.16.2）；同步 `effectiveOrbValue` 并支持 Q&A·1 `orbValue === 3` 单张《万世铭》三消；读取 `effectiveOrbColors`、`effectiveProhibitions` (`CANNOT_ELIMINATE`) 并排除背面信号球 (`!isFaceUp`)。（已在 `fix/stage1-frontend-interactive-bugs` 完成）
- [x] **修复 `NativeWebSocketClient` 断线事件永不触发与卡组保存无鉴权**（`apps/web/src/lib/socket.ts`、`apps/web/src/app/decks/[id]/DeckDetailClient.tsx`）：引入 `hasOpened` 布尔字段恢复 Cloudflare 版断网重连提示；卡组保存改走 `authFetch`（已于 PR #34 与 `fix/stage1-frontend-interactive-bugs` 完成）。

### 2.4 全表关键卡牌致命失效、作弊与暗区泄密止血（建议 2 个 PR）

- [x] **PR #33 新增越权与暗区泄密止血**（已在 `fix/stage1b-instant-hidden-and-bp01-st04` 完成）：
  - `engine.ts` 与 `card-effects.ts` 为 `USE_INSTANT` 补齐 `timingWindow.priorityPlayerId === action.playerId` 校验，禁止跨优先权抢发非战术瞬时；
  - `BP01-028/030/039`（`bp01-part2.ts`）与 `BP02_048`（`custom-handlers.ts`）检索 `COST` 区强制加 `isFaceUp: true`，严禁暴露或牺牲背面暗费（3.6.3.b.2）；
  - `interpreter.ts` 修复 `SIGNAL_ORB` 背面球在 `CHOOSE_ZONE_CARDS` / `REORDER_ZONE` / `PLACE_ORB_AT_POSITION` / `signalOrbColor` 中的明文泄漏，以及 `BP03_059` 公开手牌移入公开区并与牌组顶公开牌一并洗回牌组。
- [x] **修复既有与新迁移卡的关键白嫖/空壳/必败 Bug**：
  - [x] `BP01-057/058`：保存并校验 `requiredMin`，禁止 2 张可选弃牌代价只丢 1 张白嫖（`interpreter.ts`，已在 PR #36 完成）；
  - [x] `ST04-001/002`（多张《荣光护盾》独立追踪 Q&A·7 & `deferOncePerTurnUntilCostPaid` 10.1.2.b）、`ST04-003`（限定在战场才置底）、`BP01-007`（Q&A·7）、`BP01-049~052`（Q&A·2）、`BP01-017`（可选离场）、`BP01-025/050`（Q&A·1）（已在 PR #36 完成）；
  - [x] 修复全表 **白板/空桩/死分支/必败卡**（Stage 1B-2，已在 `fix/stage1b-bp03-bp04-pr-cards` 完成）：`BP03-002` & `BP04-071`（支持手牌【起】直接浮空至 `PROCESSING`）、`BP03-004`（第 1 项从处理区拉出浮空誓焰）、`BP03-010`（补全战术 steps）、`BP03-042`（第 2 项清下方全破横置 & 第 1 项排除自身）、`BP03-075`（蓝球送墓减费）、`BP03-057`/`060`/`062`、`BP04-012`（修复虚构选项并改为标准红球【充能自】派发 `SIGNATURE_MOVE_EFFECT`）、`BP04-015`（补全【回合2】自伤抽牌/3选1触发器）、`BP04-035`（补全攻击结束拉搭档与墓地赋速攻）、`BP04-040`（禁止自身消球代价计入卡列尼娜次数）、`BP04-047`（补全墓地【游戏1】替身抗攻）、`BP04-059`（补全墓地回底叠牌触发器与统计过滤）、`PR-015`（补全下方赋予宿主离场【自】）、`PR-020`（补齐第 2 项从《杼菱》下方拉出升变角色）、`PR-028`（补全第 2 项回手并过滤 `isAirborne`）、`PR-041`（辅助机变角色卡槽防误杀与入露娜下方同步转移原下方牌）。

---

## 三、P1 引擎内核闭环、双后端加固与前端体验补齐

### 3.1 规则引擎内核闭环（对应 `2026-11-full-audit.md` 第 3 章）

- [x] **隐藏信息全链路脱敏**（已在 `fix/stage2a-hidden-info-sanitization` 完成）：新增 `sanitizeGameEventsForPlayer`（脱敏 `drawnCardIds`、秘密区 `cardInstanceId`、`CHOICE_RESOLVED.selectedIds`、`GAME_STARTED.seed`、`COST_PAID`、`ABILITY_ACTIVATED` 与对手 `CHOICE_REQUIRED`）并接入 Node/CF 双后端；隐藏区脱敏不保留跨区持久 `instanceId`（`hidden-cost:*`/`hidden-orb:*`）；`publicPendingTriggers` 与 `opponentPendingChoice` 隐藏非公开区触发源；扫描 `DECK` 不按物理序下发选项；新增 `PEEK_TOP` 私密查看原语并迁移 `BP01-061`、`BP03-014/015/025/061/063`。
- [x] **状态机安全与置换收口**（已在 `fix/stage2b-state-machine-and-replacement` 完成）：
  - `CheckTimingManager` 内层 SBA `do...while` 增加硬性熔断上限；
  - `PhaseMachine` 在竖直/抽牌/结束阶段遇 `currentPendingChoice` 或 `FINISHED` 立即挂起停止，修正 `TURN_STARTED` 至 6.2.1.a 竖直前；
  - `endCombat()` 在发射并结算完 `ATTACK_ENDED` 后再清空 `currentCombat` 与 `combat-*`；
  - 消除 `card-effects.ts` 7 处前置 `handleCardLeaveField`、`MOVE_CARDS` 校验 `moveCard` 返回值、清理所有直写 `card.zone` 后门（含 `card-effects.ts:3186` 与 `UNDERNEATH`）、补齐 `ReplacementEngine` 多置换排序、`MODIFY_DAMAGE` 与 3.6.4 二次置换链；
  - 将【出】能力统一迁入 `TriggerManager` (`CARD_ENTERED_FIELD`)，解决 11 张卡子角色抢跑、`BP01-058`/`ST05-002` 双【出】顺序与同时出场排序。
- [x] **8.9 持续效果层、8.3.4/9.5 规则、6.5.1.d 顺序与确定性 ID 收口（Stage 2C-1）**：
  - 已修正 8.9 Layer 1 两阶段依赖 (`providesTraits` → 非特征严格时间戳弱序) 与递归守卫、8.3.4 保留后获能力（Q&A·3，含词条/触发器/`chargeIsAbility`）与静态 `loseAbilities` 判定、装备/协战基本 PP/DP 按 4.18.2/8.13.4.b/Q&A·6/10 叠加在 `setPP`/`setDP` 之上、6.5.1.d 先解协战后运行检查时机再清期限（`CLEANUP` → `CLEANUP_EXPIRE` → `CLEANUP_POST`，Q&A·10）、`evaluateLayer1Traits` 覆盖全附着区 (`PARTNER`/`UNDERNEATH`/`EQUIPPED`)、补全 `appliedByPlayerId`、修复装备赋予【起】能力受 `CANNOT_GAIN_ABILITIES` 拦截及 `PR-030`/`BP04-028` 消球事件发射；
  - 已补全 `SbaEngine` 9.5.2（顶层非法非角色/装备/辅助机牌置墓）/9.5.3（双持失能卸装）、`getModifierEffectiveCardType`/`getEffectiveCardType` 统一调用、`BP04-052` 进场前阻止超限；
  - 已以持久化 `GameState.choiceIdSeq` (`nextChoiceId`) 彻底替换内存 `choiceSeq` 与 `card-effects.ts` 全部 `Date.now()/Math.random()` 生成逻辑（`stage2c-1-continuous-sba-and-determinism.test.ts` 14 项回归测试验证）。
- [x] **可挂起【贯通】/直伤/攻击充能与特殊机制闭环（Stage 2C-2）**：
  - 将【贯通】(`10.7.1`) 与直伤/攻击充能 (`10.2.1.b`) 接入可挂起流程与检查时机；
  - 补齐 `BP04-001` 多对象升变、`BP02-026`/`036` 墓地使用免除属性检查（8.6.2.a）、`BP02-012`/`041`/`BP04-060` 牺牲减费扫描装备与搭档及腾位后验、10.18.3.b 浮空下方牌不污染 `PROCESSING`、Q&A·8 `attachPartner` 尊重防解除、`costCardInstanceIds` 全路径透传、`hasUsableInstant` 实时费用同步（已由 `packages/game-engine/test/stage2c-2-suspendable-charge-and-mechanisms.test.ts` 14 项回归用例覆盖）。

### 3.2 双后端安全加固与协议对齐

- [x] **Cloudflare `RoomDO` 加固**：仅向已通过认证/密码的房间成员广播（`closeRoom` 在删成员前定向推送）、收紧非 Upgrade HTTP GET 返回 426；`EchoDO` 停写 SQLite 改用内存计数；`RoomDO.webSocketMessage` 全事件限流并清理过期连接记录；`RoomDO.alarm()` 兜底清理异常 `offlineSince` 防止 100ms 死循环唤醒（已更新 `worker-echo.test.ts` 与 `e2e.workerd.test.ts` 回归）。
- [x] **认证、校验与双端一致化**：Node 改为异步 `crypto.scrypt`；双端登录/注册/游客按 IP 限流并限制登录 `password.length <= 128`；双端在 `PLAYING` 时拒绝 `room:ready`/`room:select_deck`；双端 `room:start` 校验房主并加并发锁；Node 失败行动不污染回放；Node 预组统一源自 `OFFICIAL_STARTER_DECKS`；CF `resolveDeckWithD1` 回退仅查当前用户名下 D1 卡组；CF `/api/admin/cards` 补齐筛选与 `take`；双端 REST 请求体与 `validateDeck` 强类型校验（已由 `deck-validator.test.ts`、`security-hardening.test.ts`、`crypto-auth.test.ts` 与 `e2e.workerd.test.ts` 覆盖）。

### 3.3 前端交互补齐与视觉瑕疵修复

- [x] **全区域【起】与特殊升变 UI**：支持装备赋予【起】检测、多【起】选单（`abilityIndex`）、手牌（`BP03-002`）/墓地（`BP02-036`/`026`）/费用区（`BP03-045~050`/`054`）/角色下方（`BP04-011`/`077~079`）发动入口；接入信号球区正面升变 (`BP04-061`)、浮空升变与 `extraAscensionCostCardId` 自选，淘汰快捷升变错误硬编码；兼容 `PR-041` 变身角色渲染与点击。
- [x] **战场提示、详情面板与视觉修复**：在 `END_PHASE` `timingWindow` 中央显示醒目操作条并确保窄屏/折叠 HUD 不隐藏关键按钮；`CardDetailPanel` 与 `CardDetailModal` 展示实时有效数值、持续修改器、禁止/冰冻及双持/下方牌/搭档明细（消除与 `CardView` 角标重叠）；同步 `getCardEffectiveCost` 全量减费；修复 6 类静默失效 Tailwind v3 工具类（`-top-8.5`、`z-15`、`bg-ink-900/98`、`backdrop-blur-xs`、`bg-ink-950/92`、`via-fg/12`、`brightness-60`）；全局快捷键排除弹窗；修正攻击竖直目标/对手侵蚀条/`unblockableMaxPP`/`isLegalPlay`；`PendingChoiceModal` 展示 `maxTotalCost` 实时合计/`distinctTraits`/`eligible: false`；更新 3 处过时「ST01~ST03」近似文案（已由 `apps/web/test/stage3b-hud-details-visuals.test.tsx` 回归覆盖）。

---

## 四、P2 全表 490 卡精度收尾、受限点清零与原语重构

> 全部 490 张卡已完成声明式注册，后续按卡包专项 PR 逐一清零审计发现的结算偏差、剩余受限点与过时注释，同步补全缺失原语与单元测试：

- [x] **DSL 基础设施精简与校验加固**（Stage 4A 已完成）：抽出单一参数化条件/筛选求值器消除 `evalCondition`/`evalStaticCondition` 漂移，并将 4,445 行 `interpreter.ts` 拆分为 `runtime-types.ts`、`evaluator.ts`、`cost-handler.ts`、`step-runner.ts`、`trigger-adapter.ts`；补齐 `validator.ts` 枚举/边界/互斥/`grantedTriggerIds` 交叉校验（全表 490 卡 0 错误 + 负例单测 `stage4a-dsl-infra-and-cleanup.test.ts`）；清理 `card-effects.ts` 1,500+ 行不可达死代码；修复 `eliminatedOrbsByKareninaCountThisTurn` 按次累计、`REDIRECT_ATTACK` 目标合法性校验、`DETACH_AND_MOVE_PARTNER` 移动前快照与 `EQUIPPED_ROLE_ATTACKING` 宿主 `CANNOT_GAIN_ABILITIES` 拦截（含 `sharedTurnKey` 玩家隔离与 `getEquipmentGrantedActivates` 校验）。
- [x] **补全缺失通用原语**（Stage 4A-2 已完成）：补全 `isAttacking`、`isBeingAttacked`、`isInCombat`、`wasAscendedPlay`、`enteredFromZones`、`ascendedFromAirborne`、`PARTNER_FROM_ZONE` 筛选与来源条件（`isAirborne` 及 `PR-029` 的 `ZONE_CARDS('GRAVEYARD')`、`SELF_UNDERNEATH` 已在前期就位）；新增 `uniqueCardNumbers` + `extractCoreCardNumber` 拒绝同核心卡号异画/`【冠军】`；新增 `PEEK_ZONE` + `CHOOSE_FROM_VAR` 私密查看（不走 `REVEAL_TOP`）、`ZONE_SLICE`（牌组/信号球顶部与底部固定切片）与修正 `ZONE_BOTTOM_CARD`（`SIGNAL_ORB` 取 index 0 / `DECK` 取末位）；补全 `EQUIPPED_HOST`、多张置底重排 `MOVE_CARDS.chooseOrder` 与可挂起通用 `REPLACEMENT` 原语（`enqueueOptionalReplacementDecision`、`DeclarativeReplacementSpec`、`REGISTER_REPLACEMENT` `MODIFY_DAMAGE`/`sourceCardInstanceId`/`END_OF_COMBAT` 清理及战斗破坏挂起暂停，服务 `BP01-017`/`BP02-013`/`BP02-049`/`PR-018`/`PR-021`）。
- [x] **分包精准度清零（490/490 全部精准覆盖与收尾完成）**：
  1. [x] `ST01~ST06 & BP01`（Stage 4B 已完成）：已完成 `ST01~ST06`（83 张）与 `BP01`（88 张）共 171 卡精准度修复与全卡真打单测覆盖（`stage4b-st01-st06-bp01-precision.test.ts`，100% 覆盖 171/171 卡），包含 `BP01-037` 可选 1 球或 3 球及非 DSL 公开/伤害充能、`BP01-010` 双【出】自选顺序（纠正原审计中 `BP01-058` 误记，实际 `BP01-058` 已是双【出】、`BP01-010` 为本次拆分）、`BP01-040` 标准 `activates` 数组、`BP01-051` `baseDPDelta`/`maxCurrentBaseDP`、`BP01-056` 同编号上限防空框、`BP01-031` 3.3.3.c 不中途强刷侵蚀与空候选不弹框、`BP01-002` 公开入处理区减 3 费、`ST03-003` 代价校验与禁止消除拦截、`ST03-008` 减免升变费、`ST05-008` `ownedByEquipment`、`ST05-010` 奇数 0~2 项、`ST06-002/003/006/010`、`chargeIsAbility` 与 12 张牌组底 `chooseOrder` 重排；
  2. [x] `BP02`（Stage 4C 已完成）：已完成 BP02 全部 91 卡精准度修复与全卡真打单测覆盖（`stage4c-bp02-precision.test.ts`，100% 覆盖 91/91 卡），包含 `BP02-017` 回合末自送墓触发 `BP02-015`、`BP02-020` 可选搭档与 8.13.4.a.2 防误触发、`BP02-025` `ZONE_BOTTOM_CARD` 自动取底球、`BP02-037/038` `SELF_UNDERNEATH`+`SELF_ATTACHED_EQUIP` 精准限定自身、《含英·檀心》双持装备 `EQUIPPED_HOST` (`BP02-047`)、`BP02-024` 球区重排实时切形态、`BP02-048` 单侧牺牲与 `chooseOrder`、`BP02-052` `revealPickedToProcessing` 联动 `BP01-037`、`BP02-060` `COST_LIMIT_COMPARE_OPPONENT` 含暗费上限比较、`BP02-067` `ASCEND_FROM_VAR` 额外升变税与防抵消、`BP02-028/039/043` `chooseOrder` 置底、`BP02-043/050/053/065` `chargeIsAbility`、`BP02-030` 满场自愿弃 2 堆墓、`BP02-043` 无宿主仍翻 2 张置底、清理 `BP02-009` 过时注释与消除 `BP02-004/026/050` 双洗牌，并完成 `bp02.test.ts` 适配；
  3. [x] `BP03`（Stage 4D 已完成）：已完成 BP03 全部 90 卡（含 `BP03-003【冠军】`）精准度修复与全卡真打单测覆盖（`stage4d-bp03-precision.test.ts`，100% 覆盖 90/90 卡），包含 `BP03-005` `enteredFilter`、`BP03-009` `isAirborne`、`BP03-014/015/020/021` `< 7` 边界（6 张满足 / 7 张不满足）、`BP03-013/014/016` `ZONE_SLICE` 顶位置墓、`BP03-017/037/060/072/078` `chooseOrder` 置底重排、`zone-manager`【充能自】精确正则、`BP03-027/033` `chargeIsAbility`、`BP03-028` 多《里·超刻》自选目标、`BP03-042` `EQUIP_ITEM` 清理下方牌、`BP03-051/053` `PEEK_TOP` 不入处理区与暗费可回手、`BP03-056/057/058/059/060/062/064/065` 莉莉丝自定义处理器与 `REVEAL_TOP` 公开宣费、`BP03-049/071/074` `ELIMINATED_ORB_COLOR_COUNT` 保留离区前多色计数、`BP03-025/029` `revealPickedToProcessing`、`BP03-045/046` `excludeCoreCardNumbers`，清理过时注释并完成 `bp03.test.ts` 与 `stage1b-2-cards.test.ts` 适配；
  4. [x] `BP04 & PR`（Stage 4E-1 & Stage 4E-2 已完成）：Stage 4E-1 完成 BP04 全 89 卡精准度修复与真打全覆盖（`stage4e-1-bp04-precision.test.ts`，89/89）；Stage 4E-2 完成 PR 全 49 卡精准度修复、过时受限注释清零与真打全覆盖（`stage4e-2-pr-precision.test.ts`，49/49），包含 `PR-031` `< 7` 临界与确定性 `choiceId`、`PR-014` `isBeingAttacked`+瞬时窗口、`PR-018`/`PR-021` `isInCombat`+`isAttacking`+`REGISTER_REPLACEMENT` `damageScope: 'COMBAT_DAMAGE'`（及 `PR-021` 含搭档不含下方）、`PR-019`/`024`/`039` `chooseOrder` 排底、`PR-029` `ZONE_CARDS` 仅非球洗回、`PR-030` 正常出场、`PR-033` 离顶层不再置底、`PR-034` `<艺术协会>`非角色瞬时校验+`CANNOT_DEAL_DAMAGE`、`PR-035` `clearBaseTraits` 保留后加特征、`PR-037`/`048` `chargeIsAbility`、`PR-041` `target: { kind: 'SELF' }` 变身阻挡与变回清理、`PR-042` `isInCombat`、`PR-046` `onlyWhenReferencedByAttribute: ICE`（Q&A·9）与单洗牌、`PR-048` `PEEK_ZONE` 私密看背面球、`PR-015` 失能 Q&A·3 与 `PR-006`/`008` `PEEK_TOP`，并完成 `pr.test.ts` 适配。

---

## 五、P3 性能优化、验证体系与工程债务

### 5.1 性能与架构可扩展性

- [x] **持续效果层与 490 卡查找性能优化（守住 CF Worker 10ms CPU 红线）**：已在 Stage 3C 通过帧缓存/同行动版本号缓存、`cardNumber` 及 `canPlayerIgnoreAttributeForPlay` 等索引、仅在存在光环时扫描费用区、`fastDeepClone` 快照备份与 `ZoneManager` 作用域缓存完成优化。
- [x] **服务端资源保护（Stage 3C 已完成限流与内存淘汰部分）**：CF `RoomDO.syncLobby` 仅在公开摘要变更（或 30 分钟续租窗口）时写 D1；限制 WS（RoomDO 64 KB / EchoDO 16 KB / Node Socket.IO 128 KB）与 HTTP（全局 256 KB、`POST /api/admin/cards/batch` 单独 2 MB）单包体上限；Node `Memory*Repository` 已增加可配置 FIFO 淘汰上限（保护活跃对局、活跃房间、系统预组与管理员）。
- [x] **Node 版持久化接入**（Stage 5C-1 已完成）：更新 `schema.prisma`（`DeckCard` `(deckId, cardId, imageUrl)` 异画支持、`GamePlayer` 50 卡回放快照、移除阻断游客/系统预组/历史记录的外键约束）并补齐 `Prisma*Repository` 全部缺口（`PrismaRoomRepository.create` `customId` / 批量用户格式化 / `READY` 状态流转、`PrismaDeckRepository.setCards` 异画聚合、`PrismaCardRepository.batchImport` 幂等、`PrismaGameRepository` 快照与过滤）；修正 `GameSessionManager` 持久化解析后规范 `deckId`；新增 `apps/server/src/services/storage.ts` 经 `STORAGE_DRIVER`（默认 `memory` / `prisma` / `auto`）安全切换持久化并在 `SIGINT`/`SIGTERM`/Fastify `onClose` 优雅断开连接。
- [x] **前端架构拆分与重渲染治理**（Stage 5B-1 已完成，PR #56）：拆分 `GameClient.tsx`（`useGameSocket`、`useGameHotkeys`、`HandTrayView` 触控拖拽下沉并做 rAF 节流）；补齐 `useMemo`/`useCallback` 恢复 `React.memo`；修复 `AuthProvider` 刷新清空状态及 `RoomClient` 漏 `user` 依赖；修复 `TargetingArrowOverlay` 无效重排与 `useLongPress` 定时器泄漏。

### 5.2 前端增值功能与视觉收尾

- [x] **前端增值功能**（Stage 5B-2 已完成）：接入 `costCardInstanceIds` 费用区手选点选支付 UI（含 `CostPaymentModal` 与 `BP03-080` 暗费优先校验）；双后端回放补全 `deckCardNumbers` 且 `ReplayClient.tsx` 接入真实 `GameEngine` 逐帧重演与 `GOD`/`P0`/`P1` 视角切换；对局页补充「报告规则问题」脱敏诊断导出弹窗；`combat-log.ts` 补全全部 26 种 `GameEvent` 类型并保留 100 条。
- [x] **视觉与无障碍收尾**（Stage 5B-2 已完成）：清除最后 12 处裸色/阴影；按 `design-spec.md` 补全移动端竖屏横屏提示 (`LandscapePromptOverlay`)；基于 `public/cards` 实卡取样校色 `orb-*` 三色至同等明度 (`L*≈55.5`) 并补全 `SignalOrbQueueView` 紧凑计数栏 `R`/`B`/`Y` 与形状色弱标记；在 ESLint (`no-restricted-syntax`) 与单测加入裸色值与非法 Tailwind 类回归拦截。

### 5.3 验证体系与 CI 加固

- [x] **规则与全量 71 条官方 Q&A 真打覆盖**（Stage 5A-1 已完成）：在 `stage5a-rules-and-all-qa.test.ts` 与 `official-qa.test.ts` 补齐 9.5.2/9.5.3/9.5.4、1.2.3、2.7.3、3.2.4 等条款与全部 71/71 官方 Q&A 真打用例，淘汰 `addCardModifier`/直接字段篡改，并加固 `sanitize-state.ts`、`sba-engine.ts` 与 `BP03-013`/`BP03-042` 等引擎细节。
- [x] **全 490 卡池模糊测试与全链路脱敏升级**（Stage 5A-2 已完成）：`fuzz-invariants.test.ts` 已升级至全 490 卡池（11 系列/4 类型/异画）抽样对抗，覆盖 `ACTIVATE_ABILITY`/升变/`EQUIP_ITEM`/`PERFORM_ASSIST`/非战术瞬时/自选费用与 11 类深层中途失败回滚，脱敏校验覆盖己方背面球、`opponentPendingChoice`、`pendingTriggers` 与 `sanitizeGameEventsForPlayer`。
- [x] **真实对局回放与前端交互单测补齐**（Stage 5A-2 已完成）：新增 `replay-regression.test.ts`（3 场全合法动作确定性重演及中途快照恢复）与 `apps/web/test/stage5a-interactions.test.tsx`（弹窗连续切换、三消、断线重连、`game-hotkeys.ts` 快捷键互斥），并修复 `game-store.ts` `updateGameState` 同步 `pendingChoice`。
- [x] **CI 流程加固**：`.github/workflows/ci.yml` 已补跑 `npm run typecheck` 与 `npm run build:cf-static`。
- [x] **Windows 本地 `workerd` 崩溃修复与旧测试虚标清理**（Stage 5A-1 & 5A-2 已完成）：清理 12 份旧测试虚假覆盖与 `import.meta.url` 问题；将 `apps/worker/test/e2e.workerd.test.ts` 迁移至 `unstable_startWorker` (`dev.watch: false`) 与 `fs.realpathSync.native` 长路径，消除 `src\win\fs-event.c` 崩溃并全量通过 `npm test -w @zhanshuang/worker`。

### 5.4 部署脚本与仓库卫生

- [x] 清理 `scripts/build-cf-static.mjs` 个人 CDN 硬编码与 `NEXT_PUBLIC_SERVER_URL` 污染风险（同步清理 `scripts/download-cards.mjs` 个人域名示例）；修复 `scripts/package-portable.mjs` 中文 `.bat` `'ascii'` 乱码、硬编码 Node 路径、网关 `/health`/HTTP abort/WS `upgrade` 双向清理及过期 README；新增自建生产启动脚本 `scripts/start-prod.mjs` (`npm run start:prod`) 并统一注入 `NODE_ENV=production`。（已在 Stage 5C-2 完成）
- [x] 移除 `scripts/generate-cards.mjs` / `gen-engine-cards.mjs` / `sync-card-table.mjs` / `generate-dual-mat.mjs` 及 `scripts/dev/*` 个人路径并同步更新生成模板；移除 `scripts/stress-test.mjs:52` 的 `'admin888'` 并补齐 `MULLIGAN_PHASE` 支持；补全 `.dockerignore`、修复 `docker-compose.yml` 与 `apps/web/Dockerfile` `standalone` / `apps/server/Dockerfile` 启动同步，并接通 `apps/server/src/app.ts` `CORS_ORIGIN` 白名单/通配逻辑。（已在 Stage 5C-2 完成）
- [x] 清理工作区过期未跟踪实战差异文档、将 `/wrangler.toml` 纳入 `.gitignore`、同步 `apps/server/src/app.ts` `rulesEngineVersion` 并建立官方规则/Q&A 更新同步流程（`docs/rules/rule-specification.md` §13）；远端残留的 1 个旧历史分支 (`origin/feat/cf-stage-3-frontend-r2`) 与已合并分支将于 Stage 5C-2 PR 合并后由仓库管理员统一删除。

---

## 六、合并与发布前的双端真机联机验收清单（更新版）

自建部署拉取 `main` 更新线上服务或发布 Cloudflare 线上版本前，必须完成真实双人全流程验证：

- [ ] **自建部署（Node 版，普通窗口 + 无痕窗口）**：
  - 验证游客签名凭据与登录账号隔离、密码房拦截与大厅不泄露可冒充 ID；
  - 完整打完至少 2 局，覆盖：调度、攻防/阻挡/充能决策、非战术瞬时 (`BP03-054`/`BP04-028`)、结束阶段瞬时窗与双方提示可读性；
  - 实测关键体系卡：`ST04` 突击鹰与双《荣光护盾》、《ST06》协战 (`PERFORM_ASSIST`)、《BP01》辅助机/单独装备 (`EQUIP_ITEM`)/帕瓦叠置/单张万世铭三消/赛琳娜连续弹窗、《BP02》墓地升变与替身、《BP03》誓焰浮空与万华费用区起动、《BP04》终焉与信号球升变。
- [ ] **Cloudflare 版（`wrangler dev` 本地实测）**：
  - 完成 1 局完整对战，验证对局中刷新页面后从 DO SQLite 完整恢复 `modifiers`、`timingWindow`、`endPhaseStep`、`pendingTriggers`、`activeReplacements`；
  - 实测中途断网触发「与服务器的连接已断开」横幅与自动重连恢复；
  - 验证已登录玩家在卡组页保存卡组成功同步至 D1。

---

## 七、推荐执行顺序与推进进度（Stage 0 → Stage 5）

1. **Stage 0（安全止血与卡表地基）— 已完成（PR #34）**：完成 2.1（安全/作弊止血）与 2.2（`ST04` 特征、`icon`、`BP02-028` 双空格、`【冠军】` 构筑漏洞与校验启用）。
2. **Stage 1（前端致命断链与全表关键卡止血）— 已完成（PR #35~#38）**：完成 2.3（弹窗死锁、协战/非战术瞬时/辅助机/装备/三消、CF 断线修复）与 2.4（跨优先权抢发、暗区泄密、白板/空桩/必败卡止血）。
3. **Stage 2（引擎内核闭环与双端加固）— 已完成（PR #39~#43）**：完成 3.1（触发/置换/持续层/阶段机/脱敏/确定性闭环）与 3.2（双后端一致化与防 DoS）。
4. **Stage 3（前端交互完善与性能/资源保护）— 已完成（PR #44~#46）**：完成 3.3（全区域【起】、特殊升变、移动端详情）、5.1（持续层索引缓存保 CF 10ms CPU 与服务端资源保护）与 5.3 CI 加固。
5. **Stage 4（全表 490 卡精度清零与原语重构）— 已完成（PR #47~#53）**：完成第四节基础设施拆分、缺失原语补齐及 `ST01~BP01`、`BP02`、`BP03`、`BP04`、`PR` 分包精准度收尾。
6. **Stage 5（验证补全、工程收尾与仓库卫生）**：
   - **Stage 5A（5A-1 已完成 PR #54，5A-2 当前 PR 收尾后暂停）**：完成 §5.3 全量规则条款与 71/71 官方 Q&A 真打覆盖、旧测试虚标清理、全 490 卡池 Fuzz 与确定性回放回归、`game-store`/热键交互单测及 Windows 本地 `workerd` E2E 修复。
   - **Stage 5B（5B-1 已完成 PR #56，5B-2 已完成 PR #57）**：完成 §5.1 前端架构拆分与重渲染治理，以及 §5.2 前端增值功能（`costCardInstanceIds` UI、双后端回放 `deckCardNumbers` 与真实 `ReplayClient`、「报告规则问题」入口、`combatLogs` 全 26 事件补全）与视觉/无障碍收尾。
   - **Stage 5C（Stage 5C-1 PR #58 已完成，Stage 5C-2 已完成代码与工程收尾）**：Stage 5C-1 已完成 §5.1 Node 版 Prisma/PostgreSQL 持久化接入（默认保留内存模式零回归）；Stage 5C-2 已完成 §5.4 部署脚本/Docker/仓库卫生/规则同步流程收口（PR 合并后由管理员清理远端残留分支），待执行 **第六节双端真机联机验收**。
