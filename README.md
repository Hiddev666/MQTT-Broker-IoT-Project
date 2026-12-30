# Smart Package Box

> Status: **Phase 0–3 terimplementasi di level kode** (20 Desember 2026). Konfigurasi Mosquitto/ACL dan uji internal (termasuk WSS internal) lolos. Phase 3 menambah Prisma/Postgres, API owner, OTP, MQTT worker, idempotensi, command outbox, dan enkripsi `OTP_COURIER`. Gate WSS publik `mqtt.wahidaziz.space:443/` masih menunggu route tunnel existing stabil. Validasi build/flash firmware, transaksi fisik, dan dashboard masih pending; solenoid tetap mock.

Sistem kotak paket pintar berbasis ESP32 WROOM-32 (Arduino framework) dengan akses OTP, timbangan 20 kg, MQTT melalui WebSocket aman (WSS) via Cloudflare Tunnel, backend TypeScript/ESM, dashboard owner, dan notifikasi WhatsApp. PRD tetap berada di [`docs/PRD.md`](docs/PRD.md) sebagai *single source of truth*.

---

## 1. Prinsip keselamatan

- Akses fisik **selalu diputuskan backend**. ESP32 tidak pernah membuka kunci hanya karena OTP lokal, koneksi tersambung, atau pesan retained.
- **Fail-secure**: saat boot, reconnect, kehilangan MQTT, sync gagal, atau state tidak jelas, solenoid berada pada posisi mengunci dan tidak ada auto-unlock / auto-tare.
- Hanya `status`/availability yang boleh retained. Semua command bersifat **non-retained**, memiliki `commandId`, `expiresAt`, dan binding transaksi.
- Idempotensi memakai `messageId` (event), `requestId` (finish/calibration), dan `commandId` (command).
- Tanpa reed switch dan sensor bolt: `doorState = UNKNOWN`, `lockVerified = false`, status solenoid hanya `actuatorInferredDoorState`. Teks UI/WA wajib: **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
- Flyback/TVS **wajib** dipasang dan boot-safe diuji sebelum solenoid dipakai pada transaksi fisik Phase 4.
- Tidak ada secret, OTP plaintext, WhatsApp session, MQTT credential, atau private key yang boleh masuk repository, log, atau event sanitized.

---

## 2. Struktur workspace

```text
apps/
  api/                    # Phase 3 — REST API owner, domain services, repository
  web/                    # Phase 5 — dashboard owner
  mqtt-worker/            # Phase 3 — MQTT event consumer + command outbox publisher
  notification-worker/    # Phase 6 — Baileys outbox worker
packages/
  contracts/              # Phase 0 — enum, topic, Zod schema, DTO, redaction
prisma/                   # Phase 3 — schema, migration, seed
docker-compose.yml        # Phase 1 + 3 — Mosquitto, Postgres, API, worker, tunnel profile
Dockerfile                # Phase 3 — build image API/worker
infra/
  mosquitto/              # Phase 1 — mosquitto.conf, acl.example, passwords.example
  cloudflared/            # Phase 1 — config.example.yml (referensi classic tunnel)
firmware/esp32/           # Phase 2 — Arduino ESP32 WROOM-32, build system sendiri
docs/
  PRD.md
  architecture.md
  planning/               # Rencana Phase 0–7, ADR, matriks test, waiver Q15=C
```

Fase mendatang (`apps/web`, `apps/notification-worker`) sengaja belum berisi kode aplikasi. Yang sudah diimplementasikan: `@smartbox/contracts` (Phase 0), broker/tunnel (Phase 1), firmware foundation (Phase 2), dan backend/database (Phase 3).

---

## 3. Peta phase dan gate

| Phase | Fokus | Gate keluar |
|---|---|---|
| 0 | Repository & kontrak | Workspace ESM private, kontrak + test lulus, `.env.example`, `.gitignore`, README, ADR tersedia |
| 1 | Broker & tunnel | **Siap deploy**: konfigurasi dan uji internal lolos; gate WSS `mqtt.wahidaziz.space:443/` menunggu route tunnel existing stabil (tanpa connector duplikat/502); anonymous ditolak; ACL per device teruji |
| 2 | Firmware foundation | FSM/I/O/WSS/boot-safe lolos; solenoid masih mock sampai gate fisik |
| 3 | Backend + database | OTP end-to-end via MQTT; outbox aman; actuator mock |
| 4 | Physical delivery | Flyback/TVS + boot-safe lolos; waiver Q15=C aktif; transaksi fisik memakai `SOLENOID_INFERRED` |
| 5 | Dashboard | Owner buat OTP, input nomor kurir, lihat status/riwayat, kalibrasi |
| 6 | WhatsApp worker | `OTP_COURIER` + `DELIVERY_RECEIVED` terkirim/tercatat; WA down tidak mengubah delivery |
| 7 | Hardening & acceptance | 15 skenario E2E, backup/restore, AC ditandai benar (AC-03/05/09 waived-with-risk) |

Detail rencana dan gate ada di [`docs/planning/README.md`](docs/planning/README.md). Ringkasan arsitektur ada di [`docs/architecture.md`](docs/architecture.md).

---

## 4. Cara menjalankan kontrak test

Phase 0 memakai pnpm workspace. Versi pnpm terkunci di `packageManager` (`pnpm@12.30.1`).

```powershell
npm install -g pnpm@12.30.1
pnpm install
pnpm verify
```

Perintah setara:

```powershell
pnpm --filter @smartbox/contracts test
pnpm --filter @smartbox/contracts typecheck
pnpm lint
```

