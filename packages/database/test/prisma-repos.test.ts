import { describe, it, expect } from 'vitest';
import { CardTypeEnum, ElementAttributeEnum, PrismaClient, Role, RoomStatus } from '@prisma/client';
import {
  PrismaUserRepository,
  PrismaCardRepository,
  PrismaDeckRepository,
  PrismaRoomRepository,
  PrismaGameRepository,
} from '../src/repositories/prisma-repos.js';
import { OFFICIAL_SEED_CARDS } from '../src/seed/official-cards.js';

function prismaError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

interface MockStore {
  users: any[];
  cards: any[];
  cardVersions: any[];
  decks: any[];
  deckCards: any[];
  rooms: any[];
  roomPlayers: any[];
  games: any[];
  gamePlayers: any[];
  gameActions: any[];
  gameEvents: any[];
}

/**
 * 轻量级有状态内存 Mock PrismaClient：
 * 严格校验唯一键 (P2002) 与缺失记录 (P2025)，用于脱离外部数据库独立验证全部 5 个 Prisma 仓储逻辑。
 */
function createMockPrismaClient(): { prisma: PrismaClient; store: MockStore } {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const store: MockStore = {
    users: [],
    cards: [],
    cardVersions: [],
    decks: [],
    deckCards: [],
    rooms: [],
    roomPlayers: [],
    games: [],
    gamePlayers: [],
    gameActions: [],
    gameEvents: [],
  };

  const matchCardWhere = (card: any, where: Record<string, any> = {}): boolean => {
    if (where.id !== undefined && card.id !== where.id) return false;
    if (where.cardNumber !== undefined) {
      if (typeof where.cardNumber === 'string' && card.cardNumber !== where.cardNumber) return false;
      if (where.cardNumber?.in && !where.cardNumber.in.includes(card.cardNumber)) return false;
    }
    if (where.isActive !== undefined && card.isActive !== where.isActive) return false;
    if (where.cardType !== undefined && card.cardType !== where.cardType) return false;
    if (where.attribute !== undefined && card.attribute !== where.attribute) return false;
    if (where.cost !== undefined && card.cost !== where.cost) return false;
    if (Array.isArray(where.OR)) {
      const matched = where.OR.some((clause: any) => {
        if (clause.name?.contains) {
          return String(card.name).toLowerCase().includes(String(clause.name.contains).toLowerCase());
        }
        if (clause.cardNumber?.contains) {
          return String(card.cardNumber).toLowerCase().includes(String(clause.cardNumber.contains).toLowerCase());
        }
        if (clause.rulesText?.contains) {
          return String(card.rulesText).toLowerCase().includes(String(clause.rulesText.contains).toLowerCase());
        }
        return false;
      });
      if (!matched) return false;
    }
    return true;
  };

  const attachDeckRelations = (deck: any, include?: any) => {
    const base = { ...deck };
    if (include?.cards) {
      const cards = store.deckCards
        .filter((dc) => dc.deckId === deck.id)
        .map((dc) => ({
          ...dc,
          ...(include.cards?.include?.card
            ? { card: store.cards.find((c) => c.id === dc.cardId) ?? null }
            : {}),
        }));
      base.cards = cards;
    }
    return base;
  };

  const attachRoomRelations = (room: any, include?: any) => {
    const base = { ...room };
    if (include?.players) {
      base.players = store.roomPlayers.filter((p) => p.roomId === room.id).map((p) => ({ ...p }));
    }
    return base;
  };

  const client: any = {
    user: {
      findUnique: async ({ where }: any) => {
        if (where.id !== undefined) return store.users.find((u) => u.id === where.id) ?? null;
        if (where.username !== undefined) return store.users.find((u) => u.username === where.username) ?? null;
        return null;
      },
      findMany: async ({ where }: any = {}) => {
        if (where?.id?.in) {
          return store.users.filter((u) => where.id.in.includes(u.id)).map((u) => ({ ...u }));
        }
        return store.users.map((u) => ({ ...u }));
      },
      create: async ({ data }: any) => {
        if (store.users.some((u) => u.username === data.username)) {
          throw prismaError('P2002', 'Unique constraint failed on username');
        }
        const now = new Date();
        const row = {
          id: data.id ?? nextId('user'),
          username: data.username,
          passwordHash: data.passwordHash,
          nickname: data.nickname,
          avatarUrl: data.avatarUrl ?? null,
          role: data.role ?? Role.USER,
          createdAt: now,
          updatedAt: now,
        };
        store.users.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const idx = store.users.findIndex((u) => u.id === where.id);
        if (idx === -1) {
          throw prismaError('P2025', 'Record to update not found');
        }
        const next = { ...store.users[idx], updatedAt: new Date() };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) next[k] = v;
        }
        store.users[idx] = next;
        return { ...next };
      },
    },

    card: {
      findUnique: async ({ where }: any) => {
        if (where.id !== undefined) return store.cards.find((c) => c.id === where.id) ?? null;
        if (where.cardNumber !== undefined) return store.cards.find((c) => c.cardNumber === where.cardNumber) ?? null;
        return null;
      },
      findUniqueOrThrow: async ({ where }: any) => {
        const found = await client.card.findUnique({ where });
        if (!found) throw prismaError('P2025', 'Card not found');
        return found;
      },
      findMany: async ({ where, skip = 0, take, orderBy }: any = {}) => {
        let rows = store.cards.filter((c) => matchCardWhere(c, where));
        if (orderBy?.cardNumber === 'asc') {
          rows = [...rows].sort((a, b) => a.cardNumber.localeCompare(b.cardNumber));
        }
        const sliced = take !== undefined ? rows.slice(skip, skip + take) : rows.slice(skip);
        return sliced.map((c) => ({ ...c }));
      },
      count: async ({ where }: any = {}) => {
        return store.cards.filter((c) => matchCardWhere(c, where)).length;
      },
      create: async ({ data }: any) => {
        if (store.cards.some((c) => c.cardNumber === data.cardNumber)) {
          throw prismaError('P2002', 'Unique constraint failed on cardNumber');
        }
        const now = new Date();
        const row = {
          id: data.id ?? nextId('card'),
          cardNumber: data.cardNumber,
          name: data.name,
          cardType: data.cardType,
          attribute: data.attribute,
          cost: data.cost,
          basePP: data.basePP ?? null,
          baseDP: data.baseDP ?? null,
          signalOrb: data.signalOrb ?? null,
          traits: [...(data.traits ?? [])],
          isInstant: data.isInstant ?? false,
          imageUrl: data.imageUrl ?? null,
          rulesText: data.rulesText,
          flavorText: data.flavorText ?? null,
          isActive: data.isActive ?? true,
          currentVersion: data.currentVersion ?? 1,
          createdAt: now,
          updatedAt: now,
        };
        store.cards.push(row);
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const idx = store.cards.findIndex((c) => c.id === where.id);
        if (idx === -1) throw prismaError('P2025', 'Card not found');
        const next = { ...store.cards[idx], updatedAt: new Date() };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) next[k] = v;
        }
        store.cards[idx] = next;
        return { ...next };
      },
    },

    cardVersion: {
      findMany: async ({ where, orderBy }: any = {}) => {
        let rows = store.cardVersions.filter((v) => !where?.cardId || v.cardId === where.cardId);
        if (orderBy?.versionNumber === 'asc') {
          rows = [...rows].sort((a, b) => a.versionNumber - b.versionNumber);
        } else if (orderBy?.versionNumber === 'desc') {
          rows = [...rows].sort((a, b) => b.versionNumber - a.versionNumber);
        }
        return rows.map((v) => ({ ...v }));
      },
      create: async ({ data }: any) => {
        if (
          store.cardVersions.some(
            (v) => v.cardId === data.cardId && v.versionNumber === data.versionNumber
          )
        ) {
          throw prismaError('P2002', 'Unique constraint failed on cardId_versionNumber');
        }
        const row = {
          id: nextId('cv'),
          cardId: data.cardId,
          versionNumber: data.versionNumber,
          snapshotData: data.snapshotData,
          createdAt: new Date(),
        };
        store.cardVersions.push(row);
        return { ...row };
      },
    },

    deck: {
      findUnique: async ({ where, include }: any) => {
        const deck = store.decks.find((d) => d.id === where.id);
        return deck ? attachDeckRelations(deck, include) : null;
      },
      findMany: async ({ where, include, orderBy }: any = {}) => {
        let rows = store.decks.filter((d) => !where?.userId || d.userId === where.userId);
        if (orderBy?.updatedAt === 'desc') {
          rows = [...rows].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        }
        return rows.map((d) => attachDeckRelations(d, include));
      },
      create: async ({ data, include }: any) => {
        const now = new Date();
        const row = {
          id: data.id ?? nextId('deck'),
          userId: data.userId,
          name: data.name,
          description: data.description ?? null,
          isValid: data.isValid ?? false,
          validationLog: data.validationLog ?? null,
          createdAt: now,
          updatedAt: now,
        };
        store.decks.push(row);
        return attachDeckRelations(row, include);
      },
      update: async ({ where, data, include }: any) => {
        const idx = store.decks.findIndex((d) => d.id === where.id);
        if (idx === -1) throw prismaError('P2025', 'Deck not found');
        const next = { ...store.decks[idx], updatedAt: new Date() };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) next[k] = v;
        }
        store.decks[idx] = next;
        return attachDeckRelations(next, include);
      },
      delete: async ({ where }: any) => {
        const idx = store.decks.findIndex((d) => d.id === where.id);
        if (idx === -1) throw prismaError('P2025', 'Deck not found');
        const [removed] = store.decks.splice(idx, 1);
        store.deckCards = store.deckCards.filter((dc) => dc.deckId !== where.id);
        return removed;
      },
    },

    deckCard: {
      deleteMany: async ({ where }: any) => {
        const before = store.deckCards.length;
        store.deckCards = store.deckCards.filter((dc) => dc.deckId !== where.deckId);
        return { count: before - store.deckCards.length };
      },
      create: async ({ data }: any) => {
        const imageUrl = data.imageUrl ?? '';
        if (
          store.deckCards.some(
            (dc) => dc.deckId === data.deckId && dc.cardId === data.cardId && dc.imageUrl === imageUrl
          )
        ) {
          throw prismaError('P2002', 'Unique constraint failed on deckId_cardId_imageUrl');
        }
        const row = {
          id: nextId('dc'),
          deckId: data.deckId,
          cardId: data.cardId,
          count: data.count ?? 1,
          imageUrl,
        };
        store.deckCards.push(row);
        return { ...row };
      },
      createMany: async ({ data }: any) => {
        for (const item of data) {
          await client.deckCard.create({ data: item });
        }
        return { count: data.length };
      },
    },

    room: {
      findUnique: async ({ where, include }: any) => {
        const room =
          where.id !== undefined
            ? store.rooms.find((r) => r.id === where.id)
            : where.roomCode !== undefined
              ? store.rooms.find((r) => r.roomCode === where.roomCode)
              : undefined;
        return room ? attachRoomRelations(room, include) : null;
      },
      findMany: async ({ where, include, orderBy }: any = {}) => {
        let rows = store.rooms.filter((r) => {
          if (where?.status?.in) return where.status.in.includes(r.status);
          return true;
        });
        if (orderBy?.createdAt === 'desc') {
          rows = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        return rows.map((r) => attachRoomRelations(r, include));
      },
      create: async ({ data, include }: any) => {
        if (store.rooms.some((r) => r.roomCode === data.roomCode)) {
          throw prismaError('P2002', 'Unique constraint failed on roomCode');
        }
        const now = new Date();
        const row = {
          id: data.id ?? nextId('room'),
          roomCode: data.roomCode,
          title: data.title,
          passwordHash: data.passwordHash ?? null,
          creatorId: data.creatorId,
          status: data.status ?? RoomStatus.WAITING,
          createdAt: now,
          updatedAt: now,
        };
        store.rooms.push(row);
        if (data.players?.create) {
          await client.roomPlayer.create({
            data: { ...data.players.create, roomId: row.id },
          });
        }
        return attachRoomRelations(row, include);
      },
      update: async ({ where, data, include }: any) => {
        const idx = store.rooms.findIndex((r) => r.id === where.id);
        if (idx === -1) throw prismaError('P2025', 'Room not found');
        const next = { ...store.rooms[idx], updatedAt: new Date() };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) next[k] = v;
        }
        store.rooms[idx] = next;
        return attachRoomRelations(next, include);
      },
    },

    roomPlayer: {
      findMany: async ({ where }: any = {}) => {
        return store.roomPlayers
          .filter((p) => !where?.roomId || p.roomId === where.roomId)
          .map((p) => ({ ...p }));
      },
      create: async ({ data }: any) => {
        if (
          store.roomPlayers.some(
            (p) => p.roomId === data.roomId && (p.userId === data.userId || p.seatIndex === data.seatIndex)
          )
        ) {
          throw prismaError('P2002', 'Unique constraint failed on roomPlayer');
        }
        const row = {
          id: nextId('rp'),
          roomId: data.roomId,
          userId: data.userId,
          seatIndex: data.seatIndex,
          isReady: data.isReady ?? false,
          joinedAt: new Date(),
        };
        store.roomPlayers.push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const p of store.roomPlayers) {
          if (
            (where.roomId === undefined || p.roomId === where.roomId) &&
            (where.userId === undefined || p.userId === where.userId)
          ) {
            if (data.isReady !== undefined) p.isReady = data.isReady;
            count++;
          }
        }
        return { count };
      },
      deleteMany: async ({ where }: any) => {
        const before = store.roomPlayers.length;
        store.roomPlayers = store.roomPlayers.filter(
          (p) => !(p.roomId === where.roomId && p.userId === where.userId)
        );
        return { count: before - store.roomPlayers.length };
      },
    },

    game: {
      findUnique: async ({ where, include }: any) => {
        const game = store.games.find((g) => g.id === where.id);
        if (!game) return null;
        const base = { ...game };
        if (include?.players) {
          base.players = store.gamePlayers.filter((p) => p.gameId === game.id).map((p) => ({ ...p }));
        }
        return base;
      },
      findMany: async ({ where, take, orderBy }: any = {}) => {
        let rows = store.games.filter((g) => {
          if (where?.finishedAt?.not === null) {
            return g.finishedAt !== null && g.finishedAt !== undefined;
          }
          return true;
        });
        if (orderBy?.startedAt === 'desc') {
          rows = [...rows].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
        }
        if (take !== undefined) rows = rows.slice(0, take);
        return rows.map((g) => ({ ...g }));
      },
      create: async ({ data }: any) => {
        const row = {
          id: data.id ?? nextId('game'),
          roomId: data.roomId,
          rngSeed: data.rngSeed,
          winnerUserId: data.winnerUserId ?? null,
          isDraw: data.isDraw ?? false,
          finishReason: data.finishReason ?? null,
          startedAt: new Date(),
          finishedAt: null,
        };
        store.games.push(row);
        if (Array.isArray(data.players?.createMany?.data)) {
          for (const p of data.players.createMany.data) {
            if (store.gamePlayers.some((gp) => gp.gameId === row.id && gp.userId === p.userId)) {
              throw prismaError('P2002', 'Unique constraint failed on gameId_userId');
            }
            store.gamePlayers.push({
              id: nextId('gp'),
              gameId: row.id,
              userId: p.userId,
              deckId: p.deckId,
              seatOrder: p.seatOrder,
              deckCardNumbers: [...(p.deckCardNumbers ?? [])],
              deckCardImageUrls: [...(p.deckCardImageUrls ?? [])],
            });
          }
        }
        return { ...row };
      },
      update: async ({ where, data }: any) => {
        const idx = store.games.findIndex((g) => g.id === where.id);
        if (idx === -1) throw prismaError('P2025', 'Game not found');
        const next = { ...store.games[idx] };
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) next[k] = v;
        }
        store.games[idx] = next;
        return { ...next };
      },
    },

    gameActionRecord: {
      findMany: async ({ where, orderBy }: any = {}) => {
        let rows = store.gameActions.filter((a) => !where?.gameId || a.gameId === where.gameId);
        if (orderBy?.seq === 'asc') rows = [...rows].sort((a, b) => a.seq - b.seq);
        return rows.map((a) => ({ ...a }));
      },
      create: async ({ data }: any) => {
        const row = { id: nextId('act'), ...data, timestamp: new Date() };
        store.gameActions.push(row);
        return { ...row };
      },
    },

    gameEventRecord: {
      findMany: async ({ where, orderBy }: any = {}) => {
        let rows = store.gameEvents.filter((e) => !where?.gameId || e.gameId === where.gameId);
        if (orderBy?.seq === 'asc') rows = [...rows].sort((a, b) => a.seq - b.seq);
        return rows.map((e) => ({ ...e }));
      },
      create: async ({ data }: any) => {
        const row = { id: nextId('evt'), ...data, timestamp: new Date() };
        store.gameEvents.push(row);
        return { ...row };
      },
    },

    $transaction: async (fn: (tx: any) => Promise<any>) => fn(client),
    $connect: async () => {},
    $disconnect: async () => {},
  };

  return { prisma: client as PrismaClient, store };
}

