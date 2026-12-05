import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  MemoryCardRepository,
  MemoryDeckRepository,
  MemoryGameRepository,
  MemoryRoomRepository,
  MemoryUserRepository,
  OFFICIAL_SEED_CARDS,
  PrismaCardRepository,
  PrismaDeckRepository,
  PrismaGameRepository,
  PrismaRoomRepository,
  PrismaUserRepository,
} from '@zhanshuang/database';
import { OFFICIAL_STARTER_DECKS } from '@zhanshuang/game-rules';
import { createRepositoriesFromEnv, PrismaClientLike } from '../src/services/storage.js';
import { GameSessionManager } from '../src/services/game-session-manager.js';
import { createServerApp } from '../src/app.js';

describe('Storage Driver & GameSessionManager Deck ID Resolution (持久化切换与卡组 ID 收口)', () => {
  const originalStorageDriver = process.env.STORAGE_DRIVER;
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (originalStorageDriver === undefined) {
      delete process.env.STORAGE_DRIVER;
    } else {
      process.env.STORAGE_DRIVER = originalStorageDriver;
    }

    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    vi.restoreAllMocks();
  });

  it('1. 默认 STORAGE_DRIVER 未配置或为 memory 时返回 Memory*Repository', async () => {
    delete process.env.STORAGE_DRIVER;
    delete process.env.DATABASE_URL;

    const storage = await createRepositoriesFromEnv();
    expect(storage.driver).toBe('memory');
    expect(storage.cardRepo).toBeInstanceOf(MemoryCardRepository);
    expect(storage.deckRepo).toBeInstanceOf(MemoryDeckRepository);
    expect(storage.roomRepo).toBeInstanceOf(MemoryRoomRepository);
    expect(storage.gameRepo).toBeInstanceOf(MemoryGameRepository);
    expect(storage.userRepo).toBeInstanceOf(MemoryUserRepository);
    await expect(storage.disconnect()).resolves.toBeUndefined();
  });

  it('2. STORAGE_DRIVER=prisma 缺少 DATABASE_URL 时抛出明确中文错误', async () => {
    process.env.STORAGE_DRIVER = 'prisma';
    delete process.env.DATABASE_URL;

    await expect(createRepositoriesFromEnv()).rejects.toThrow('DATABASE_URL');
  });

  it('3. STORAGE_DRIVER=prisma 且数据库可达时返回 Prisma*Repository 并支持 disconnect', async () => {
    const connectMock = vi.fn(async () => {});
    const disconnectMock = vi.fn(async () => {});
    const fakeClient: PrismaClientLike = {
      $connect: connectMock,
      $disconnect: disconnectMock,
    };

    const storage = await createRepositoriesFromEnv({
      storageDriver: 'prisma',
      databaseUrl: 'postgresql://postgres:secret@localhost:5432/zhanshuang_tcg',
      prismaClientFactory: () => fakeClient,
    });

    expect(storage.driver).toBe('prisma');
    expect(connectMock).toHaveBeenCalledTimes(1);
    expect(storage.cardRepo).toBeInstanceOf(PrismaCardRepository);
    expect(storage.deckRepo).toBeInstanceOf(PrismaDeckRepository);
    expect(storage.roomRepo).toBeInstanceOf(PrismaRoomRepository);
    expect(storage.gameRepo).toBeInstanceOf(PrismaGameRepository);
    expect(storage.userRepo).toBeInstanceOf(PrismaUserRepository);

    await storage.disconnect();
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it('4. STORAGE_DRIVER=prisma 连接失败时清理客户端并拒绝启动', async () => {
    const connectMock = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const disconnectMock = vi.fn(async () => {});

    await expect(
      createRepositoriesFromEnv({
        storageDriver: 'prisma',
        databaseUrl: 'postgresql://postgres:secret@localhost:5432/zhanshuang_tcg',
        prismaClientFactory: () => ({
          $connect: connectMock,
          $disconnect: disconnectMock,
        }),
      })
    ).rejects.toThrow('连接 PostgreSQL 数据库失败');
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it('5. STORAGE_DRIVER=auto 数据库不可达时打印中文警告并安全降级为 Memory*Repository', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const disconnectMock = vi.fn(async () => {});

    const storage = await createRepositoriesFromEnv({
      storageDriver: 'auto',
      databaseUrl: 'postgresql://postgres:secret@localhost:5432/zhanshuang_tcg',
      prismaClientFactory: () => ({
        $connect: async () => {
          throw new Error('connection refused');
        },
        $disconnect: disconnectMock,
      }),
    });

    expect(storage.driver).toBe('memory');
    expect(storage.cardRepo).toBeInstanceOf(MemoryCardRepository);
    expect(disconnectMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toContain('已自动降级为内存存储模式');
  });

  it('6. 不支持的 STORAGE_DRIVER 抛出明确错误', async () => {
    await expect(createRepositoriesFromEnv({ storageDriver: 'sqlite' })).rejects.toThrow(
      '不支持的存储驱动配置'
    );
  });

  it('7. createServerApp 默认返回 storageDriver=memory，且启用 prisma 时完成种库并在 close 时调用 disconnect', async () => {
    const defaultApp = await createServerApp();
    try {
      expect(defaultApp.storageDriver).toBe('memory');
    } finally {
      defaultApp.io.close();
      await defaultApp.fastify.close();
    }

    let idSeq = 1;
    const cards: any[] = [];
    const cardVersions: any[] = [];
    const users: any[] = [];
    const decks: any[] = [];
    const deckCards: any[] = [];
    const connectMock = vi.fn(async () => {});
    const disconnectMock = vi.fn(async () => {});

    const mockPrisma: PrismaClientLike = {
      $connect: connectMock,
      $disconnect: disconnectMock,
      $transaction: async (fn: (tx: any) => Promise<any>) => fn(mockPrisma),
      card: {
        findUnique: async ({ where }: any) =>
          cards.find((c) => (where.id ? c.id === where.id : c.cardNumber === where.cardNumber)) ?? null,
        findMany: async ({ where, take }: any = {}) => {
          let rows = cards;
          if (where?.cardNumber?.in) {
            rows = rows.filter((c) => where.cardNumber.in.includes(c.cardNumber));
          }
          if (where?.isActive !== undefined) {
            rows = rows.filter((c) => c.isActive === where.isActive);
          }
          return take !== undefined ? rows.slice(0, take) : rows;
        },
        count: async ({ where }: any = {}) =>
          where?.isActive !== undefined ? cards.filter((c) => c.isActive === where.isActive).length : cards.length,
        create: async ({ data }: any) => {
          const row = {
            id: `c-${idSeq++}`,
            ...data,
            isInstant: data.isInstant ?? false,
            isActive: true,
            currentVersion: data.currentVersion ?? 1,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          cards.push(row);
          return row;
        },
      },
      cardVersion: {
        create: async ({ data }: any) => {
          const row = { id: `cv-${idSeq++}`, ...data, createdAt: new Date() };
          cardVersions.push(row);
          return row;
        },
      },
      user: {
        findUnique: async ({ where }: any) =>
          users.find((u) => (where.id ? u.id === where.id : u.username === where.username)) ?? null,
        create: async ({ data }: any) => {
          const row = { id: `u-${idSeq++}`, ...data, createdAt: new Date(), updatedAt: new Date() };
          users.push(row);
          return row;
        },
      },
      deck: {
        findUnique: async ({ where }: any) => {
          const d = decks.find((item) => item.id === where.id);
          if (!d) return null;
          return {
            ...d,
            cards: deckCards
              .filter((dc) => dc.deckId === d.id)
              .map((dc) => ({ ...dc, card: cards.find((c) => c.id === dc.cardId) })),
          };
        },
        create: async ({ data }: any) => {
          const row = {
            id: data.id ?? `d-${idSeq++}`,
            userId: data.userId,
            name: data.name,
            description: data.description ?? null,
            isValid: false,
            validationLog: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          decks.push(row);
          return { ...row, cards: [] };
        },
        update: async ({ where, data }: any) => {
          const d = decks.find((item) => item.id === where.id);
          if (d) Object.assign(d, data, { updatedAt: new Date() });
          return {
            ...d,
            cards: deckCards
              .filter((dc) => dc.deckId === where.id)
              .map((dc) => ({ ...dc, card: cards.find((c) => c.id === dc.cardId) })),
          };
        },
      },
      deckCard: {
        deleteMany: async ({ where }: any) => {
          for (let i = deckCards.length - 1; i >= 0; i--) {
            if (deckCards[i]!.deckId === where.deckId) deckCards.splice(i, 1);
          }
          return { count: 0 };
        },
        createMany: async ({ data }: any) => {
          for (const item of data) {
            const exists = deckCards.some(
              (dc) => dc.deckId === item.deckId && dc.cardId === item.cardId && dc.imageUrl === item.imageUrl
            );
            if (exists) {
              throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
            }
            deckCards.push({ id: `dc-${idSeq++}`, ...item });
          }
          return { count: data.length };
        },
      },
    };

    const prismaApp = await createServerApp({
      storageDriver: 'prisma',
      databaseUrl: 'postgresql://postgres:secret@localhost:5432/zhanshuang_tcg',
      prismaClientFactory: () => mockPrisma,
    });
    try {
      expect(prismaApp.storageDriver).toBe('prisma');
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(cards).toHaveLength(OFFICIAL_SEED_CARDS.length);
      expect(decks).toHaveLength(OFFICIAL_STARTER_DECKS.length);
      expect(disconnectMock).not.toHaveBeenCalled();
    } finally {
      prismaApp.io.close();
      await prismaApp.fastify.close();
    }
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it('8. GameSessionManager.startGameSession 向 gameRepo.createGame 传入解析后的规范 deckId (d1.id / d2.id) 而非原始别名', async () => {
    const cardRepo = new MemoryCardRepository();
    await cardRepo.batchImport(OFFICIAL_SEED_CARDS);
    const deckRepo = new MemoryDeckRepository(cardRepo);
    const gameRepo = new MemoryGameRepository();

    const allCards = await cardRepo.findMany({ take: 1000 });
    const cardMap = new Map(allCards.cards.map((c) => [c.cardNumber, c.id]));

    const canonicalStarter = OFFICIAL_STARTER_DECKS[0]!;
    const st01 = await deckRepo.create('system', canonicalStarter.name, canonicalStarter.description, canonicalStarter.id);
    await deckRepo.setCards(
      st01.id,
      canonicalStarter.cards
        .map((c) => {
          const cid = cardMap.get(c.cardNumber);
          return cid ? { cardId: cid, count: c.count, imageUrl: c.imageUrl } : null;
        })
        .filter((x): x is { cardId: string; count: number; imageUrl: string } => x !== null),
      true
    );

    const st02Starter = OFFICIAL_STARTER_DECKS[1]!;
    const st02 = await deckRepo.create('system', st02Starter.name, st02Starter.description, st02Starter.id);
    await deckRepo.setCards(
      st02.id,
      st02Starter.cards
        .map((c) => {
          const cid = cardMap.get(c.cardNumber);
          return cid ? { cardId: cid, count: c.count, imageUrl: c.imageUrl } : null;
        })
        .filter((x): x is { cardId: string; count: number; imageUrl: string } => x !== null),
      true
    );

    const createGameSpy = vi.spyOn(gameRepo, 'createGame');
    const sessionMgr = new GameSessionManager(gameRepo, deckRepo, cardRepo);

    const session = await sessionMgr.startGameSession(
      'room-alias-check',
      'p1',
      'default-starter-deck',
      'p2',
      'non-existent-alias-deck',
      424242
    );

    expect(createGameSpy).toHaveBeenCalledTimes(1);
    const passedPlayers = createGameSpy.mock.calls[0]![2];
    expect(passedPlayers[0]!.deckId).toBe(canonicalStarter.id);
    expect(passedPlayers[0]!.deckId).not.toBe('default-starter-deck');
    expect(passedPlayers[1]!.deckId).toBe(canonicalStarter.id);
    expect(passedPlayers[1]!.deckId).not.toBe('non-existent-alias-deck');

    const replay = await gameRepo.getReplayData(session.gameId);
    expect(replay?.players?.[0]?.deckId).toBe(canonicalStarter.id);
    expect(replay?.players?.[1]?.deckId).toBe(canonicalStarter.id);
  });
});
