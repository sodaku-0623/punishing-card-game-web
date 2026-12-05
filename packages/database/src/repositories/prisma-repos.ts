import { PrismaClient, Role, RoomStatus } from '@prisma/client';
import {
  ICardRepository,
  IDeckRepository,
  IRoomRepository,
  IGameRepository,
  ReplayPlayerEntity,
  IUserRepository,
  CardEntity,
  CardVersionEntity,
  CardCreateInput,
  CardFilterOptions,
  DeckEntity,
  RoomEntity,
  GameEntity,
  UserEntity,
} from './interfaces.js';

function isPrismaErrorCode(err: unknown, code: string): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: unknown }).code === code);
}

function stringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function hasCardChanged(existing: CardEntity, input: CardCreateInput): boolean {
  return (
    existing.name !== input.name ||
    existing.cardType !== input.cardType ||
    existing.attribute !== input.attribute ||
    existing.cost !== input.cost ||
    (existing.basePP ?? null) !== (input.basePP ?? null) ||
    (existing.baseDP ?? null) !== (input.baseDP ?? null) ||
    (existing.signalOrb ?? null) !== (input.signalOrb ?? null) ||
    !stringArraysEqual(existing.traits ?? [], input.traits ?? []) ||
    (existing.isInstant ?? false) !== (input.isInstant ?? false) ||
    (existing.imageUrl ?? null) !== (input.imageUrl ?? null) ||
    existing.rulesText !== input.rulesText ||
    (existing.flavorText ?? null) !== (input.flavorText ?? null)
  );
}

export class PrismaUserRepository implements IUserRepository {
  constructor(private prisma: PrismaClient) {}

  async findById(id: string): Promise<UserEntity | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async findByUsername(username: string): Promise<UserEntity | null> {
    return this.prisma.user.findUnique({ where: { username } });
  }

  async create(username: string, passwordHash: string, nickname: string, role: Role = Role.USER): Promise<UserEntity> {
    return this.prisma.user.create({
      data: { username, passwordHash, nickname, role },
    });
  }

  async update(id: string, data: Partial<{ nickname: string; passwordHash: string; role: Role }>): Promise<UserEntity | null> {
    try {
      return await this.prisma.user.update({
        where: { id },
        data,
      });
    } catch (err) {
      if (isPrismaErrorCode(err, 'P2025')) {
        return null;
      }
      throw err;
    }
  }
}

export class PrismaCardRepository implements ICardRepository {
  constructor(private prisma: PrismaClient) {}

  async findById(id: string): Promise<CardEntity | null> {
    return this.prisma.card.findUnique({ where: { id } });
  }

  async findByCardNumber(cardNumber: string): Promise<CardEntity | null> {
    return this.prisma.card.findUnique({ where: { cardNumber } });
  }

  async findMany(filters?: CardFilterOptions): Promise<{ cards: CardEntity[]; total: number }> {
    const where: Record<string, unknown> = {};
    if (filters?.isActive !== undefined) {
      where['isActive'] = filters.isActive;
    } else {
      where['isActive'] = true;
    }
    if (filters?.cardType) where['cardType'] = filters.cardType;
    if (filters?.attribute) where['attribute'] = filters.attribute;
    if (filters?.cost !== undefined) where['cost'] = filters.cost;
    if (filters?.query) {
      where['OR'] = [
        { name: { contains: filters.query, mode: 'insensitive' } },
        { cardNumber: { contains: filters.query, mode: 'insensitive' } },
        { rulesText: { contains: filters.query, mode: 'insensitive' } },
      ];
    }

    const [cards, total] = await Promise.all([
      this.prisma.card.findMany({
        where,
        skip: filters?.skip ?? 0,
        take: filters?.take ?? 200,
        orderBy: { cardNumber: 'asc' },
      }),
      this.prisma.card.count({ where }),
    ]);

    return { cards, total };
  }

  async create(input: CardCreateInput): Promise<CardEntity> {
    return this.prisma.$transaction(async (tx) => {
      const card = await tx.card.create({
        data: {
          ...input,
          currentVersion: 1,
        },
      });

      await tx.cardVersion.create({
        data: {
          cardId: card.id,
          versionNumber: 1,
          snapshotData: input as unknown as object,
        },
      });

      return card;
    });
  }

