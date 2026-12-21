# Phase 3 — Backend + Database

| Metadata | Value |
|---|---|
| Fokus | Prisma, auth owner, device registry, OTP, MQTT worker, idempotent handlers |
| Gate masuk | Phase 0 kontrak; Phase 1 broker; Phase 2 firmware connect/subscribe |
| Gate keluar | OTP dashboard → device → backend → device lolos dengan **mock actuator** |
| Status | **Diimplementasikan 2026-12-21 (kode + automated tests lokal); runtime Docker/WSS fisik masih pending** |
| Requirement | PRD §11, §15, §16, §17, §20, §25.1/25.2/25.3, AC-01/02/07/08, NFR-03/05/06/09/10/11; ADR-007, 016, 017 |

---

## 1. Tujuan

Membangun sumber kebenaran transaksi di backend. Fase ini membuktikan validasi OTP, state transition, dan idempotensi bekerja tanpa risiko membuka kunci fisik. Aktuator masih mock/dummy supaya kesalahan logika tidak berdampak mechanical.

---

## 2. Ruang lingkup

### Termasuk

- `apps/api`: Express + TypeScript + ESM + Zod + Helmet + CORS + rate limit + cookie session.
- `apps/mqtt-worker`: MQTT.js client internal, consumer event, publisher command via outbox.
- `prisma/schema.prisma` + migration awal untuk `User`, `Device`, `Delivery`, `DeviceEvent`, `Notification`, `AuditLog`.
- Seed owner dan device `spb-001` (dummy).
- Endpoint auth + deliveries + devices + notification dasar sesuai PRD §15, termasuk `courierWhatsappNumber` (Q14 terjawab), calibration (Q12/ADR-017), dan `manual-complete` sebagai fallback owner.
- Notifikasi dengan `NotificationPurpose`: `OTP_COURIER` dan `DELIVERY_RECEIVED`; outbox OTP kurir berisi ciphertext, bukan plaintext.
- OTP: CSPRNG 6 digit, HMAC, TTL, max attempts, cooldown, single-use, atomic validation.
- State machine backend + valid transition guard.
- Idempotensi `messageId`, `requestId`, `commandId`.
- Outbox command + retry dengan expiry.
- Structured logging tanpa OTP/secret.
- Health/readiness endpoint: API, DB, broker connectivity.
- Unit + integration + MQTT test.

### Tidak termasuk

- Alur solenoid nyata (mock actuator).
- Finish/lock fisik penuh (Phase 4).
- Dashboard UI (Phase 5) — cukup API/Supertest dulu.
- WhatsApp worker (Phase 6) — schema Notification sudah disiapkan, pengiriman belum.

---

## 3. Urutan kerja rencana

### WP3.1 — Prisma schema & migration

1. Buat model sesuai PRD §16 dan `02-contracts-invariants.md` §7.
2. Enum `DeliveryStatus`, `DoorState`, `ActuatorInferredDoorState`, `ScaleState`, `ActuatorCommandState`, `NotificationStatus`, `NotificationPurpose`, `CompletionSource` (`SOLENOID_INFERRED`), `AuditAction`, `BaileysStatus`.
3. Unique constraint:
   - `User.email`
   - `Device.deviceCode`
   - `DeviceEvent.messageId`
   - `Notification(deliveryId, purpose)` — dua purpose per delivery (ADR-016)
4. Field `Delivery.completionSource`, `Delivery.actuatorInferredDoorStateAtCompletion`, `Delivery.courierWhatsappNumber` nullable, config `HX711_CALIBRATION_FACTOR=101.785`, `SCALE_CAPACITY_G=20000`, `DOOR_STATE_SOURCE=SOLENOID_INFERRED`, `Q15_RISK_ACCEPTED=false`.
5. Index `(deviceId, status)`, `(createdAt)`, `(otpExpiresAt)`.
6. Partial/transactional guard: satu transaksi aktif per device.
7. Migration awal + seed dummy.

**Output:** schema dapat di-migrate berulang dengan aman.

### WP3.1a — Catatan nomor dan keamanan outbox

- Sumber nomor kurir Q14 terjawab: input owner di form Create OTP, opsional, E.164; fallback OTP tetap tampil di dashboard.
- `OTP_COURIER` tidak menyimpan plaintext OTP: simpan ciphertext dengan secret/TTL terpisah; plaintext hanya di memory saat generate/kirim.
- Audit menyimpan actor, `deliveryId`, purpose, dan status — bukan OTP atau nomor penuh.

