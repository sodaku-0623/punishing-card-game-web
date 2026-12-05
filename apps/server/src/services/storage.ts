import {
  ICardRepository,
  IDeckRepository,
  IGameRepository,
  IRoomRepository,
  IUserRepository,
  MemoryCardRepository,
  MemoryDeckRepository,
  MemoryGameRepository,
  MemoryRoomRepository,
  MemoryUserRepository,
} from '@zhanshuang/database';

export type StorageDriver = 'memory' | 'prisma' | 'auto';
export type ActiveStorageDriver = 'memory' | 'prisma';

export interface PrismaClientLike {
  $connect(): Promise<void>;
  $disconnect(): Promise<void>;
  [key: string]: any;
}

export interface CreateRepositoriesOptions {
  storageDriver?: string;
  databaseUrl?: string;
  prismaClientFactory?: (databaseUrl: string) => Promise<PrismaClientLike> | PrismaClientLike;
}

export interface StorageRepositories {
  driver: ActiveStorageDriver;
  cardRepo: ICardRepository;
  deckRepo: IDeckRepository;
  roomRepo: IRoomRepository;
  gameRepo: IGameRepository;
  userRepo: IUserRepository;
  disconnect: () => Promise<void>;
}

function createMemoryStorage(): StorageRepositories {
  const cardRepo = new MemoryCardRepository();
  const deckRepo = new MemoryDeckRepository(cardRepo);
  const roomRepo = new MemoryRoomRepository();
  const gameRepo = new MemoryGameRepository();
  const userRepo = new MemoryUserRepository();

  return {
    driver: 'memory',
    cardRepo,
    deckRepo,
    roomRepo,
    gameRepo,
    userRepo,
    disconnect: async () => {},
  };
}

async function connectPrismaStorage(
  databaseUrl: string,
  prismaClientFactory?: CreateRepositoriesOptions['prismaClientFactory']
): Promise<StorageRepositories> {
  const db = await import('@zhanshuang/database');
  const prisma: PrismaClientLike = prismaClientFactory
    ? await prismaClientFactory(databaseUrl)
    : new db.PrismaClient({
        datasources: { db: { url: databaseUrl } },
        log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
      });

  try {
    await prisma.$connect();
  } catch (err) {
    await prisma.$disconnect().catch(() => {});
    throw err;
  }

  const client = prisma as unknown as InstanceType<typeof db.PrismaClient>;
  return {
    driver: 'prisma',
    cardRepo: new db.PrismaCardRepository(client),
    deckRepo: new db.PrismaDeckRepository(client),
    roomRepo: new db.PrismaRoomRepository(client),
    gameRepo: new db.PrismaGameRepository(client),
    userRepo: new db.PrismaUserRepository(client),
    disconnect: async () => {
      await prisma.$disconnect();
    },
  };
}

/**
 * 根据 STORAGE_DRIVER 与 DATABASE_URL 初始化数据仓储。
 * 默认使用纯内存模式 (`memory`)，确保未部署 PostgreSQL 的自建用户零配置零回归；
 * 设置 `STORAGE_DRIVER="prisma"` 时强制接入 PostgreSQL 持久化，设置 `"auto"` 时在数据库不可达时安全降级。
 */
export async function createRepositoriesFromEnv(
  options?: CreateRepositoriesOptions
): Promise<StorageRepositories> {
  const rawDriver =
    options?.storageDriver !== undefined ? options.storageDriver : process.env.STORAGE_DRIVER;
  const mode = (rawDriver ?? '').trim().toLowerCase() || 'memory';

  if (mode === 'memory') {
    return createMemoryStorage();
  }

  if (mode !== 'prisma' && mode !== 'auto') {
    throw new Error(`不支持的存储驱动配置 STORAGE_DRIVER="${rawDriver}"，仅支持 memory、prisma 或 auto`);
  }

  const databaseUrl = (
    options?.databaseUrl !== undefined ? options.databaseUrl : process.env.DATABASE_URL ?? ''
  ).trim();

  if (mode === 'prisma') {
    if (!databaseUrl) {
      throw new Error('已指定存储驱动 STORAGE_DRIVER="prisma"，但未配置有效的 DATABASE_URL 环境变量');
    }
    try {
      return await connectPrismaStorage(databaseUrl, options?.prismaClientFactory);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`连接 PostgreSQL 数据库失败（STORAGE_DRIVER="prisma"）：${reason}`);
    }
  }

  // mode === 'auto'
  if (!databaseUrl) {
    return createMemoryStorage();
  }

  try {
    return await connectPrismaStorage(databaseUrl, options?.prismaClientFactory);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn(`⚠️  PostgreSQL 数据库连接失败，已自动降级为内存存储模式 (memory)：${reason}`);
    return createMemoryStorage();
  }
}