  async update(
    id: string,
    input: Partial<CardCreateInput> & { isActive?: boolean },
    newVersionSnapshot?: Record<string, unknown>
  ): Promise<CardEntity> {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.card.findUniqueOrThrow({ where: { id } });
      const nextVersion = newVersionSnapshot ? current.currentVersion + 1 : current.currentVersion;

      const updated = await tx.card.update({
        where: { id },
        data: {
          ...input,
          currentVersion: nextVersion,
        },
      });

      if (newVersionSnapshot) {
        await tx.cardVersion.create({
          data: {
            cardId: id,
            versionNumber: nextVersion,
            snapshotData: newVersionSnapshot as unknown as object,
          },
        });
      }

      return updated;
    });
  }

  async getVersions(cardId: string): Promise<CardVersionEntity[]> {
    const list = await this.prisma.cardVersion.findMany({
      where: { cardId },
      orderBy: { versionNumber: 'asc' },
    });
    return list.map((v) => ({
      id: v.id,
      cardId: v.cardId,
      versionNumber: v.versionNumber,
      snapshotData: v.snapshotData as Record<string, unknown>,
      createdAt: v.createdAt,
    }));
  }

  async batchImport(cards: CardCreateInput[]): Promise<{ importedCount: number; updatedCount: number }> {
    if (cards.length === 0) {
      return { importedCount: 0, updatedCount: 0 };
    }

    const uniqueCardNumbers = Array.from(new Set(cards.map((c) => c.cardNumber)));
    const existingCards = await this.prisma.card.findMany({
      where: { cardNumber: { in: uniqueCardNumbers } },
    });
    const existingByNumber = new Map<string, CardEntity>();
    for (const card of existingCards) {
      existingByNumber.set(card.cardNumber, card);
    }

    let imported = 0;
    let updated = 0;

    for (const cardInput of cards) {
      const existing = existingByNumber.get(cardInput.cardNumber);
      if (existing) {
        if (hasCardChanged(existing, cardInput)) {
          const next = await this.update(existing.id, cardInput, cardInput as unknown as Record<string, unknown>);
          existingByNumber.set(cardInput.cardNumber, next);
          updated++;
        }
      } else {
        const created = await this.create(cardInput);
        existingByNumber.set(cardInput.cardNumber, created);
        imported++;
      }
    }

    return { importedCount: imported, updatedCount: updated };
  }
}

export class PrismaDeckRepository implements IDeckRepository {
  constructor(private prisma: PrismaClient) {}

  private formatDeck(deck: any): DeckEntity {
    return {
      id: deck.id,
      userId: deck.userId,
      name: deck.name,
      description: deck.description,
      isValid: deck.isValid,
      validationLog: deck.validationLog,
      createdAt: deck.createdAt,
      updatedAt: deck.updatedAt,
      cards: (deck.cards ?? []).map((dc: any) => ({
        cardId: dc.cardId,
        count: dc.count,
        imageUrl: dc.imageUrl || dc.card?.imageUrl || undefined,
        card: dc.card,
      })),
    };
  }

  async findById(id: string): Promise<DeckEntity | null> {
    const deck = await this.prisma.deck.findUnique({
      where: { id },
      include: {
        cards: {
          include: { card: true },
        },
      },
    });
    return deck ? this.formatDeck(deck) : null;
  }

