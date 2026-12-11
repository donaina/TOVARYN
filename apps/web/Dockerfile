# TOVARYN web container image (ticket B29; made buildable in issue #137).
#
# Next.js staff frontend for ARM64, built as standalone output so the runtime
# image holds only the production server and its traced dependencies. The
# browser reaches the API only through this app's same-origin proxy; the app
# never calls Fineract. No secrets are baked in: WEB_SESSION_SECRET and the
# OIDC settings are supplied at container start.
#
#   docker build --platform linux/arm64 -f apps/web/Dockerfile -t tovaryn/web:<git-sha> .

FROM node:22-alpine AS builder

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION
ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

COPY package.json package-lock.json ./
COPY tsconfig.base.json turbo.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci --ignore-scripts

COPY apps/web/tsconfig.json apps/web/next.config.ts apps/web/next-env.d.ts apps/web/
COPY apps/web/app apps/web/app
COPY apps/web/components apps/web/components
COPY apps/web/lib apps/web/lib

RUN npm run build --workspace @tovaryn/web

FROM node:22-alpine AS runner

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# Inside the container; Caddy is the only entry point and no host port is mapped.
ENV HOSTNAME=0.0.0.0

WORKDIR /app

# Non-root user for least-privilege runtime (SEC-PRN-002).
RUN addgroup -S tovaryn -g 10001 && adduser -S tovaryn -G tovaryn -u 10001

# Standalone output mirrors the monorepo layout: apps/web/server.js plus the
# traced node_modules. Static assets are not traced and are copied beside it.
COPY --from=builder --chown=tovaryn:tovaryn /app/apps/web/.next/standalone ./
COPY --from=builder --chown=tovaryn:tovaryn /app/apps/web/.next/static ./apps/web/.next/static

USER tovaryn

EXPOSE 3000

CMD ["node", "apps/web/server.js"]
