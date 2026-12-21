FROM node:20.19.0-bookworm-slim AS base

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

RUN corepack enable \
    && corepack prepare pnpm@12.30.1 --activate || npm install -g pnpm@12.30.1

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY prisma ./prisma
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/mqtt-worker/package.json ./apps/mqtt-worker/package.json

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps

RUN pnpm -r build \
    && pnpm prisma:generate

ENV NODE_ENV=production

CMD ["pnpm", "--filter", "@smartbox/api", "exec", "node", "dist/server.js"]
