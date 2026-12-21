# Phase 3 Implementation Report (Backend + Database)

Date: 2026-12-21  
Phase: 3 (backend + database, mock actuator)

## Implemented

- Added Prisma/Postgres schema and initial migration:
  - `prisma/schema.prisma`
  - `prisma/migrations/20261220000000_init/migration.sql`
  - `prisma/migrations/migration_lock.toml`
  - `prisma/seed.ts` (idempotent owner + `spb-001` device + messenger singleton)
- Manual SQL safety guards in migration:
  - one active delivery per device (`Delivery_one_active_per_device`)
  - `doorState = UNKNOWN` and `lockVerified = false` on `Device` and `Delivery`
  - command outbox `retained = false`
- Added API app (`apps/api`, TypeScript/ESM, Express 5):
  - owner auth (`/api/v1/auth/login|logout|me`) with signed HttpOnly session cookie + CSRF double-submit
  - delivery endpoints (create/list/detail/cancel/manual-complete)
  - device endpoints (list/detail/calibration tare/factor)
  - notification list/retry endpoint
  - dashboard summary endpoint
  - health/readiness (`/healthz`, `/readyz` with DB + broker check)
  - Helmet, CORS allowlist, JSON body limit, rate limits, Zod validation, consistent error format
- Added domain/security services:
  - CSPRNG 6-digit OTP generation (leading zeros allowed)
  - HMAC-SHA256 OTP hash bound to `deliveryId` (no plaintext OTP stored)
  - AES-256-GCM encryption for `OTP_COURIER` notification payload
  - delivery state transition guards
  - redaction-aware logging
- Added repositories:
  - `MemoryBackendRepository` for automated local tests
  - `PrismaBackendRepository` for Postgres deployment
  - atomic OTP verification flow (expiry/used/attempt/lockout/single-use) with command enqueue
  - event dedupe by `messageId` and `(requestId, type)` where applicable
  - command outbox enqueue/claim/retry/expiry helpers
- Added MQTT worker (`apps/mqtt-worker`):
  - subscribes to `smartbox/v1/+/events/#` and `smartbox/v1/+/commands/sync/request`
  - validates schema before state changes; invalid/unknown payloads do not mutate state
  - handles OTP verify, access ack, door-state placeholder (stored as UNKNOWN only), inferred actuator state, scale reading, finish request, delivery completed, device health, sync request, calibration result
  - publishes commands via outbox (QoS 1, non-retained) with retry/expiry
- Added Docker/runtime wiring:
  - `Dockerfile`, `.dockerignore`
  - updated `docker-compose.yml` with `postgres`, `api`, `mqtt-worker` (and existing mosquitto/tunnel profile)
  - API container runs `prisma migrate deploy` + `prisma seed` before serving
  - updated `.env.example` and `README.md`
- Added tests:
  - API: crypto, repository invariants/idempotency, HTTP routes/auth/CSRF/redaction/calibration/cancel/manual-complete
  - Worker: event handling/idempotency/schema rejection/Q15 gate/sync/calibration result, outbox retry/expiry/non-retained publish

## Safety invariants preserved

- No OTP plaintext in DB, logs, audit details, event payload storage, or notification outbox. Create-delivery response is the only place plaintext OTP is returned.
- `OTP_COURIER` outbox stores encrypted payload (ciphertext + iv + authTag), not plaintext OTP.
- `doorState` remains `UNKNOWN`; `lockVerified` remains `false`.
- `actuatorInferredDoorState` is advisory only; UI/notification text uses "diperkirakan ... dari status solenoid (tanpa sensor)".
- `SOLENOID_INFERRED` completion is blocked unless `Q15_RISK_ACCEPTED=true`.
- Calibration commands are owner-only and rejected when device is not idle/ready.
- MQTT commands are QoS 1, non-retained, and carry command/expiry/transaction binding.

## Verification run

Passed locally:

```powershell
pnpm install
$env:DATABASE_URL='postgresql://smartbox:CHANGE_ME@localhost:5432/smartbox'; pnpm prisma:validate
$env:DATABASE_URL='postgresql://smartbox:CHANGE_ME@localhost:5432/smartbox'; pnpm prisma:generate
pnpm verify
```

Result:

- `@smartbox/contracts` tests: 20 passed
- `@smartbox/api` tests: 23 passed
- `@smartbox/mqtt-worker` tests: 8 passed
- workspace build/typecheck/test: passed

## Not run / pending

- Docker Compose runtime smoke test (Postgres + Mosquitto + API + worker) was **not run** because Docker is unavailable in this environment.
- No live MQTT broker integration against running Mosquitto was executed in this session (covered by local automated tests/mocks).
- No physical device/solenoid flow (Phase 4 gate). Actuator remains mock.
- Dashboard (Phase 5) and WhatsApp delivery worker (Phase 6) not implemented.

## Notes / follow-ups

- For production, replace all `CHANGE_ME` / `development-*` secrets and keep `TRUST_PROXY`/CORS aligned with the tunnel.
- Before Phase 4, run the full Docker smoke test and broker ACL/WSS checks from the runbook, then complete the physical gate and waiver-controlled actuator flow.
- Consider adding a dedicated API integration test that exercises the real Prisma repository against a disposable Postgres in CI when Docker is available.