### WP3.2 — Auth & API shell

1. Endpoint login/logout/me.
2. Password hash Argon2id/bcrypt parameter kuat.
3. Session cookie `HttpOnly`, `Secure`, `SameSite`; CSRF protection.
4. Zod untuk body/query/params.
5. Helmet, CORS allowlist, rate limit.
6. Format response sukses/error konsisten.
7. Audit log login/logout.

**Output:** ownership/access control test lolos.

### WP3.3 — Create delivery & OTP

Transaksi DB atomik:

1. Cek device aktif & tidak ada transaksi aktif bertentangan.
2. Batalkan OTP lama berstatus `OTP_ISSUED` bila ada.
3. Buat `Delivery` UUID dengan status `OTP_ISSUED`.
4. Generate OTP 6 digit via `crypto.randomInt`/CSPRNG; leading zero valid.
5. Simpan HMAC (`OTP_HMAC_SECRET`) — bukan plaintext.
6. Set `expiresAt` dari `OTP_TTL_SECONDS`.
7. Jika `courierWhatsappNumber` diisi (Q14), buat `Notification` `OTP_COURIER` `PENDING` dalam transaksi yang sama dengan payload OTP **terenkripsi**.
8. Return plaintext **hanya** di response create.

Invariant: history/detail tidak pernah mengembalikan OTP; audit log, `DeviceEvent`, dan payload `OTP_COURIER` tidak menyimpan plaintext.

**Output:** AC-01 terpenuhi di level API.

### WP3.4 — MQTT worker event handlers

Consumer:

- `otp.verify.request`
- `access.ack`
- `door.state`
- `scale.reading`
- `delivery.finish.request` (diterima tapi belum diproses penuh di Phase 3? Rencana: schema + idempotent store dulu; state lanjutan di Phase 4)
- `delivery.completed` (schema + dedup dasar; state final di Phase 4)
- `device.health`
- `sync/request`
- `maintenance/calibration-result` (ADR-017)
- `events/actuator/inferred-state` (Q15=C/ADR-021; `events/door/state` tetap diterima sebagai `UNKNOWN`)

Rules:

- validasi schema dulu, baru state;
- `messageId` unique → duplicate no-op;
- `requestId` idempotency key;
- sanitasi payload sebelum simpan `DeviceEvent`;
- unknown schema → dead-letter/log tanpa state change.

**Output:** duplicate event tidak menggandakan record/state.

### WP3.5 — Validasi OTP atomik & command outbox

Validasi berurutan sesuai PRD §11.2:

1. device terdaftar & aktif;
2. transaksi aktif ada;
3. `transactionId` cocok;
4. belum expired;
5. belum used;
6. attempt < max;
7. HMAC timing-safe cocok;
8. state mengizinkan akses;
9. tidak ada transaksi aktif lain.

Jika valid:

- `otpUsedAt`, `accessGrantedAt`, status `ACCESS_GRANTED` dalam satu transaksi;
- buat command `UNLOCK` dengan `commandId`, `expiresAt` pendek, `transactionId`;
- tulis command outbox; worker publish QoS 1 non-retained.

Jika invalid:

- increment `otpAttemptCount` atomik;
- `LOCKED_OUT` saat batas terlampaui;
- publish `access.reject` reason enum + `remainingAttempts`;
- pesan device umum, tanpa partial info.

**Output:** AC-02 dengan actuator mock.

### WP3.6 — Sync & observability

1. `sync/request` menghasilkan `sync/response` berisi status transaksi terbaru yang diizinkan.
2. Health endpoint: `/healthz` (liveness) dan `/readyz` (DB + broker readiness).
3. Log structured: service, severity, messageId, deviceId, transactionId, error code.
4. Metric sederhana: pending command outbox, failed publish count.

**Output:** reload/reconnect dapat diverifikasi di Phase 4.

### WP3.7 — Kalibrasi dashboard & manual completion bersyarat

1. Endpoint `POST /devices/:id/calibration/tare` dan `/factor` hanya owner; command dengan `commandId`, `requestId`, `expiresAt`; audit actor.
2. Tolak kalibrasi saat ada transaksi aktif atau `scaleState != READY`.
3. `POST /deliveries/:id/manual-complete` tetap disediakan sebagai fallback owner-only dengan checkbox konfirmasi, `completionSource = MANUAL_ADMIN`, `doorStateAtCompletion = UNKNOWN`, `lockVerified = false`.
4. Q15=C menambah jalur completion `SOLENOID_INFERRED` yang hanya aktif jika `Q15_RISK_ACCEPTED=true`; sebelum itu completion otomatis diblokir.

