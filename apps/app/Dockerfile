# =============================================================================
# @trycompai/app — Next.js dashboard
#
# Build context is the REPO ROOT, not apps/app: the build needs the whole
# workspace. On Railway, set Dockerfile Path to `apps/app/Dockerfile` and leave
# the build context at the repo root. Locally, `docker compose build app`.
#
# This app gets its own Dockerfile rather than a target in a shared one because
# Railway cannot select a build stage — it always builds the last stage in the
# file, so one file cannot serve both app and portal.
# =============================================================================

# =============================================================================
# STAGE 1: Dependencies
# =============================================================================
FROM oven/bun:1.4.4 AS deps

WORKDIR /app

# bunfig.toml pins linker=hoisted — without it, bun 1.3+ fails to symlink
# workspace packages into node_modules when only a subset of the workspaces
# glob is present on disk (as it is here), silently dropping @trycompai/*
# workspace deps and breaking every downstream package build.
COPY package.json bun.lock bunfig.toml ./

# Workspace packages apps/app needs. analytics, integrations, kv, ui and utils
# are imported from apps/app source but not declared in its package.json (they
# resolve via workspace hoisting), so they have to be listed here too. tsconfig
# arrives via auth/billing, utils via email, db via company.
COPY packages/analytics/package.json ./packages/analytics/
COPY packages/auth/package.json ./packages/auth/
COPY packages/billing/package.json ./packages/billing/
COPY packages/company/package.json ./packages/company/
COPY packages/db/package.json ./packages/db/
COPY packages/email/package.json ./packages/email/
COPY packages/integration-platform/package.json ./packages/integration-platform/
COPY packages/integrations/package.json ./packages/integrations/
COPY packages/kv/package.json ./packages/kv/
COPY packages/tsconfig/package.json ./packages/tsconfig/
COPY packages/ui/package.json ./packages/ui/
COPY packages/utils/package.json ./packages/utils/

COPY apps/app/package.json ./apps/app/

RUN PRISMA_SKIP_POSTINSTALL_GENERATE=true bun install --ignore-scripts

# =============================================================================
# STAGE 2: Builder
# =============================================================================
FROM deps AS builder

# Next.js must run under Node, matching production. The Bun image otherwise
# falls back to Bun for node shebangs, which fails during page-data collection.
COPY --from=node:22.23.4-bookworm-slim /usr/local/bin/node /usr/local/bin/node

WORKDIR /app

COPY packages ./packages
COPY apps/app ./apps/app

ENV NODE_EXTRA_CA_CERTS=/app/packages/db/certs/prod-ca-2021.crt

# Workspace packages resolve through their package.json `exports`/`main`, which
# point at dist/ — only their own build script produces that, and deps installed
# with --ignore-scripts. db goes first: its build generates the Prisma client
# into node_modules/@prisma/client, which company and the app itself import.
# (integrations, utils and tsconfig export straight from src/ — nothing to build.)
RUN cd packages/db && bun run build
RUN cd packages/company && bun run build \
  && cd ../auth && bun run build \
  && cd ../billing && bun run build \
  && cd ../integration-platform && bun run build \
  && cd ../email && bun run build \
  && cd ../kv && bun run build \
  && cd ../ui && bun run build \
  && cd ../analytics && bun run build

# apps/app/prisma/schema holds only a committed stub (generator + datasource);
# the model fragments are gitignored. build:docker runs `prisma generate
# --schema=prisma/schema` against that directory, so without this copy the
# generated client has zero models. Mirrors apps/app's own db:getschema script.
RUN printf 'generator client {\n  provider        = "prisma-client"\n  output          = "../../src/generated/prisma"\n  previewFeatures = ["postgresqlExtensions"]\n}\n\ndatasource db {\n  provider   = "postgresql"\n  extensions = [pgcrypto]\n}\n' > apps/app/prisma/schema/schema.prisma \
  && find apps/app/prisma/schema -name '*.prisma' ! -name 'schema.prisma' -delete \
  && find packages/db/prisma/schema -name '*.prisma' ! -name 'schema.prisma' -exec cp {} apps/app/prisma/schema/ \;

# NEXT_PUBLIC_* are inlined at build time, so they must be build args.
ARG NEXT_PUBLIC_BETTER_AUTH_URL
ARG NEXT_PUBLIC_PORTAL_URL
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_IS_DUB_ENABLED
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_LOGO_DEV_TOKEN
ARG NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER
ENV NEXT_PUBLIC_BETTER_AUTH_URL=$NEXT_PUBLIC_BETTER_AUTH_URL \
    NEXT_PUBLIC_PORTAL_URL=$NEXT_PUBLIC_PORTAL_URL \
    NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY \
    NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST \
    NEXT_PUBLIC_IS_DUB_ENABLED=$NEXT_PUBLIC_IS_DUB_ENABLED \
    NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_LOGO_DEV_TOKEN=$NEXT_PUBLIC_LOGO_DEV_TOKEN \
    NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER=$NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER \
    NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production \
    NEXT_OUTPUT_STANDALONE=true \
    NODE_OPTIONS=--max_old_space_size=6144

RUN cd apps/app && SKIP_ENV_VALIDATION=true bun run build:docker

# =============================================================================
# STAGE 3: Production runtime
#
# Last stage in the file, so it is what builds by default — no target needed.
# =============================================================================
FROM node:22.23.4-alpine AS production

WORKDIR /app

# The server creates and writes its cache under .next at runtime, so these
# files belong to the unprivileged user it runs as.
COPY --from=builder --chown=node:node /app/apps/app/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/app/.next/static ./apps/app/.next/static
COPY --from=builder /app/apps/app/public ./apps/app/public
COPY --from=builder /app/packages/db/certs ./certs

ENV NODE_ENV=production
ENV NODE_EXTRA_CA_CERTS=/app/certs/prod-ca-2021.crt

# server.js honours $PORT (platforms like Railway inject it); 3000 is the default.
EXPOSE 3000

# Built into the node image, uid 1000.
USER node

CMD ["node", "apps/app/server.js"]