describe('Prisma Repositories (Mocked PrismaClient 仓储行为验证)', () => {
  it('1. PrismaDeckRepository: 支持同卡多异画共存、重复 (cardId, imageUrl) 数量累加、imageUrl 映射及 P2025 安全删除', async () => {
    const { prisma, store } = createMockPrismaClient();
    const cardRepo = new PrismaCardRepository(prisma);
    const deckRepo = new PrismaDeckRepository(prisma);

    const st01001 = await cardRepo.create(OFFICIAL_SEED_CARDS.find((c) => c.cardNumber === 'ST01-001')!);
    const st01012 = await cardRepo.create(OFFICIAL_SEED_CARDS.find((c) => c.cardNumber === 'ST01-012')!);

    const sysDeck = await deckRepo.create('system', '官方预组 ST01', '包含异画卡', 'deck-1791110685763');
    expect(sysDeck.id).toBe('deck-1791110685763');
    expect(sysDeck.userId).toBe('system');

    const updated = await deckRepo.setCards(
      sysDeck.id,
      [
        { cardId: st01001.id, count: 1, imageUrl: '/cards/ST01-R_ST01-001R★★.png' },
        { cardId: st01001.id, count: 1, imageUrl: '/cards/ST01-R_ST01-001R★.png' },
        { cardId: st01001.id, count: 1, imageUrl: '/cards/ST01-R_ST01-001R★.png' },
        { cardId: st01012.id, count: 2 },
        { cardId: st01012.id, count: 2 },
      ],
      true,
      '异画校验通过'
    );

    expect(updated.isValid).toBe(true);
    expect(updated.cards).toHaveLength(3);
    expect(store.deckCards).toHaveLength(3);

    const twoStar = updated.cards.find((c) => c.imageUrl === '/cards/ST01-R_ST01-001R★★.png');
    const oneStar = updated.cards.find((c) => c.imageUrl === '/cards/ST01-R_ST01-001R★.png');
    const defaultImg = updated.cards.find((c) => c.cardId === st01012.id);
    expect(twoStar?.count).toBe(1);
    expect(oneStar?.count).toBe(2);
    expect(defaultImg?.count).toBe(4);
    expect(defaultImg?.imageUrl).toBe(st01012.imageUrl);

    const fetched = await deckRepo.findById(sysDeck.id);
    expect(fetched).not.toBeNull();
    expect(fetched!.cards).toHaveLength(3);
    expect(fetched!.cards.find((c) => c.cardId === st01012.id)?.imageUrl).toBe(st01012.imageUrl);

    expect(await deckRepo.delete('non-existent-deck')).toBe(false);
    expect(await deckRepo.delete(sysDeck.id)).toBe(true);
    expect(await deckRepo.findById(sysDeck.id)).toBeNull();
  });

  it('2. PrismaRoomRepository: customId 建房、注册用户与游客混合格式化、addPlayer 幂等与 READY 状态流转', async () => {
    const { prisma } = createMockPrismaClient();
    const userRepo = new PrismaUserRepository(prisma);
    const roomRepo = new PrismaRoomRepository(prisma);

    const regUser = await userRepo.create('alice', 'hash-a', '灰鸦·露西亚');
    const guestId = 'guest_abcdef123456';

    const room = await roomRepo.create(regUser.id, '训练房', 'RM1001', 'pw-hash', 'custom-room-1');
    expect(room.id).toBe('custom-room-1');
    expect(room.status).toBe(RoomStatus.WAITING);
    expect(room.players).toHaveLength(1);
    expect(room.players[0]!.username).toBe('alice');
    expect(room.players[0]!.nickname).toBe('灰鸦·露西亚');

    // 游客加入 + 重复加入幂等不触发 P2002
    const joined = await roomRepo.addPlayer(room.id, guestId, 1);
    expect(joined.players).toHaveLength(2);
    const guestPlayer = joined.players.find((p) => p.userId === guestId)!;
    expect(guestPlayer.username).toBe('');
    expect(guestPlayer.nickname).toBe('');
    expect(guestPlayer.avatarUrl).toBeUndefined();

    const dupJoined = await roomRepo.addPlayer(room.id, guestId, 0);
    expect(dupJoined.players).toHaveLength(2);

    const waitingList = await roomRepo.listWaitingRooms();
    expect(waitingList).toHaveLength(1);
    expect(waitingList[0]!.players.find((p) => p.userId === regUser.id)?.nickname).toBe('灰鸦·露西亚');
    expect(waitingList[0]!.players.find((p) => p.userId === guestId)?.nickname).toBe('');

    // 双方准备流转 WAITING <-> READY
    const r1 = await roomRepo.setPlayerReady(room.id, regUser.id, true);
    expect(r1.status).toBe(RoomStatus.WAITING);
    const r2 = await roomRepo.setPlayerReady(room.id, guestId, true);
    expect(r2.status).toBe(RoomStatus.READY);

    const r3 = await roomRepo.setPlayerReady(room.id, guestId, false);
    expect(r3.status).toBe(RoomStatus.WAITING);

    // PLAYING / FINISHED / CLOSED 状态下 setPlayerReady 不覆盖房间状态
    await roomRepo.updateStatus(room.id, RoomStatus.PLAYING);
    const duringPlay = await roomRepo.setPlayerReady(room.id, guestId, true);
    expect(duringPlay.status).toBe(RoomStatus.PLAYING);

    await expect(roomRepo.addPlayer('missing-room', guestId, 0)).rejects.toThrow('房间不存在');
    await expect(roomRepo.removePlayer('missing-room', guestId)).rejects.toThrow('房间不存在');
  });

  it('3. PrismaUserRepository: update 在 P2025 记录不存在时返回 null', async () => {
    const { prisma } = createMockPrismaClient();
    const userRepo = new PrismaUserRepository(prisma);

    const created = await userRepo.create('bob', 'hash-b', '鲍勃');
    const updated = await userRepo.update(created.id, { nickname: '鲍勃·改' });
    expect(updated?.nickname).toBe('鲍勃·改');

    const missing = await userRepo.update('non-existent-user', { nickname: '无' });
    expect(missing).toBeNull();
  });

  it('4. PrismaCardRepository: batchImport 全表幂等不重复生成 CardVersion，变更时升版且 getVersions 升序返回', async () => {
    const { prisma, store } = createMockPrismaClient();
    const cardRepo = new PrismaCardRepository(prisma);

    const first = await cardRepo.batchImport(OFFICIAL_SEED_CARDS);
    expect(first).toEqual({ importedCount: OFFICIAL_SEED_CARDS.length, updatedCount: 0 });
    expect(store.cardVersions).toHaveLength(OFFICIAL_SEED_CARDS.length);

    // 重复导入全量官方卡表 -> 0 更新、0 新增版本行
    const second = await cardRepo.batchImport(OFFICIAL_SEED_CARDS);
    expect(second).toEqual({ importedCount: 0, updatedCount: 0 });
    expect(store.cardVersions).toHaveLength(OFFICIAL_SEED_CARDS.length);

    // 修改其中一张卡的规则文本后再导入 -> 仅更新这 1 张并升至版本 2
    const modified = OFFICIAL_SEED_CARDS.map((c, idx) =>
      idx === 0 ? { ...c, rulesText: `${c.rulesText}（勘误）` } : c
    );
    const third = await cardRepo.batchImport(modified);
    expect(third).toEqual({ importedCount: 0, updatedCount: 1 });
    expect(store.cardVersions).toHaveLength(OFFICIAL_SEED_CARDS.length + 1);

    const firstCard = (await cardRepo.findByCardNumber(OFFICIAL_SEED_CARDS[0]!.cardNumber))!;
    expect(firstCard.currentVersion).toBe(2);
    const versions = await cardRepo.getVersions(firstCard.id);
    expect(versions.map((v) => v.versionNumber)).toEqual([1, 2]);

    // 验证筛选查询依然可用
    const filtered = await cardRepo.findMany({
      cardType: CardTypeEnum.ROLE,
      attribute: ElementAttributeEnum.ICE,
    });
    expect(filtered.cards.every((c) => c.cardType === CardTypeEnum.ROLE)).toBe(true);
  });

  it('5. PrismaGameRepository: 持久化 deckCardNumbers/deckCardImageUrls 快照、listGames 排除未完局、getReplayData 返回快照', async () => {
    const { prisma } = createMockPrismaClient();
    const roomRepo = new PrismaRoomRepository(prisma);
    const gameRepo = new PrismaGameRepository(prisma);

    await roomRepo.create('guest_p1', '对战房1', 'GM0001', undefined, 'room-g1');
    await roomRepo.create('guest_p2', '对战房2', 'GM0002', undefined, 'room-g2');

    const p1Numbers = Array.from({ length: 50 }, () => 'ST01-001');
    const p1Images = Array.from({ length: 50 }, () => '/cards/ST01-R_ST01-001R★★.png');
    const p2Numbers = Array.from({ length: 50 }, () => 'ST02-001');
    const p2Images = Array.from({ length: 50 }, () => '/cards/ST02-001.png');

    await gameRepo.createGame(
      'room-g1',
      BigInt(11111),
      [
        {
          userId: 'guest_p1',
          deckId: 'deck-1791110685763',
          seatOrder: 0,
          deckCardNumbers: p1Numbers,
          deckCardImageUrls: p1Images,
        },
        {
          userId: 'guest_p2',
          deckId: 'deleted-custom-deck',
          seatOrder: 1,
          deckCardNumbers: p2Numbers,
          deckCardImageUrls: p2Images,
        },
      ],
      'game-unfinished'
    );

    await gameRepo.createGame(
      'room-g2',
      BigInt(22222),
      [
        {
          userId: 'guest_p1',
          deckId: 'deck-1791110685763',
          seatOrder: 0,
          deckCardNumbers: p1Numbers,
          deckCardImageUrls: p1Images,
        },
        {
          userId: 'guest_p2',
          deckId: 'deck-st02',
          seatOrder: 1,
          deckCardNumbers: p2Numbers,
          deckCardImageUrls: p2Images,
        },
      ],
      'game-finished'
    );
    await gameRepo.recordAction('game-finished', 1, 'guest_p1', 'SURRENDER', {});
    await gameRepo.recordEvent('game-finished', 1, 'GAME_ENDED', { winnerId: 'guest_p2' });
    await gameRepo.finishGame('game-finished', 'guest_p2', false, '投降');

    const history = await gameRepo.listGames(10);
    expect(history).toHaveLength(1);
    expect(history[0]!.id).toBe('game-finished');

    const replay = await gameRepo.getReplayData('game-finished');
    expect(replay).not.toBeNull();
    expect(replay!.players).toHaveLength(2);
    expect(replay!.players![0]!.deckCardNumbers).toHaveLength(50);
    expect(replay!.players![0]!.deckCardImageUrls![0]).toBe('/cards/ST01-R_ST01-001R★★.png');
    expect(replay!.players![1]!.deckId).toBe('deck-st02');
    expect(replay!.actions).toHaveLength(1);
    expect(replay!.events).toHaveLength(1);
  });
});
