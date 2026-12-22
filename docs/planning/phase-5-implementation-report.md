# Phase 5 Implementation Report (Dashboard Owner)

Date: 2026-12-21  
Phase: 5 (Owner dashboard web app)

## Scope implemented

Implemented Phase 5 owner dashboard (`apps/web`) as a same-origin React/Vite SPA served by the existing API container, plus minimal API additions needed by the dashboard.

## Code changes

### Web app (`apps/web`)
- Added Vite + React + TypeScript SPA with owner routes:
  - `/login`
  - `/` overview
  - `/deliveries/create`
  - `/deliveries/active`
  - `/deliveries` (history + filters)
  - `/deliveries/:id` (detail + timeline)
  - `/devices/:id` (device + calibration/tare)
  - `/whatsapp` (WA/Baileys status + notification queue)
  - `/settings` (read-only safe config)
- Auth: login uses `POST /api/v1/auth/login`; session uses HttpOnly cookie + CSRF double-submit (`x-csrf-token`). CSRF token kept in memory only (no `localStorage`/`sessionStorage`). `/api/v1/auth/me` restores session.
- OTP UX (Q7/Q14): create form supports optional E.164 `courierWhatsappNumber`; OTP code is shown once in component memory only; copy button + countdown from `expiresAt`; OTP_COURIER status polled from timeline; fallback instruction shown when WA fails/pending/no number. Refresh loses OTP code (only status remains via API).
- Cancel only when `OTP_ISSUED` (API-enforced; UI hides/disables otherwise).
- Active monitor polls every 2.5s (no browser MQTT). Shows stage progression and explicit safety labels.
- History/detail show sanitized timeline + notification status; no OTP/hash/raw sensitive payload rendered. Detail exposes completion source, `actuatorInferredDoorStateAtCompletion`, final weight, lock verified=false.
- Calibration owner-only UI: tare requires "box empty" confirmation; factor requires confirmation; shows audit/outbox result messages. API already enforces owner auth + active-delivery guard.
- Manual-complete is presented as **fallback recovery** only, with explicit physical-verification checkbox + optional reason; UI labels `MANUAL_ADMIN` / "dikonfirmasi manual".
- Status wording keeps Q15=C distinctions explicit:
  - `doorState=UNKNOWN` + "Status pintu tidak terverifikasi (tanpa reed switch)"
  - solenoid shown as `INFERRED_OPEN/INFERRED_CLOSED/UNKNOWN` with "diperkirakan ... dari status solenoid (tanpa sensor)"
  - `lockVerified=false` / `UNVERIFIED`
  - `SOLENOID_INFERRED` vs `MANUAL_ADMIN` vs `DEVICE_EVENT`
  - `COMPLETED` vs `DELIVERED` (effective status when DELIVERY_RECEIVED notification is SENT)

### API (`apps/api`)
- Added dashboard support endpoints/data:
  - `GET /api/v1/deliveries/:id/timeline` (sanitized event timeline + notifications + safe delivery fields)
  - `GET /api/v1/whatsapp/status` (Phase 6 placeholder status + queue summary; no QR pairing active yet)
  - `GET /api/v1/settings` (safe/read-only config values only)
- Extended delivery list filters: `status`, `deviceId` (code or UUID), `from`, `to` (date/date-time).
- Added `MQTT_WS_PATH` to config/settings response.
- Served built web static files from API when `apps/web/dist` exists (same-origin deployment; SPA fallback for non-API routes).
- Added Helmet CSP suitable for same-origin SPA.
- Sanitized auth responses: `POST /api/v1/auth/login` and `GET /api/v1/auth/me` now return only `id`, `email`, `role` in `user` (never `passwordHash`).
- CORS accepts same-origin browser requests when the request `Origin` host matches `Host`/`X-Forwarded-Host`, even when `CORS_ORIGINS` is empty; explicitly configured origins still work and unknown origins are rejected with 403.
- Session/CSRF cookies set `Secure` only when the request actually arrived over HTTPS (`req.secure`, honoring `X-Forwarded-Proto` behind the tunnel), so plain-HTTP LAN login works while HTTPS deployments keep secure cookies.

### Repo / deploy
- Updated Dockerfile to copy `apps/web/package.json` and build workspace (includes web build).
- Updated `docker-compose.yml` to pass `MQTT_WS_PATH` to API.
- Exposed the API container on `0.0.0.0:3000` (instead of `127.0.0.1:3000`) so the dashboard is reachable directly from the LAN at `http://192.168.10.162:3000`.
- Updated `pnpm-lock.yaml` for web dependencies.

