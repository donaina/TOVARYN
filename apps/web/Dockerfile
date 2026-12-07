# TOVARYN web container image (ticket B29).
#
# Next.js staff frontend for ARM64. Builds a standalone Next.js output so
# the container runs only the production server (no dev dependencies at
# runtime). Reads TOVARYN APIs through Caddy; never calls Fineract directly.
#   docker build --platform linux/arm64 -t tovaryn/web:0.14.0-draft apps/web
#   docker build --platform linux/arm64 --build-arg TOVARYN_VERSION=<git-sha> \
#     -t tovaryn/web:<git-sha> apps/web

FROM node:22-alpine AS builder

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

# Install workspace dependencies (hoisted at root).
COPY package.json package-lock.json ./
COPY tsconfig.base.json turbo.json ./
COPY apps/web/package.json apps/web/package.json

RUN npm ci --ignore-scripts

# Copy source and build standalone output.
COPY apps/web/tsconfig.json apps/web/tsconfig.json
COPY apps/web/next.config.ts apps/web/next.config.ts
COPY apps/web/src apps/web/src
COPY apps/web/app apps/web/app
COPY apps/web/components apps/web/components
COPY apps/web/lib apps/web/lib
COPY apps/web/public apps/web/public

RUN npx next build

FROM node:22-alpine AS runner

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Non-root user for least-privilege runtime (SEC-PRN-002).
RUN addgroup -S tovaryn && adduser -S tovaryn -G tovaryn

# Copy only the standalone build output and production dependencies.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/web/.next/standalone ./apps/web/.next/standalone
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static

USER tovaryn

EXPOSE 3000

# The standalone server binds inside the container; Caddy is the public
# entry point and proxies /web to this service over the internal network.
CMD ["node", "apps/web/.next/standalone/server.js"]
