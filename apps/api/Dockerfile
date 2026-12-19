FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build

WORKDIR /app

# The pinned image's package index is older than the v3.24 repositories it is
# pointed at, so zlib and the other base packages are upgraded to the patched
# builds before anything is installed on top of them.
RUN apk upgrade --no-cache

# Build from the repository root so the workspace lockfile and hoisted
# dependencies are available.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/ui/package.json ./apps/ui/package.json
# `npm ci` runs the API's `postinstall`, which is `prisma generate`. That reads
# the schema, the migrations directory it points at, and the config that
# supplies the datasource, so all three have to be on disk before the install.
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/product.yaml ./apps/api/
COPY tsconfig.base.json ./tsconfig.base.json
RUN npm ci --workspace apps/api && npm cache clean --force

COPY apps/api ./apps/api
RUN npm run build -w apps/api

FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5

WORKDIR /app

RUN apk upgrade --no-cache

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/ui/package.json ./apps/ui/package.json
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/product.yaml ./apps/api/
# The server starts Prisma's CLI through `node` itself, so the runtime never
# runs npm. Removing the global copy also removes the dependency tree bundled
# with it, which is npm's own and lags the versions the lockfile pins.
RUN npm ci --omit=dev --workspace apps/api && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY --from=build /app/apps/api/dist ./apps/api/dist

RUN mkdir -p /app/data && chown -R node:node /app

USER node

# The API answers /health before and after onboarding, so the probe works on a
# fresh volume too. Readiness, which needs the database, is not the check.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3000/health || exit 1

EXPOSE 3000
VOLUME ["/app/data"]

CMD ["node", "apps/api/dist/server.js"]
