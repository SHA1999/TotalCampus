# syntax=docker/dockerfile:1
# The whole app in one image: every web app, the API, the worker and the database tools. Built once for all
# schools. `pnpm fleet image` runs this with the root of the repository as its context.
# WAL-G copies the database to an S3 store and libsodium encrypts what it sends. Both are built from the exact
# sources named here, on the same Debian as the database image that runs them. See docs/backups.md.
FROM golang:1.25-bookworm AS copies
# WAL-G 3.0.9 and libsodium 1.0.22.
ARG WALG=3e493188db28335fb93a45bd680c6ff8fc3028c1
ARG SODIUM=77e1ce5d6dee871c49ef211222ba18ef0c486bda
RUN mkdir /out && cp /etc/ssl/certs/ca-certificates.crt /out/ca.crt
RUN --mount=type=secret,id=ca cat /run/secrets/ca >> /etc/ssl/certs/ca-certificates.crt 2>/dev/null || true
WORKDIR /walg
RUN git init -q . && git fetch -q --depth 1 https://github.com/wal-g/wal-g $WALG && git checkout -q FETCH_HEAD \
  && git init -q tmp/libsodium && cd tmp/libsodium \
  && git fetch -q --depth 1 https://github.com/jedisct1/libsodium $SODIUM && git checkout -q FETCH_HEAD
RUN cd tmp/libsodium && (./configure -q --prefix="$PWD" --disable-shared --enable-static && make -s -j4 install) > /dev/null
RUN GOEXPERIMENT=jsonv2 go build -tags libsodium -trimpath -ldflags '-s -w' -o /out/wal-g ./main/pg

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
COPY --from=copies /out /opt/copies
USER node
EXPOSE 3000
CMD ["node", "infra/fleet/image/start.mjs"]
