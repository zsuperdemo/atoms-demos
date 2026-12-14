FROM node:22-alpine
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @atoms/shared run build && pnpm --filter @atoms/server run build
WORKDIR /repo/apps/server
EXPOSE 8080
CMD ["sh", "-c", "node dist/src/db/migrate.js && node dist/src/index.js"]
