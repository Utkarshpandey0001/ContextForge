FROM oven/bun:1.3.4 AS runtime
WORKDIR /app

COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages ./packages
RUN bun install --frozen-lockfile --production --filter '@rag/api' --filter '@rag/worker'

COPY apps/api/src ./apps/api/src
COPY apps/worker/src ./apps/worker/src
COPY migrations ./migrations
ENV NODE_ENV=production
USER bun
EXPOSE 3001
CMD ["bun", "apps/api/src/index.ts"]