`pnpm verify` menjalankan build, typecheck, dan seluruh test workspace. Test kontrak mencakup envelope/topic/enum, command expiry, DTO API, redaction OTP, dan pemeriksaan `.env.example`/`.gitignore`.

### Phase 3: API + worker + database

```powershell
cp .env.example .env
# Isi semua CHANGE_ME, terutama POSTGRES_PASSWORD, DATABASE_URL,
# SESSION_SECRET, OTP_HMAC_SECRET, OTP_CIPHER_KEY, MQTT_PASSWORD,
# OWNER_PASSWORD, dan CORS_ORIGINS.
docker compose up -d --build
```

Compose menjalankan migrasi + seed otomatis pada container `api`, lalu API di `127.0.0.1:3000` dan worker MQTT internal. Endpoint liveness: `GET /healthz`; readiness: `GET /readyz` (DB + broker). Login owner memakai `POST /api/v1/auth/login` dengan `OWNER_EMAIL`/`OWNER_PASSWORD`; cookie session `HttpOnly` + CSRF double-submit (`x-csrf-token`).

Untuk verifikasi lokal tanpa Docker/Postgres/Mosquitto:

```powershell
pnpm prisma:validate
pnpm --filter @smartbox/api test
pnpm --filter @smartbox/mqtt-worker test
pnpm verify
```

Catatan: mode `NODE_ENV=production` menolak secret yang masih `CHANGE_ME`/`development-...`.

---

## 5. Konfigurasi default (sementara dan dapat diubah)

| Variabel | Nilai | Status |
|---|---|---|
| `PUBLIC_MQTT_HOST` | `mqtt.wahidaziz.space` | Q8, host tetap |
| `PUBLIC_APP_HOST` | `smartbox.wahidaziz.space` | Q8, host tetap |
| `MQTT_WS_PATH` | `/` | Q8, configurable |
| `MQTT_KEEPALIVE_SECONDS` | `30` | tunable |
| `DEVICE_ID` | `spb-001` | MVP satu box |
| `OTP_TTL_SECONDS` | `300` | configurable |
| `OTP_MAX_ATTEMPTS` | `5` | configurable |
| `OTP_LOCKOUT_SECONDS` | `60` | configurable |
| `UNLOCK_WINDOW_SEC` | `20` | wajib uji hardware |
| `FINISH_KEY` | `A` | B/C/D no-op |
| `MIN_PACKAGE_WEIGHT_G` | `20` | tunable |
| `WEIGHT_STABLE_MS` | `2000` | tunable |
| `SCALE_CAPACITY_G` | `20000` | load cell 20 kg (Q5) |
| `HX711_CALIBRATION_FACTOR` | `100.085` | Validasi bench HX711_ADC, diubah via dashboard (ADR-017) |
| `DOOR_DEBOUNCE_MS` | `75` | tidak aktif tanpa reed |
| `DOOR_STATE_SOURCE` | `SOLENOID_INFERRED` | Q15=C, bukan sensor |
| `Q15_RISK_ACCEPTED` | `false` di schema; `true` di `.env.example` | waiver ditandatangani 20 Des 2026 |
| `RELAY_TRIGGER_MODE` | `ACTIVE_LOW` | Q2, configurable high/low |
| `SOLENOID_POWER_MODE` | `POWER_TO_UNLOCK` | Q2 |
| `FLYBACK_INSTALLED` | `true` di `.env.example`; `false` di schema | wajib `true` sebelum Phase 4; firmware `SMARTBOX_FLYBACK_INSTALLED=1` |
| `COURIER_OTP_ENABLED` | `true` | Q7 |
| `CALIBRATION_VIA_DASHBOARD` | `true` | Q12 |
| `LCD` | 16x2 I2C | hardware MVP |
| `TLS` | verify aktif, `setInsecure` dilarang | Q13 |

Semua nilai sensitif di `.env.example` memakai `CHANGE_ME`. Salin ke `.env` lokal dan isi di server; **jangan commit `.env`**.

---

## 6. Status keputusan owner

- Q1–Q15 sudah dijawab dan tercatat di [`docs/planning/open-questions.md`](docs/planning/open-questions.md).
- Q14: nomor WhatsApp kurir diinput owner di form Create OTP (opsional, E.164); fallback OTP tetap dashboard.
- Q15=C: solenoid dipakai sebagai indikator, bukan `DoorState`. `CompletionSource.SOLENOID_INFERRED` hanya aktif setelah waiver.
- Waiver Q15=C sudah ditandatangani 20 Desember 2026: [`docs/planning/04-risk-acceptance-door-state.md`](docs/planning/04-risk-acceptance-door-state.md). AC-03/AC-05/AC-09 tetap **waived dengan risiko**, bukan lolos penuh.
- Git remote: `https://github.com/Hiddev666/MQTT-Broker-IoT-Project.git` (AD-020).

---

## 7. Catatan implementasi

Phase 3 memakai repository in-memory untuk test otomatis dan repository Prisma/Postgres untuk deployment. Aktuator tetap mock; `doorState` selalu `UNKNOWN`, `lockVerified=false`, dan `actuatorInferredDoorState` hanya advisory. Completion `SOLENOID_INFERRED` baru diproses bila `Q15_RISK_ACCEPTED=true`; default fail-safe `false`. File `.env` nyata, kredensial asli, dan hardware solenoid tidak pernah masuk repository. Perubahan kontrak setelah ini wajib melalui ADR baru dan migrasi yang terdokumentasi.

