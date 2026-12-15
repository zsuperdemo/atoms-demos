# Atoms-Demo 单镜像: 平台服务端 + 前端构建产物 (单端口同源) + 生成应用模板。
# 运行: docker compose up --build -> http://localhost:8080
#
# 形态说明:
# - 服务端以 tsx 直接跑 TypeScript 源码 (与 pnpm start 同一入口), 不走 tsc
#   产物: 迁移目录与模板运行时都按源码相对位置解析, 换成 dist 布局会错位。
# - 生成应用的版本落账靠 git CLI, 镜像须自带 git。
# - 沙箱为同容器内的子进程, 只监听容器内回环; 浏览器经平台同源路径
#   /p/<slug>/ 访问 (平台反代), 因此只需暴露 8080 一个端口。
FROM node:22-alpine
RUN apk add --no-cache git && corepack enable
WORKDIR /repo

# 先只拷清单与锁文件装依赖 (源码变更不击穿依赖层缓存)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile

COPY packages/shared packages/shared
COPY apps/server apps/server
COPY apps/web apps/web
COPY template template
COPY docs/submission-video/atoms-demo-intro.mp4 docs/submission-video/atoms-demo-poster.png docs/submission-video/atoms-demo-intro.vtt docs/submission-video/
RUN pnpm --filter @atoms/shared run build && pnpm --filter @atoms/web run build

ENV HOST=0.0.0.0 \
    PORT=8080 \
    WEB_DIST_DIR=/repo/apps/web/dist \
    PROJECTS_DIR=/data/projects
EXPOSE 8080
WORKDIR /repo/apps/server
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/readyz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# 先迁移后启动; exec 让 node 成为 1 号进程, 直接收到停止信号以清理沙箱子进程
CMD ["sh", "-c", "node --import tsx src/db/migrate.ts && exec node --import tsx src/index.ts"]
