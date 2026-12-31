# Deployment engine

Run from `infra/fleet` on Linux with Python 3.12. Use a trusted private state directory on a local filesystem. All sample services bind to loopback. These two modes operate independently. Neither accesses real school records.

## Console and CLI sandbox

```sh
python3 -m engine --state .local/demo deploy maple 1.0.0
python3 -m engine --state .local/demo deploy maple 1.1.0
python3 -m engine --state .local/demo status maple
python3 -m engine --state .local/demo deploy maple 0.0.0  # intentional failure
python3 -m engine --state .local/demo rollback maple
python3 -m engine --state .local/demo stop maple
python3 -m unittest engine.test_engine -v
```

Each operation returns one JSON object. On error the command returns nonzero. A successful deploy starts a detached Python process per school. GET the returned `url` to see the release serving traffic. The proxy keeps the same port until stopped. Each release is a small HTTP fixture, with `0.0.0` reserved for a 503 readiness test. New requests use the candidate after its health check. Failed proxy verification or manifest writes revert the route. An exact deploy retry checks the active service. Rollback swaps the current and previous versions, so check status before retrying a rollback. Concurrent operations on the same school return a busy error.

Stop each school before deleting its state directory, including after failed deployments. Stop retains the manifest and the next deploy or rollback recreates the last active fixture. A changed process URL on restart is expected. The portal defaults to this mode. See the [lab guide](../README.md) to connect it to Docker.

## Docker Compose pilot

This adapter requires the local Docker daemon and Compose v2. Start with the self-contained integration test. It needs curl, tar, a C compiler and static libc. It imports a minimal non-root image from a local binary, verifies blue, green and rollback through the same TCP port, then removes its containers, network, image and temporary state.

```sh
sh engine/sample/test.sh
```

To test manually, start the foreground loopback relay in one terminal.

```sh
python3 -m engine.compose --state .local/demo serve maple 9301
```

Use a second terminal in the same directory.

```sh
image=$(sh engine/sample/image.sh)
python3 -m engine.compose --state .local/demo deploy maple 1.0.0 "$image"
python3 -m engine.compose --state .local/demo deploy maple 1.1.0 "$image"
curl http://127.0.0.1:9301/health
python3 -m engine.compose --state .local/demo rollback maple
python3 -m engine.compose --state .local/demo status maple
python3 -m engine.compose --state .local/demo stop maple
docker image rm "$image"
```

Stop the relay with Ctrl+C. Compose stop tears down the project and clears the route. For a different trusted local image use its full Docker image ID from `docker image inspect --format '{{.Id}}' NAME`. The service must run with a read-only root filesystem, no capabilities, listen on container port 8000, and return 200 on GET /health. Compose passes the release as VERSION. The sample uses a single image with two values of VERSION. Real releases can use distinct image IDs. Keep rollback images installed.

The relay reads the atomically replaced route per TCP connection. Existing connections continue on the old container until disconnected, idle for 60 seconds, or the slot is reused. A failed candidate health check leaves the route unchanged. Failed checks through the relay restore the prior route. Rollback recreates the former image in the inactive slot. Status shows the saved route, without rechecking service health.

This pilot handles a single stateless container per slot. Production work remains for durable proxy supervision and crash reconciliation, TLS, signed release approval, multi-service ERP packaging, shared data services, schema compatibility, job coordination, backups, and remote execution. No VM, secrets or external infrastructure are provisioned here.
