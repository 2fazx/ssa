FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.15.5 --activate
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json pnpm-workspace.yaml turbo.json ./
COPY packages ./packages
COPY apps/worker ./apps/worker
COPY prisma ./prisma
RUN pnpm install --no-frozen-lockfile
RUN pnpm --filter @ssa/worker exec prisma generate --schema ../../prisma/schema.prisma

WORKDIR /app/apps/worker
CMD ["pnpm", "start"]
