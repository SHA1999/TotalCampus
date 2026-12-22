# MinIO server and client for local development and tests, built from source.
# MinIO no longer publishes minio/minio or minio/mc images, so this builds the pinned releases.
# Pin each release by tag and commit, and each base image by digest, when upgrading.
ARG GO_IMAGE=golang:1.24-alpine@sha256:8bee1901f1e530bfb4a7850aa7a479d17ae3a18beb6e09064ed54cfd245b7191
ARG RUNTIME_IMAGE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f
FROM ${GO_IMAGE} AS build
ENV CGO_ENABLED=0 GOFLAGS=-trimpath
# RELEASE.2025-09-07T16-13-09Z
ARG MINIO_COMMIT=01ce918d8279a20e4706b96a64396146894adee4
# RELEASE.2025-08-13T08-35-41Z
ARG MC_COMMIT=7394ce0dd2a80935aded936b09fa12cbb3cb8096
RUN go install -ldflags "-s -w \
      -X github.com/minio/minio/cmd.Version=2025-09-07T16:13:09Z \
      -X github.com/minio/minio/cmd.ReleaseTag=RELEASE.2025-09-07T16-13-09Z \
      -X github.com/minio/minio/cmd.CommitID=${MINIO_COMMIT}" \
      github.com/minio/minio@${MINIO_COMMIT}
RUN go install -ldflags "-s -w \
      -X github.com/minio/mc/cmd.Version=2025-08-13T08:35:41Z \
      -X github.com/minio/mc/cmd.ReleaseTag=RELEASE.2025-08-13T08-35-41Z \
      -X github.com/minio/mc/cmd.CommitID=${MC_COMMIT}" \
      github.com/minio/mc@${MC_COMMIT}

FROM ${RUNTIME_IMAGE}
COPY --from=build /go/bin/minio /go/bin/mc /usr/bin/
EXPOSE 9000 9001
ENTRYPOINT ["/usr/bin/minio"]