## Safety / contract invariants preserved

- No OTP plaintext/hash exposed in history/detail/timeline endpoints or UI.
- No password hash exposed in login/me auth responses.
- No MQTT credentials/secrets exposed by settings endpoint or web bundle.
- No browser MQTT/WebSocket connection; dashboard uses REST polling only.
- `doorState` remains `UNKNOWN`; `lockVerified` remains `false`; solenoid is inferred only.
- Manual completion remains owner-only fallback with confirmation + audit (backend enforced).

## Verification

### Automated (local)
- `pnpm install --lockfile-only` PASS
- `pnpm --filter @smartbox/contracts build` PASS
- `pnpm --filter @smartbox/web build` PASS
- `pnpm --filter @smartbox/api typecheck` PASS
- `pnpm --filter @smartbox/mqtt-worker typecheck` PASS
- `pnpm --filter @smartbox/api test` PASS (23 tests; the default 5s per-test timeout was intermittently exceeded under local load because login uses bcrypt cost 12 — a normal re-run passed all 23 tests in ~30s)
- `pnpm --filter @smartbox/mqtt-worker test` PASS (8 tests)
- `pnpm --filter @smartbox/contracts test` PASS (20 tests)

## Production deployment (SSH: `laboratory@192.168.10.162`)

- Inspected running stack: postgres/mosquitto/api/mqtt-worker healthy on loopback; host cloudflared service active (token-based).
- Deployed by pulling `main` in `/opt/smart-package-box` and rebuilding/restarting compose services with `docker compose up -d --build`.
- Production HEAD after final deploy: `b50f7eb fix: make owner env credentials authoritative in prisma seed`.
- Post-deploy smoke evidence (all verified over SSH against `http://127.0.0.1:3000`):
  - `GET /healthz` → `{"status":"ok","service":"api"}`; `GET /readyz` → `{"ready":true,"database":true,"broker":true}`.
  - `GET /` → 200 `text/html`, title "Smart Package Box — Dashboard Owner"; JS/CSS assets → 200 with correct content types; SPA route `/deliveries/active` → 200 (fallback works).
  - Login with wrong password → 401; login with owner credentials → 200, `user` contains only `id`/`email`/`role` (no `passwordHash`), CSRF token returned and cookie set.
  - `GET /api/v1/auth/me` → 200 with sanitized user (no `passwordHash`).
  - Authenticated `dashboard/summary`, `settings`, `whatsapp/status`, `devices`, `deliveries`, `notifications` → all 200.
  - `GET /api/v1/deliveries/<unknown-uuid>/timeline` → 404 `NOT_FOUND` (no data leakage).
  - CORS: `Origin: https://smartbox.wahidaziz.space` with matching `X-Forwarded-Host` → 200 with `Access-Control-Allow-Origin` reflected + `Access-Control-Allow-Credentials: true`; `Origin: https://evil.example.com` → 403.
  - CSRF: mutation without `x-csrf-token` → 403.
- LAN access verification (from a separate machine on the network):
  - `docker ps` → `0.0.0.0:3000->3000/tcp, [::]:3000->3000/tcp`; `ss` confirms `LISTEN 0.0.0.0:3000`.
  - `http://192.168.10.162:3000/` → 200 with dashboard HTML and security headers.
  - Login over plain HTTP → 200; `Set-Cookie` has `HttpOnly; SameSite=Strict` and no `Secure` flag; `GET /api/v1/auth/me` with the cookie → 200.
  - Simulated HTTPS (`X-Forwarded-Proto: https`) → `Set-Cookie` includes `Secure`, so tunnel/HTTPS clients remain protected.
  - CORS with `Origin: http://192.168.10.162:3000` → reflected `Access-Control-Allow-Origin` + `Allow-Credentials: true`.
  - Blank-page issue on first LAN attempt was traced to Helmet's default `upgrade-insecure-requests` CSP directive, which forced the SPA's own JS/CSS requests to HTTPS. It is now explicitly disabled; final CSP keeps all other Helmet defaults and no longer contains `upgrade-insecure-requests`. JS/CSS assets return 200 over plain HTTP.

## Component Testing menu (Solenoid Lock/Unlock)

