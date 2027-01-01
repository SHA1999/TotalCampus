# syntax=docker/dockerfile:1
# The whole app in one image: every web app, the API, the worker and the database tools. Built once for all
# schools, in parts, so that only what changed is built and stored again. See docs/releases.md. `pnpm fleet image`
# runs this with the root of the repository as its context. tools/parts.mjs knows the stages by name.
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

# The code with everything that is needed to build it.
FROM node:24-bookworm-slim AS source
WORKDIR /src
ENV CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1 EXPO_NO_TELEMETRY=1
# Only for a network that looks into https. The certificate stays in this stage.
ENV NODE_EXTRA_CA_CERTS=/ca.pem
RUN --mount=type=secret,id=ca cat /run/secrets/ca > /ca.pem 2>/dev/null || true
RUN npm install --global pnpm@11.25.0
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --prefer-offline

# Each part in a folder of its own, with its files where the image has them. BUILD names what has to be built
# for the parts that are wanted, such as --filter=@campus/crm... and builds everything when it is empty.
# Database changes are not in the part of the other shared code, so that one of them changes nothing else.
FROM source AS built
ARG BUILD
RUN [ "$BUILD" = none ] || pnpm build $BUILD
RUN set -e; \
  part() { name=$1; shift; mkdir -p "/parts/$name/app"; \
    tar -c --exclude=node_modules --exclude=.next/cache --exclude=.turbo "$@" | tar -x -C "/parts/$name/app"; }; \
  part tools package.json pnpm-lock.yaml pnpm-workspace.yaml tools infra apps/mobile/package.json; \
  part packages --exclude=packages/database/*.sql --exclude=packages/database/migrations packages; \
  part database packages/database/*.sql packages/database/migrations; \
  for app in apps/*; do [ "$app" = apps/mobile ] || part "${app#apps/}" "$app"; done

# The libraries that run, without the tools for building. They only depend on the lists of packages.
FROM source AS modules
RUN mkdir -p /out/app && find package.json pnpm-lock.yaml pnpm-workspace.yaml apps packages \
    -name node_modules -prune -o -type f \( -path '*/package.json' -o -path 'pnpm-*' -o -path package.json \) -print \
  | tar -c -T - | tar -x -C /out/app
RUN cd /out/app && pnpm install --prod --frozen-lockfile --prefer-offline --store-dir /src/.pnpm-store --filter '!@campus/mobile' \
  && rm -rf .pnpm-store node_modules/.pnpm/@embedded-postgres* && find . -name node_modules -prune -o -type f -exec rm {} +

# One part as an image of its own. `pnpm fleet image` stores it, and puts a release together from these.
FROM scratch AS part
ARG PART
COPY --from=built --chown=1000:1000 /parts/${PART} /
FROM scratch AS libraries
COPY --from=modules --chown=1000:1000 /out /
FROM scratch AS backups
COPY --from=copies /out /opt/copies

FROM node:24-bookworm-slim AS base
ENV NODE_ENV=production
WORKDIR /app
USER node
EXPOSE 3000
CMD ["node", "infra/fleet/image/start.mjs"]

# The whole release at once, for tests and for a computer without a registry. It has the same files.
FROM base
ARG RELEASE
ARG COMMIT
ENV TC_RELEASE=$RELEASE
LABEL org.opencontainers.image.version=$RELEASE org.opencontainers.image.revision=$COMMIT
COPY --from=backups / /
COPY --from=libraries / /
COPY --from=built --chown=1000:1000 /parts/*/ /
