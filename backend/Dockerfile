# Production image: full deps -> build -> production-only runtime.
# No secrets or .env files are ever copied (see .dockerignore).
# Runtime config arrives only via container environment (Compose).

FROM node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 AS base
# Prisma's schema engine needs OpenSSL; bookworm-slim does not ship it.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
# Lockfiles are generated with npm 11; the image ships npm 10, whose
# peer-dependency resolution expects a different tree and rejects `npm ci`.
RUN npm install -g npm@11 --no-audit --no-fund
WORKDIR /app

# ─── All dependencies (build tooling included) ────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# ─── Development stage (used by docker-compose.dev.yml) ───────────────────────
FROM base AS development
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The named node_modules volume shadows the baked dependencies, so install
# into it on first start. `ci` (never `install`) keeps the host lockfile
# byte-identical. After changing dependencies, drop the volume and restart:
#   docker volume rm avyd-dev_backend-dev-node-modules
CMD ["sh", "-c", "if [ ! -x node_modules/.bin/nest ]; then npm ci --no-audit --no-fund; fi; npx prisma generate && npx prisma migrate deploy && exec node_modules/.bin/nest start --watch"]

# ─── Compile ──────────────────────────────────────────────────────────────────
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The generated Prisma client is gitignored, so it is produced from the schema
# in the image. `npm run build` also runs `prebuild`; the explicit step keeps
# the intent obvious and makes a schema error fail before tsc starts.
RUN npm run prisma:generate && npm run build

# ─── Production-only dependencies ─────────────────────────────────────────────
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ─── Minimal runtime ──────────────────────────────────────────────────────────
FROM node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 AS runner
ENV NODE_ENV=production
WORKDIR /app

# This stage starts fresh from the node image, not from `base`, so OpenSSL has
# to be installed again here: Prisma's schema engine (`prisma migrate deploy`
# in the CMD) needs libssl/libcrypto.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# The official node image already ships an unprivileged `node` user.
RUN mkdir -p /app/uploads && chown node:node /app/uploads

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# Migrations are applied by the container itself, from the same image tag the
# app runs, so a deploy cannot start code against an unmigrated schema.
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts ./

USER node
EXPOSE 5000
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/main"]
