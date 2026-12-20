# The build stage produces both halves of the app: the browser assets and the
# SSR bundle server.ts runs. The API address is not baked into the browser
# bundle; it comes from config.yaml at runtime.
FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5 AS build

WORKDIR /app

RUN apk upgrade --no-cache

# Build from the repository root so the workspace lockfile and hoisted
# dependencies are available.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/ui/package.json ./apps/ui/package.json
COPY tsconfig.base.json ./tsconfig.base.json
RUN npm ci --workspace apps/ui && npm cache clean --force

COPY apps/ui ./apps/ui
RUN npm run build -w apps/ui

# The runtime only needs the server, the client assets, and production
# dependencies: the compiler and dev server are build-time tools.
FROM node:26.13.1-alpine@sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5

WORKDIR /app

# The pinned image's package index is older than the v3.24 repositories it is
# pointed at, so zlib and the other base packages are upgraded to the patched
# builds before anything is installed on top of them.
RUN apk upgrade --no-cache

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/ui/package.json ./apps/ui/package.json
# The server is started with `node apps/ui/server.ts`, so npm is only a build
# tool here. Removing the global copy also removes the dependency tree bundled
# with it, which is npm's own and lags the versions the lockfile pins.
RUN npm ci --omit=dev --workspace apps/ui && npm cache clean --force \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY --from=build /app/apps/ui/build ./apps/ui/build
COPY apps/ui/server.ts apps/ui/config.ts ./apps/ui/

# The image deliberately carries no config.yaml. Onboarding writes one into the
# data directory, which is the volume a deployment mounts.
RUN mkdir -p /app/data && chown -R node:node /app

USER node

# Express always answers at the root: before onboarding it redirects to the
# setup screen, and afterwards it serves the app.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:3001/ || exit 1

EXPOSE 3001
VOLUME ["/app/data"]

CMD ["node", "apps/ui/server.ts"]
