# Production image: full deps -> build (standalone) -> minimal runtime.
# Only build-time PUBLIC config (NEXT_PUBLIC_API_URL, NEXT_PUBLIC_ASSISTANT_DEMO)
# enters via --build-arg; no secrets or .env files are ever copied (see .dockerignore).

FROM node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 AS base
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
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# The named node_modules volume shadows the baked dependencies, so install
# into it on first start. `ci` (never `install`) keeps the host lockfile
# byte-identical. After changing dependencies, drop the volume and restart:
#   docker volume rm avyd-dev_frontend-dev-node-modules
# NOTE: webpack mode (not the repo's `--turbopack` script) + polling, because
# Turbopack's watcher does not reliably pick up bind-mounted file changes
# inside containers. Polling is set in docker-compose.dev.yml (WATCHPACK_POLLING).
CMD ["sh", "-c", "if [ ! -x node_modules/.bin/next ]; then npm ci --no-audit --no-fund; fi; npx next dev"]

# ─── Build (NEXT_PUBLIC_* vars are baked into the bundle here) ────────────────
FROM base AS builder
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_API_URL=/api
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
# Off by default: the offline demo engine (fabricated figures) is a separate
# chunk reachable only when this is literally `true` at build time (W0-08).
ARG NEXT_PUBLIC_ASSISTANT_DEMO=false
ENV NEXT_PUBLIC_ASSISTANT_DEMO=$NEXT_PUBLIC_ASSISTANT_DEMO
# Baked into next.config rewrites (/blog-media/:id -> backend media route):
# rewrites are serialized at build time, so the internal backend origin must
# be present during `next build`. Compose passes http://backend:${PORT};
# the runtime env of the same name still drives server-side data fetches.
ARG INTERNAL_API_URL=http://localhost:5000
ENV INTERNAL_API_URL=$INTERNAL_API_URL
RUN npm run build

# ─── Minimal standalone runtime ───────────────────────────────────────────────
FROM node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app

# The official node image already ships an unprivileged `node` user.
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000
CMD ["node", "server.js"]
