# ─── admin build ────────────────────────────────────────────────────
FROM node:22-bookworm-slim@sha256:c3de60bf2f9dd0ac6370e6117950ff62d6e339527e7472301c9c78a017978392 AS base
# Lockfiles are generated with npm 11; the image ships npm 10.
RUN npm install -g npm@11 --no-audit --no-fund
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=/api
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

# ─── admin dev stage (used by docker-compose.dev.yml) ───────────────
FROM base AS development
ENV VITE_API_URL=/api
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
CMD ["sh", "-c", "if [ ! -x node_modules/.bin/vite ]; then npm ci --no-audit --no-fund; fi; npx vite --host 0.0.0.0 --port 3100"]

# ─── admin serve (static, no Node runtime) ────────────────────────────
FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10
COPY --from=build /app/dist /usr/share/nginx/html
# SPA fallback + /admin/ -> root rewrite. nginx conf mounted by compose too,
# but keeping it in the image lets the container run standalone.
COPY nginx-admin.conf /etc/nginx/conf.d/default.conf
EXPOSE 3100
