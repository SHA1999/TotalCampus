---
name: nestjs-development
description: Add a NestJS endpoint to the school API and verify its domain behaviour.
---

# Add a NestJS endpoint to the school API and verify its domain behaviour

1. Define strict input and response types in packages/contracts. Reject unrecognised fields. Keep session selection confined to authentication routes.
2. Use run in apps/api to enter a scoped transaction. Pass tx to the domain operation. Parameterise SQL through Drizzle. Return a useful Problem for invalid state, missing records and stale writes.
3. Exercise the real HTTP route in tests/journey.test.mjs. Include malformed requests, missing credentials, another school, successful responses and replay behaviour where applicable.
