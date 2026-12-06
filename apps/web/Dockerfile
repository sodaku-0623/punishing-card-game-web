FROM node:22-alpine AS builder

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
COPY apps/web ./apps/web
RUN npm run build --workspace=@zhanshuang/shared
RUN npm run build --workspace=@zhanshuang/game-rules
RUN npm run build --workspace=@zhanshuang/game-engine

ARG NEXT_PUBLIC_SERVER_URL=""
ARG NEXT_PUBLIC_CARD_CDN=""
ARG API_PROXY_TARGET=http://127.0.0.1:4000
ENV NEXT_PUBLIC_SERVER_URL=$NEXT_PUBLIC_SERVER_URL
ENV NEXT_PUBLIC_CARD_CDN=$NEXT_PUBLIC_CARD_CDN
ENV API_PROXY_TARGET=$API_PROXY_TARGET

RUN npm run build --workspace=@zhanshuang/web

FROM node:22-alpine AS runner

WORKDIR /app
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV NODE_ENV=production

COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public

EXPOSE 3000

CMD ["node", "apps/web/server.js"]
