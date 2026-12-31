# syntax=docker/dockerfile:1
# The whole app in one image: every web app, the API, the worker and the database tools. Built once for all
# schools. `pnpm fleet image` runs this with the root of the repository as its context.
FROM node:24-bookworm-slim AS build
WORKDIR /src
ENV CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 EXPO_NO_TELEMETRY=1
# Only for a network that looks into https. The certificate stays in this stage.
ENV NODE_EXTRA_CA_CERTS=/ca.pem
RUN --mount=type=secret,id=ca cat /run/secrets/ca > /ca.pem 2>/dev/null || true
RUN npm install --global pnpm@11.25.0
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --prefer-offline && pnpm build
# Everything that runs, without sources of the phone app, caches and tools for building.
RUN mkdir /out && tar -c \
  --exclude=node_modules --exclude=.pnpm-store --exclude=.next/cache --exclude=.turbo --exclude=apps/mobile \
  package.json pnpm-lock.yaml pnpm-workspace.yaml apps packages tools infra | tar -x -C /out \
  && mkdir -p /out/apps/mobile && cp apps/mobile/package.json /out/apps/mobile/
RUN cd /out && pnpm install --prod --frozen-lockfile --prefer-offline --store-dir /src/.pnpm-store --filter '!@campus/mobile' \
  && rm -rf .pnpm-store node_modules/.pnpm/@embedded-postgres*

FROM node:24-bookworm-slim
ARG RELEASE
ARG COMMIT
ENV NODE_ENV=production TC_RELEASE=$RELEASE
LABEL org.opencontainers.image.version=$RELEASE org.opencontainers.image.revision=$COMMIT
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "infra/fleet/image/start.mjs"]
