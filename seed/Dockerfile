# One-shot seeder image used by `docker compose --profile tools run --rm seed`
# and by the SSA Windows launcher on first run.
FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# Prisma's query engine links against OpenSSL; bookworm-slim ships without it.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@9.15.5 --activate

WORKDIR /app

COPY . .

RUN pnpm install --no-frozen-lockfile
RUN pnpm --filter @ssa/seed exec prisma generate --schema ../prisma/schema.prisma

CMD ["pnpm", "--filter", "@ssa/seed", "seed"]