**Output:** perubahan kalibrasi/completion dapat diaudit dan tidak bisa dipicu kurir.

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
apps/api/package.json
apps/api/src/server.ts
apps/api/src/config/index.ts
apps/api/src/modules/auth/
apps/api/src/modules/deliveries/
apps/api/src/modules/devices/
apps/api/src/modules/notifications/
apps/api/src/modules/dashboard/
apps/api/src/middleware/
apps/mqtt-worker/package.json
apps/mqtt-worker/src/main.ts
apps/mqtt-worker/src/consumers/
apps/mqtt-worker/src/handlers/
apps/mqtt-worker/src/publishers/
apps/mqtt-worker/src/outbox/
prisma/schema.prisma
prisma/migrations/
prisma/seed.ts
docker-compose.yml          (diperbarui: api, mqtt-worker, postgres)
.env.example                (diperbarui)
```

---

## 5. Verifikasi & test

### Unit

- OTP 6 digit + leading zero.
- HMAC tidak plaintext; timing-safe compare.
- Expiry, single-use, max attempts, lockout.
- OTP terikat device/transaction.
- State transition valid/invalid; terminal tidak mundur.
- Idempotent event processing.
- Notification `OTP_COURIER` dibuat sekali per delivery/purpose saat create; payload terenkripsi.
- Notification `DELIVERY_RECEIVED` enqueue sekali saat completion nanti.
- Log redaction OTP, termasuk tidak ada OTP di log worker/audit.
- Calibration command ditolak saat transaksi aktif.

### Integration API (Supertest)

- Login valid/invalid; rate limit.
- Create OTP device ready vs busy.
- Cancel OTP sebelum/sesudah akses.
- History/detail tanpa OTP.
- Create dengan/without `courierWhatsappNumber`; validasi E.164.
- Calibration command owner-only + audit.
- Manual-complete sebagai fallback owner; completion `SOLENOID_INFERRED` ditolak sebelum waiver.
- Ownership/access control.
- Format error/status code.

### MQTT integration

- Device credential benar/salah.
- Anonymous ditolak (ulang Phase 1).
- ACL cross-device ditolak.
- OTP request → grant/reject sesuai kasus.
- Duplicate request → satu state change.
- Stale command → firmware mock menolak.
- Tidak ada retained unlock command.
- Worker reconnect setelah broker restart.

---

## 6. Definition of Done / gate keluar

- [ ] Migration & seed bisa dijalankan dari README.
- [ ] Semua endpoint Phase 3 lolos integration test.
- [ ] OTP tidak pernah plaintext di DB/log/history/outbox; `OTP_COURIER` tersimpan sebagai ciphertext.
- [ ] Unique `(deliveryId, purpose)` berlaku untuk dua notifikasi per delivery.
- [ ] `SOLENOID_INFERRED` ditolak sebelum `Q15_RISK_ACCEPTED=true`; `doorState` tetap `UNKNOWN`.
- [ ] Validasi OTP atomik dan idempotent.
- [ ] Command unlock terkirim ke firmware mock dengan expiry & binding.
- [ ] Duplicate event/request tidak menggandakan Delivery/Notification.
- [ ] Health endpoint melaporkan DB & broker readiness.
- [ ] **Solenoid masih mock**; tidak ada aksi fisik dari alur ini.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Race condition OTP/attempt | DB transaction + row lock/optimistic concurrency |
| OTP bocor di log | Redaction + deny-list + test |
| Outbox publish gagal | Retry dengan expiry; state tidak berubah jika command sudah stale |
| State terminal tertimpa event lama | Transition guard + terminal check |
| Device busy ambiguity | Satu active transaction guard per device |
| Nomor kurir salah (Q14) | Validasi E.164 + konfirmasi UI + fallback OTP di dashboard |
| OTP kurir plaintext di outbox | Ciphertext + TTL + secret terpisah + redaction test |
| Kalibrasi saat paket ada | Tolak saat transaksi aktif; audit + expiry command |

---

## 8. Rollback

Jalankan migration rollback ke versi sebelumnya, hentikan api/worker, kembalikan seed dummy. Data uji bisa dihapus karena belum ada transaksi fisik nyata.
