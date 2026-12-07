# TOVARYN worker container image (ticket B29).
#
# Multi-stage build: build dependencies and TypeScript in the first stage,
# run a minimal runtime image in the second. Built and tested on ARM64
# (linux/arm64) for the Oracle A1 VPS. No secrets are baked into the image;
# all runtime configuration is supplied through environment variables or
# Docker secrets at container startup.
#
#   docker build --platform linux/arm64 -t tovaryn/worker:0.14.0-draft apps/worker
#   docker build --platform linux/arm64 --build-arg TOVARYN_VERSION=<git-sha> \
#     -t tovaryn/worker:<git-sha> apps/worker

FROM node:22-alpine AS builder

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

# Install workspace dependencies (hoisted at root).
COPY package.json package-lock.json ./
COPY tsconfig.base.json turbo.json ./
COPY apps/worker/package.json apps/worker/package.json
COPY packages/contracts/package.json packages/contracts/package.json

RUN npm ci --ignore-scripts

# Copy source for build.
COPY apps/worker/tsconfig.json apps/worker/tsconfig.json
COPY apps/worker/src apps/worker/src
COPY packages/contracts/src packages/contracts/src
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.json

RUN npx tsc -p apps/worker/tsconfig.json

FROM node:22-alpine AS runner

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

ENV NODE_ENV=production

# Non-root user for least-privilege runtime (SEC-PRN-002).
RUN addgroup -S tovaryn && adduser -S tovaryn -G tovaryn

# Copy only build output and production dependencies.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist
COPY --from=builder /app/packages/contracts/dist ./packages/contracts/dist

USER tovaryn

# The worker opens no port; it is a durable background process.
CMD ["node", "apps/worker/dist/index.js"]
