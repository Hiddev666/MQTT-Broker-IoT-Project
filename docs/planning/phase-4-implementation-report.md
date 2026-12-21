# Phase 4 Implementation Report (Physical Delivery Flow, Q15=C guarded)

Date: 2026-12-21  
Phase: 4 (physical-delivery integration, waiver-gated)

## Scope implemented

Implemented Phase 4 code path with Q15=C guardrails (waiver signed, flyback gate required for physical actuation). This enables the end-to-end delivery flow in software while preventing unsafe/false physical claims.

## Code changes

### Backend (`apps/api`)
- Added `markFinishFlow(...)` in repository (memory + Prisma) to advance active delivery through `DOOR_OPEN -> FINISH_REQUESTED -> WAITING_DOOR_CLOSE` when a valid finish request is accepted.
  - Stores final/last weight and `actuatorInferredDoorState` (advisory only).
  - Keeps `doorState=UNKNOWN` and `lockVerified=false`.
  - Idempotent for already-advanced/completed deliveries.
- Updated completion path (`completeDelivery` / `completeFromDevice`):
  - Allows valid completion progression from active states to `COMPLETED` only when `Q15_RISK_ACCEPTED=true`.
  - Requires `CompletionSource.SOLENOID_INFERRED` + `actuatorInferredDoorState=INFERRED_CLOSED`.
  - Rejects `DEVICE_EVENT` completion source (no reed sensor path active).
  - Persists `completionSource=SOLENOID_INFERRED`, `actuatorInferredDoorStateAtCompletion`, final weight, `doorState=UNKNOWN`, `lockVerified=false`.
  - Creates `DELIVERY_RECEIVED` notification outbox entry once (upsert/transaction-safe) with text: **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
- Manual admin completion fallback preserved (`/deliveries/:id/manual-complete`, owner-only): stores `MANUAL_ADMIN`, `UNKNOWN`, `lockVerified=false`, manual-confirmation notification text.

### MQTT worker (`apps/mqtt-worker`)
- `delivery.finish-request` handler:
  - validates active transaction + min weight + `scaleState=READY`.
  - on accept: marks finish flow (`WAITING_DOOR_CLOSE`) then publishes `delivery.finish-result` (accepted).
  - on reject: publishes `delivery.finish-result` (rejected, reason).
- `delivery.completed` handler:
  - attempts completion only through guarded service/repo path.
  - if blocked (waiver off or not inferred closed), publishes rejected `delivery.finish-result` with reason (`Q15_RISK_NOT_ACCEPTED` / `INFERRED_CLOSED_REQUIRED`); no completion side effects.
- Existing dedupe/sanitization preserved (`messageId`/request handling, no OTP plaintext stored).

### Firmware (`firmware/esp32`)
- `config.h`:
  - bumped firmware version to `0.4.0-phase4`.
  - added explicit build gates: `SMARTBOX_Q15_RISK_ACCEPTED`, `SMARTBOX_FLYBACK_INSTALLED`, `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW` (default safe/off).
- `lock_controller.cpp`:
  - unlock allowed only when waiver + flyback + explicit physical-flow build gate are all true.
  - boot-safe lock default; fail-safe forced lock on gate failure.
  - max energize timeout forces lock.
  - actuator inferred state is advisory only; no physical door/lock proof.
- `SmartPackageBox.ino`:
  - grant handling requires sync/ready + physical gates; rejects command when gate blocked.
  - on unlock: publishes ack + inferred actuator state (`INFERRED_OPEN` advisory), enters unlock window.
  - unlock timeout: forces lock, publishes inferred state, enters `RECOVERY_REQUIRED` (no door-closed claim).
  - finish (`A`) requires stable READY scale and min/capacity checks; sends finish request (no auto-complete).
  - on accepted finish-result: applies LOCK, publishes inferred state, sends `delivery.completed` only when gate passes and actuator inferred closed.
  - no auto-tare; no auto-unlock on reconnect/restart; duplicate command IDs ignored.

## Safety invariants preserved

- `doorState` remains `UNKNOWN` (no reed switch).
- `lockVerified` remains `false` (no bolt sensor).
- Solenoid state is **inferred only** (`actuatorInferredDoorState`), not physical proof.
- Completion source for device path is `SOLENOID_INFERRED` only when waiver gate passes.
- Manual admin fallback remains available.
- No OTP plaintext in logs/persisted event payloads.
- MQTT command publishes remain QoS 1, non-retained.

## Verification

### Automated (local)
- `pnpm --filter @smartbox/contracts --filter @smartbox/api --filter @smartbox/mqtt-worker build` PASS
- `pnpm --filter @smartbox/contracts test -- --run` PASS (20 tests)
- `pnpm --filter @smartbox/api test -- --run --testTimeout=30000` PASS (23 tests)
- `pnpm --filter @smartbox/mqtt-worker test -- --run` PASS (8 tests)

### Production (SSH: `laboratory@192.168.10.162`)
- Pre-deploy inspection:
  - `/opt/smart-package-box` was Phase 1 state (only `smartbox-mosquitto` running; no postgres/api/worker; old compose without app services).
  - Existing env flags kept as actual condition: `Q15_RISK_ACCEPTED=true`, `FLYBACK_INSTALLED=false`, `DOOR_STATE_SOURCE=SOLENOID_INFERRED`.
  - `.env` backup created before changes (`.env.bak.phase4.*`).
- Missing prod env values were set (random secrets generated on server; values not recorded in repo/report): `POSTGRES_PASSWORD`, `OWNER_EMAIL`, `OWNER_PASSWORD`, and `DATABASE_URL` aligned to postgres password.
- Deploy performed by updating `/opt/smart-package-box` to pushed `main` and running `docker compose up -d --build`.

Post-deploy smoke checks (PASS):
- `docker compose ps` shows `smartbox-postgres`, `smartbox-mosquitto`, `smartbox-api`, `smartbox-mqtt-worker` running (API/worker healthy after startup).
- `GET http://127.0.0.1:3000/healthz` => `200`.
- `GET http://127.0.0.1:3000/readyz` => `200` with database+broker ready.
- MQTT worker logs show MQTT connection and outbox publisher active (no crash loop).

## Not run / pending (physical acceptance)

The following Phase 4 physical acceptance items were **not** executed in this session (no device hardware control from this environment):
- Real solenoid unlock/lock actuation on ESP32 with flyback/TVS installed.
- End-to-end OTP -> unlock -> inferred open -> stable weight -> finish -> lock -> inferred closed -> completion.
- Power-loss/restart physical scenarios and actuator fault scenarios.
- Flyback/TVS physical gate confirmation on hardware (`FLYBACK_INSTALLED` remains `false` in prod env).

## Notes / next steps

- Before any real physical unlock test, set hardware/build gates appropriately (`FLYBACK_INSTALLED=true` only when actually installed; firmware build flags must enable physical flow intentionally).
- Run Phase 4 hardware acceptance checklist in `docs/planning/phase-4-physical-delivery.md` on the actual device.
- For dashboard/WA phases, continue using the inferred-state wording (no physical lock/door claims).
