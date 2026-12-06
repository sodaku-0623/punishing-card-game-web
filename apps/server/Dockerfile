FROM node:22-alpine AS builder

# Prisma 查询引擎依赖 OpenSSL
RUN apk add --no-cache openssl

WORKDIR /app

COPY package*.json ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/game-rules/package.json ./packages/game-rules/package.json
COPY packages/game-engine/package.json ./packages/game-engine/package.json
COPY packages/database/package.json ./packages/database/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/worker/package.json ./apps/worker/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --no-audit --no-fund

COPY packages ./packages
COPY apps/server ./apps/server
RUN npm run build --workspace=@zhanshuang/shared
RUN npm run build --workspace=@zhanshuang/game-rules
RUN npm run build --workspace=@zhanshuang/game-engine
# database 包的 prebuild 会执行 prisma generate
RUN npm run build --workspace=@zhanshuang/database
RUN npm run build --workspace=@zhanshuang/server

FROM node:22-alpine AS runner

RUN apk add --no-cache openssl

WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 4000

CMD ["sh", "-c", "set -e; mode=$(printf '%s' \"${STORAGE_DRIVER:-memory}\" | tr '[:upper:]' '[:lower:]'); if [ \"$mode\" = \"prisma\" ]; then npx prisma db push --schema=packages/database/prisma/schema.prisma --skip-generate; elif [ \"$mode\" = \"auto\" ] && [ -n \"${DATABASE_URL:-}\" ]; then npx prisma db push --schema=packages/database/prisma/schema.prisma --skip-generate || echo '⚠️ Prisma 自动同步表结构失败，服务端将降级为内存存储模式'; fi; exec node apps/server/dist/index.js"]
