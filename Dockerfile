# syntax=docker/dockerfile:1
#
# Three stages: build the app (with devDependencies), install the runtime dependencies, assemble.
# The image is much larger than the app itself because the Agent SDK brings the native Claude CLI
# (an optional npm dependency, about 430 MB).

# The build output (dist/) is plain JavaScript, so it is built once on the build machine's own
# architecture, also for multi-platform images.
FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Runtime dependencies for the target architecture (the Claude CLI is a native binary).
FROM node:26-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:26-bookworm-slim
LABEL org.opencontainers.image.title="Tastentier" \
      org.opencontainers.image.description="Piano learning web app for any MIDI keyboard: real sheet music, adaptive daily plan, optional Claude teacher" \
      org.opencontainers.image.source="https://github.com/tonobo/tastentier" \
      org.opencontainers.image.url="https://github.com/tonobo/tastentier" \
      org.opencontainers.image.documentation="https://github.com/tonobo/tastentier/blob/main/docs/INSTALL.md" \
      org.opencontainers.image.licenses="MIT"
# HOME=/tmp: the Claude CLI needs a writable HOME; the app writes nothing else to the file system
# (it runs with a read-only root file system when /tmp is a tmpfs/emptyDir).
ENV NODE_ENV=production PORT=8080 HOME=/tmp
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The files belong to root; the process runs as uid 1000 (node) and can only read them.
USER node
EXPOSE 8080
# The slim image has no curl/wget: health check with Node itself. /readyz also checks the database.
# (Kubernetes ignores HEALTHCHECK and uses the probes from the Helm chart.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/readyz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Migrations run automatically at start (dist/server/migrations, table schema_migrations);
# the server waits up to 60 s for the database.
# User management inside the container: node dist/server/cli.js user list|add|passwd|delete
CMD ["node", "dist/server/index.js"]