Added a dedicated owner-only menu `Component Testing` (`/component-testing`) to the dashboard (deployed 2026-12-22, commit `3bfefe2`).

- **UI (`apps/web/src/pages/ComponentTestingPage.tsx`, `Layout.tsx`, `App.tsx`, `api.ts`)**
  - Sidebar menu "Component Testing" under Sistem; device selector, connection/state badges, inferred solenoid state, `doorState=UNKNOWN`, `lockVerified=false`.
  - Explicit "Lock Solenoid" / "Unlock Solenoid" buttons gated by: online device, `ACTUATOR_TEST_VIA_DASHBOARD=true`, explicit safety confirmation checkbox, optional reason (3–160 chars).
  - Prominent warning that actuation is physical, Q15=C has no reed switch, position is inferred only, and firmware/hardware safety gates must be enabled before real movement.
- **API (`apps/api`)**
  - `POST /api/v1/devices/:id/actuator-test` with `requireAuth` + CSRF + `actuatorTestRequestSchema` (`action: LOCK|UNLOCK`, `confirmActuatorTest: true`, optional `reason`).
  - `DeviceService.testActuator` checks `ACTUATOR_TEST_VIA_DASHBOARD`; repository (`PrismaBackendRepository` and `MemoryBackendRepository`) enforces active device, `connection === 'online'`, and no active delivery (`DEVICE_BUSY`).
  - Command enqueued as `maintenance.actuator-test` on `smartbox/v1/<device>/commands/maintenance/actuator-test` (QoS 1, non-retained, 15s TTL) with audit action `ACTUATOR_TEST` (includes action, reason, `doorState=UNKNOWN`, `lockVerified=false`, `inferredOnly=true`).
  - `GET /api/v1/settings` exposes `actuatorTestViaDashboard`.
- **Contracts / DB**
  - `LOCK` added to `commandActions`, `ACTUATOR_TEST` to `auditActions`, `maintenance.actuator-test` command schema + topic suffix, and `actuatorTestRequestSchema`.
  - Prisma enums extended with `CommandType.MAINTENANCE_ACTUATOR_TEST` and `AuditAction.ACTUATOR_TEST`; migration `20261222120000_component_testing/migration.sql` applied on production.
  - Production `.env` sets `ACTUATOR_TEST_VIA_DASHBOARD=true` (default in config remains `false` for safe deployments).
- **Verification**
  - Local `pnpm verify` PASS (contracts 21 tests, API 26 tests, mqtt-worker 8 tests; build + typecheck clean).
  - Production HEAD `3bfefe2`; `prisma migrate status`: database up to date (2 migrations), DB enum values present.
  - `GET /component-testing` over LAN `http://192.168.10.162:3000/component-testing` → 200; built JS/CSS → 200 and bundle contains `Component Testing` + `maintenance.actuator-test`.
  - Owner login → 200; `settings.actuatorTestViaDashboard === true`; request without `confirmActuatorTest` → 400 `VALIDATION_ERROR`; LOCK with valid CSRF while `spb-001` offline → 409 `DEVICE_OFFLINE` (no physical actuation performed during smoke test).

## Notes / follow-ups

- WhatsApp/Baileys integration remains Phase 6; dashboard shows placeholder/disconnected status and queue from DB outbox.
- Public domain routing for `smartbox.wahidaziz.space` depends on an externally managed Cloudflare tunnel route to `http://127.0.0.1:3000`; the tunnel is token-managed on the host and was not modified in this phase. Reachability from inside the production host was not confirmed (`curl https://smartbox.wahidaziz.space/healthz` returned 000 during checks), so public-URL verification remains a follow-up.
- Owner credentials are sourced from `/opt/smart-package-box/.env` (`OWNER_EMAIL`, `OWNER_PASSWORD`) and applied by `prisma/seed.ts` on every API start. The seed now updates the existing owner's email/passwordHash, so changing those values and restarting compose takes effect; previously `upsert(..., update: {})` left the old password hash intact.
- Physical acceptance remains pending (hardware/solenoid/flyback gate). Phase 5 does not change physical safety gates. The Component Testing menu enqueues `maintenance.actuator-test` commands, but the ESP32 firmware must implement this command type and enable the hardware safety gates (`SMARTBOX_Q15_RISK_ACCEPTED`, `SMARTBOX_FLYBACK_INSTALLED`, `SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW`) before physical lock/unlock will occur.