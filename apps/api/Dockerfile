# TOVARYN API container image (ticket B29).
#
# Multi-stage build: build dependencies and TypeScript in the first stage,
# run a minimal runtime image in the second. Built and tested on ARM64
# (linux/arm64) for the Oracle A1 VPS. No secrets are baked into the image;
# all runtime configuration is supplied through environment variables or
# Docker secrets at container startup.
#
#   docker build --platform linux/arm64 -t tovaryn/api:0.14.0-draft apps/api
#   docker build --platform linux/arm64 --build-arg TOVARYN_VERSION=<git-sha> \
#     -t tovaryn/api:<git-sha> apps/api

FROM node:22-alpine AS builder

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

# Install workspace dependencies (hoisted at root).
COPY package.json package-lock.json ./
COPY tsconfig.base.json turbo.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/adapter-fineract/package.json packages/adapter-fineract/package.json
COPY packages/document-store-s3/package.json packages/document-store-s3/package.json
COPY packages/document-scanner/package.json packages/document-scanner/package.json

RUN npm ci --ignore-scripts

# Copy source for build.
COPY apps/api/tsconfig.json apps/api/tsconfig.json
COPY apps/api/src apps/api/src
COPY packages/contracts/src packages/contracts/src
COPY packages/adapter-fineract/src packages/adapter-fineract/src
COPY packages/document-store-s3/src packages/document-store-s3/src
COPY packages/document-scanner/src packages/document-scanner/src
COPY packages/contracts/tsconfig.json packages/contracts/tsconfig.json
COPY packages/adapter-fineract/tsconfig.json packages/adapter-fineract/tsconfig.json
COPY packages/document-store-s3/tsconfig.json packages/document-store-s3/tsconfig.json
COPY packages/document-scanner/tsconfig.json packages/document-scanner/tsconfig.json

# Workspace packages first: the API compiles against their emitted types.
RUN npx tsc -p packages/contracts/tsconfig.json \
 && npx tsc -p packages/adapter-fineract/tsconfig.json \
 && npx tsc -p packages/document-store-s3/tsconfig.json \
 && npx tsc -p packages/document-scanner/tsconfig.json \
 && npx tsc -p apps/api/tsconfig.json

FROM node:22-alpine AS runner

ARG TOVARYN_VERSION=0.14.0-draft
ENV TOVARYN_VERSION=$TOVARYN_VERSION

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4311

# Non-root user for least-privilege runtime (SEC-PRN-002).
# Fixed uid/gid 10001: Compose bind-mounts secret files with their host owner
# and mode, so the host chowns CBA secrets to this uid (0400) instead of making
# them world-readable. See infra/compose/README.md.
RUN addgroup -S tovaryn -g 10001 && adduser -S tovaryn -G tovaryn -u 10001

# Copy only build output and production dependencies.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder /app/packages/adapter-fineract/dist ./packages/adapter-fineract/dist
COPY --from=builder /app/packages/document-store-s3/dist ./packages/document-store-s3/dist
COPY --from=builder /app/packages/document-scanner/dist ./packages/document-scanner/dist
# node_modules/@tovaryn/* are workspace symlinks; their package.json files
# carry the entry points Node resolves at runtime.
COPY --from=builder /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=builder /app/packages/adapter-fineract/package.json ./packages/adapter-fineract/package.json
COPY --from=builder /app/packages/document-store-s3/package.json ./packages/document-store-s3/package.json
COPY --from=builder /app/packages/document-scanner/package.json ./packages/document-scanner/package.json
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/package.json ./package.json

USER tovaryn

# Bind to all interfaces inside the container; Caddy is the only public
# entry point and the host never maps this port.
EXPOSE 4311

CMD ["node", "apps/api/dist/index.js"]
