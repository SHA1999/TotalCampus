# Master Admin fleet lab

Use this to rehearse a school release without connecting to a real ERP, cloud account or school database. The [implementation plan](../../docs/fleet-plan.md) separates this lab from the production work. The company [owner portal](../../docs/platform.md) does not use this lab. Its real deployments are in `agent`, `image` and `stack` beside this file, see [school servers and updates](../../docs/fleet.md).

## Start locally

On Linux with Python 3.12, from the repository root run:

```sh
cd infra/fleet
python3 console.py
```

Open [127.0.0.1:7310](http://127.0.0.1:7310) on that machine. Only use a trusted workstation. Anyone with local access can operate the lab. Do not forward the port. The CSRF check is not sign-in.

1. Check Maple Grove (3 branches) and Cedar (100). Register an optional fictional school with an ID like `west-hill` and domain `west-hill.test`.
2. Deploy 1.0.0 to Maple. Then deploy 1.2.0. Verify the color changes and Cedar stays pending.
3. Expand an activity row to inspect checks. Roll back Maple and confirm 1.0.0 is active.
4. Stop the console with Ctrl+C. The independent fixture processes keep serving. To inspect the live URL or stop the fixtures use the commands below. Stopping retains local inventory and release history. Redeploy a version to bring a stopped fixture back online.

```sh
python3 -m engine --state ../../.local/fleet/slots status maple
python3 console.py --stop-schools
```

## Exercise real Docker containers

This mode uses its own inventory. It needs Docker Compose v2, a C compiler, static libc and tar. The sample image returns VERSION at /health. Each version label uses the same local image. Keep one relay running per school you want to deploy. In a second terminal, use the same working directory (`infra/fleet`).

```sh
# First terminal
python3 -m engine.compose --state ../../.local/fleet-docker serve maple 9301
```

```sh
# Second terminal
image=$(sh engine/sample/image.sh)
python3 console.py --docker-sample "$image"
```

Repeat the portal journey for Maple. Inspect http://127.0.0.1:9301/health after each change. For Cedar, start another relay with `serve cedar 9302`. Keep this test image installed until teardown. After stopping the console with Ctrl+C in the second terminal:

```sh
python3 console.py --docker-sample "$image" --stop-schools
docker image rm "$image"
```

Stop each relay with Ctrl+C. Compose teardown clears the active routes. See [engine commands and limitations](engine/README.md) for direct operation. Never pass untrusted images. The console does not manage real customer infrastructure.

## Verify from infra/fleet

```sh
python3 -m unittest discover -v
sh engine/sample/test.sh
# Optional, requires Python Playwright and Chromium on PATH
python3 browser_test.py
python3 browser_test.py --docker
```

Tests use temporary state and clean up the services they start. The browser journey covers registration, two releases, canceling a rollback and completing it at mobile width.

## Deploy a wave

With the local console running, list the exact IDs for one wave. Review the dry run, then add --apply. Check the activity and live service before starting another wave.

```sh
python3 rollout.py 1.2.0 maple cedar
python3 rollout.py 1.2.0 maple cedar --apply
```

The CLI validates the release and target list before sending any changes. It deploys sequentially and stops on the first offline school, error or unexpected version. Verify the affected school and rerun the same command to skip targets already online at the chosen version. It does not undo successful deployments or schedule later waves.