  async findByUserId(userId: string): Promise<DeckEntity[]> {
    const decks = await this.prisma.deck.findMany({
      where: { userId },
      include: {
        cards: {
          include: { card: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return decks.map((d) => this.formatDeck(d));
  }

  async create(userId: string, name: string, description?: string, customId?: string): Promise<DeckEntity> {
    const deck = await this.prisma.deck.create({
      data: { id: customId || undefined, userId, name, description },
      include: { cards: { include: { card: true } } },
    });
    return this.formatDeck(deck);
  }

  async update(id: string, name?: string, description?: string): Promise<DeckEntity> {
    const deck = await this.prisma.deck.update({
      where: { id },
      data: { name, description },
      include: { cards: { include: { card: true } } },
    });
    return this.formatDeck(deck);
  }

  async setCards(
    deckId: string,
    cards: { cardId: string; count: number; imageUrl?: string }[],
    isValid: boolean,
    log?: string
  ): Promise<DeckEntity> {
    // 按 (cardId, imageUrl) 聚合数量，既支持同卡多异画共存，又避免重复条目触发 P2002
    const groupedByCard = new Map<string, Map<string, number>>();
    for (const item of cards) {
      const normalizedImageUrl = item.imageUrl ?? '';
      let byImage = groupedByCard.get(item.cardId);
      if (!byImage) {
        byImage = new Map<string, number>();
        groupedByCard.set(item.cardId, byImage);
      }
      byImage.set(normalizedImageUrl, (byImage.get(normalizedImageUrl) ?? 0) + item.count);
    }

    const createRows: { deckId: string; cardId: string; count: number; imageUrl: string }[] = [];
    for (const [cardId, byImage] of groupedByCard) {
      for (const [imageUrl, count] of byImage) {
        if (count > 0) {
          createRows.push({ deckId, cardId, count, imageUrl });
        }
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.deckCard.deleteMany({ where: { deckId } });

      if (createRows.length > 0) {
        await tx.deckCard.createMany({ data: createRows });
      }

      return tx.deck.update({
        where: { id: deckId },
        data: { isValid, validationLog: log },
        include: { cards: { include: { card: true } } },
      });
    });

    return this.formatDeck(updated);
  }

  async delete(id: string): Promise<boolean> {
    try {
      await this.prisma.deck.delete({ where: { id } });
      return true;
    } catch (err) {
      if (isPrismaErrorCode(err, 'P2025')) {
        return false;
      }
      throw err;
    }
  }
}

export class PrismaRoomRepository implements IRoomRepository {
  constructor(private prisma: PrismaClient) {}

  async findById(id: string): Promise<RoomEntity | null> {
    const room = await this.prisma.room.findUnique({
      where: { id },
      include: { players: true },
    });
    if (!room) return null;
    return this.formatRoom(room);
  }

  async findByCode(code: string): Promise<RoomEntity | null> {
    const room = await this.prisma.room.findUnique({
      where: { roomCode: code },
      include: { players: true },
    });
    if (!room) return null;
    return this.formatRoom(room);
  }

  async listWaitingRooms(): Promise<RoomEntity[]> {
    const rooms = await this.prisma.room.findMany({
      where: { status: { in: [RoomStatus.WAITING, RoomStatus.READY] } },
      include: { players: true },
      orderBy: { createdAt: 'desc' },
    });
    return this.formatRooms(rooms);
  }

  async create(
    creatorId: string,
    title: string,
    roomCode: string,
    passwordHash?: string,
    customId?: string
  ): Promise<RoomEntity> {
    const room = await this.prisma.room.create({
      data: {
        ...(customId ? { id: customId } : {}),
        creatorId,
        title,
        roomCode,
        passwordHash,
        status: RoomStatus.WAITING,
        players: {
          create: {
            userId: creatorId,
            seatIndex: 0,
            isReady: false,
          },
        },
      },
      include: { players: true },
    });
    return this.formatRoom(room);
  }

  async addPlayer(roomId: string, userId: string, seatIndex: number): Promise<RoomEntity> {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: { players: true },
    });
    if (!room) {
      throw new Error(`房间不存在: ${roomId}`);
    }

    if (room.players.some((p) => p.userId === userId)) {
      return this.formatRoom(room);
    }

    const takenSeats = new Set(room.players.map((p) => p.seatIndex));
    const effectiveSeat = takenSeats.has(seatIndex)
      ? [0, 1].find((s) => !takenSeats.has(s))
      : seatIndex;

    if (effectiveSeat === undefined) {
      throw new Error(`房间人数已满: ${roomId}`);
    }

    try {
      await this.prisma.roomPlayer.create({
        data: { roomId, userId, seatIndex: effectiveSeat },
      });
    } catch (err) {
      if (!isPrismaErrorCode(err, 'P2002')) {
        throw err;
      }
      const refreshed = await this.prisma.room.findUnique({
        where: { id: roomId },
        include: { players: true },
      });
      if (!refreshed) {
        throw new Error(`房间不存在: ${roomId}`);
      }
      if (refreshed.players.some((p) => p.userId === userId)) {
        return this.formatRoom(refreshed);
      }
      throw err;
    }

    const updated = await this.findById(roomId);
    if (!updated) {
      throw new Error(`房间不存在: ${roomId}`);
    }
    return updated;
  }

  async removePlayer(roomId: string, userId: string): Promise<RoomEntity> {
    const existing = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!existing) {
      throw new Error(`房间不存在: ${roomId}`);
    }
    await this.prisma.roomPlayer.deleteMany({
      where: { roomId, userId },
    });
    const updated = await this.findById(roomId);
    if (!updated) {
      throw new Error(`房间不存在: ${roomId}`);
    }
    return updated;
  }

  async setPlayerReady(roomId: string, userId: string, isReady: boolean): Promise<RoomEntity> {
    const updatedRoom = await this.prisma.$transaction(async (tx) => {
      const room = await tx.room.findUnique({
        where: { id: roomId },
        include: { players: true },
      });
      if (!room) {
        throw new Error(`房间不存在: ${roomId}`);
      }

      await tx.roomPlayer.updateMany({
        where: { roomId, userId },
        data: { isReady },
      });

      const players = await tx.roomPlayer.findMany({
        where: { roomId },
      });

      let nextStatus = room.status;
      if (room.status === RoomStatus.WAITING || room.status === RoomStatus.READY) {
        const allReady = players.length === 2 && players.every((p) => p.isReady);
        nextStatus = allReady ? RoomStatus.READY : RoomStatus.WAITING;
      }

      if (nextStatus !== room.status) {
        return tx.room.update({
          where: { id: roomId },
          data: { status: nextStatus },
          include: { players: true },
        });
      }

      return { ...room, players };
    });

    return this.formatRoom(updatedRoom);
  }

  async updateStatus(roomId: string, status: RoomStatus): Promise<RoomEntity> {
    const room = await this.prisma.room.update({
      where: { id: roomId },
      data: { status },
      include: { players: true },
    });
    return this.formatRoom(room);
  }

  private async formatRoom(room: any): Promise<RoomEntity> {
    const [formatted] = await this.formatRooms([room]);
    return formatted!;
  }

  private async formatRooms(rooms: any[]): Promise<RoomEntity[]> {
    const userIds = Array.from(
      new Set(
        rooms.flatMap((r) => (r.players || []).map((p: any) => p.userId)).filter((id): id is string => Boolean(id))
      )
    );
    const users =
      userIds.length > 0
        ? await this.prisma.user.findMany({
            where: { id: { in: userIds } },
          })
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return rooms.map((room) => ({
      id: room.id,
      roomCode: room.roomCode,
      title: room.title,
      passwordHash: room.passwordHash,
      creatorId: room.creatorId,
      status: room.status,
      createdAt: room.createdAt,
      updatedAt: room.updatedAt,
      players: (room.players || []).map((p: any) => {
        const user = userMap.get(p.userId);
        return {
          id: p.id,
          roomId: p.roomId,
          userId: p.userId,
          username: user?.username ?? '',
          nickname: user?.nickname ?? '',
          avatarUrl: user?.avatarUrl,
          seatIndex: p.seatIndex,
          isReady: p.isReady,
          joinedAt: p.joinedAt,
        };
      }),
    }));
  }
}

export class PrismaGameRepository implements IGameRepository {
  constructor(private prisma: PrismaClient) {}

  async createGame(
    roomId: string,
    rngSeed: bigint,
    players: ReplayPlayerEntity[],
    customId?: string
  ): Promise<GameEntity> {
    return this.prisma.game.create({
      data: {
        ...(customId ? { id: customId } : {}),
        roomId,
        rngSeed,
        players: {
          createMany: {
            data: players.map((p) => ({
              userId: p.userId,
              deckId: p.deckId,
              seatOrder: p.seatOrder,
              deckCardNumbers: p.deckCardNumbers ?? [],
              deckCardImageUrls: p.deckCardImageUrls ?? [],
            })),
          },
        },
      },
    });
  }

  async recordAction(
    gameId: string,
    seq: number,
    playerId: string,
    actionType: string,
    payload: unknown
  ): Promise<void> {
    await this.prisma.gameActionRecord.create({
      data: {
        gameId,
        seq,
        playerId,
        actionType,
        payload: payload as object,
      },
    });
  }

  async recordEvent(gameId: string, seq: number, eventType: string, payload: unknown): Promise<void> {
    await this.prisma.gameEventRecord.create({
      data: {
        gameId,
        seq,
        eventType,
        payload: payload as object,
      },
    });
  }

  async finishGame(gameId: string, winnerUserId?: string, isDraw: boolean = false, reason?: string): Promise<GameEntity> {
    return this.prisma.game.update({
      where: { id: gameId },
      data: {
        winnerUserId,
        isDraw,
        finishReason: reason,
        finishedAt: new Date(),
      },
    });
  }

  async getGameById(gameId: string): Promise<GameEntity | null> {
    return this.prisma.game.findUnique({ where: { id: gameId } });
  }

  async listGames(limit: number = 50): Promise<GameEntity[]> {
    return this.prisma.game.findMany({
      where: { finishedAt: { not: null } },
      take: limit,
      orderBy: { startedAt: 'desc' },
    });
  }

  async getReplayData(gameId: string) {
    const game = await this.prisma.game.findUnique({
      where: { id: gameId },
      include: {
        players: true,
      },
    });
    if (!game) return null;

    const [actions, events] = await Promise.all([
      this.prisma.gameActionRecord.findMany({
        where: { gameId },
        orderBy: { seq: 'asc' },
      }),
      this.prisma.gameEventRecord.findMany({
        where: { gameId },
        orderBy: { seq: 'asc' },
      }),
    ]);

    const players: ReplayPlayerEntity[] = (game.players ?? [])
      .slice()
      .sort((a, b) => a.seatOrder - b.seatOrder)
      .map((p) => ({
        userId: p.userId,
        deckId: p.deckId,
        seatOrder: p.seatOrder,
        ...(p.deckCardNumbers && p.deckCardNumbers.length > 0 ? { deckCardNumbers: p.deckCardNumbers } : {}),
        ...(p.deckCardImageUrls && p.deckCardImageUrls.length > 0 ? { deckCardImageUrls: p.deckCardImageUrls } : {}),
      }));

    const { players: _rawPlayers, ...gameEntity } = game;
    return { game: gameEntity, players, actions, events };
  }
}
