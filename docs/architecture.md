# Arsitektur Ringkas — Smart Package Box

| Metadata | Value |
|---|---|
| Status | Phase 0 selesai; Phase 1 broker/tunnel **siap deploy** — uji internal lolos, WSS publik menunggu `TUNNEL_TOKEN` + route Cloudflare |
| Sumber kebenaran | `docs/PRD.md` |
| Kontrak bersama | `packages/contracts` |

---

## 1. Komponen

| Komponen | Fase | Tanggung jawab |
|---|---|---|
| ESP32 WROOM-32 (Arduino) | 2/4 | Keypad, LCD 16x2 I2C, HX711, relay/solenoid, FSM lokal, MQTT WSS client |
| Mosquitto | 1 | Broker internal TCP + WSS listener, username/password, ACL per device |
| Cloudflare Tunnel | 1 | Publikasi WSS `mqtt.wahidaziz.space:443/` tanpa membuka port publik; path configurable via `MQTT_WS_PATH` |
| MQTT worker | 3 | Terima event, validasi Zod, dedup `messageId`, kirim command non-retained |
| API owner | 3/5 | Auth, OTP, delivery, device, calibration, notification query |
| PostgreSQL + Prisma | 3 | State transaksi, outbox, DeviceEvent sanitized, AuditLog |
| Notification worker | 6 | Baileys terpinned, konsumsi outbox `OTP_COURIER` + `DELIVERY_RECEIVED` |
| Dashboard owner | 5 | Buat OTP, input nomor kurir, monitoring, kalibrasi; polling/SSE, bukan MQTT langsung |
| `packages/contracts` | 0 | Enum, topic builder, envelope/event/command schema, DTO API, redaction |

---

## 1.1 Topologi jaringan Phase 1

```text
Internet / ESP32 (WSS :443)
        |
        v
Cloudflare Edge --(remote-managed tunnel existing)--> cloudflared (host service)
        |                                                     |
        v                                                     v
   mqtt.wahidaziz.space                             127.0.0.1:9001 (loopback only)
                                                              |
                                                              v
                                                    mosquitto:9001 websockets
                                                    mosquitto:1883 TCP internal
                                                              ^
                                                              |
                                                    worker/API internal (Phase 3)
```

- `1883` tidak dipublikasikan. `9001` di-bind hanya ke `127.0.0.1` (bukan `0.0.0.0`) agar host `cloudflared` bisa menjangkau WebSocket Mosquitto tanpa mengekspos port ke LAN/internet.
- Default homelab memakai **tunnel Cloudflare existing** dengan connector `cloudflared` di host. Route publik: `mqtt.wahidaziz.space` -> `http://127.0.0.1:9001`, path `/`.
- Risiko mode tunnel bersama: jangan ada connector duplikat/asing pada tunnel yang sama; connector ganda bisa menyebabkan 502 intermiten. Pastikan hanya connector tepercaya yang aktif.
- `allow_anonymous false`, password unik per principal, dan ACL per device wajib.
- `commands/sync/request` adalah pengecualian device → backend pada prefix `commands/#`.
- Persistence dimatikan agar tidak ada command stale/retained setelah restart.

---

## 2. Alur data utama

```text
Owner (dashboard)
  -> API: POST /deliveries { deviceId, courierWhatsappNumber? }
  -> DB transaksi: Delivery OTP_ISSUED + OTP hash + outbox OTP_COURIER
  -> Notification worker: OTP dikirim (ciphertext di outbox, plaintext hanya di memory)
  -> Kurir input OTP di keypad ESP32
  -> ESP32 -> MQTT event otp.verify-request (QoS 1, non-retained)
  -> MQTT worker -> backend: validasi HMAC, attempt, expiry, state transition
  -> Backend -> MQTT command access.grant / access.reject (QoS 1, non-retained, commandId, expiresAt)
  -> ESP32: ACK -> unlock window -> baca berat stabil -> finish request
  -> Backend: validasi requestId + berat + inferensi solenoid -> Delivery COMPLETED
  -> Outbox DELIVERY_RECEIVED -> WA worker -> kurir
```

Semua payload terverifikasi dengan Zod di `packages/contracts`. `schemaVersion` hanya `1`; versi lain ditolak/dead-letter tanpa mengubah state.

---

## 3. Model status pintu (Q15=C)

- Tidak ada reed switch dan tidak ada sensor bolt pada MVP.
- `doorState` tetap `UNKNOWN` di payload, DB, API, dan UI.
- `actuatorInferredDoorState` (`INFERRED_OPEN`/`INFERRED_CLOSED`/`UNKNOWN`) adalah **indikasi**, bukan bukti sensor.
- `lockActuatorState` mencatat perintah yang dijalankan; `lockVerified` selalu `false`.
- Completion memakai `CompletionSource.SOLENOID_INFERRED` setelah waiver; `MANUAL_ADMIN` fallback owner; `DEVICE_EVENT` hanya setelah migrasi reed.
- Teks wajib: **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.

---

## 4. Topic dan idempotensi

Prefix: `smartbox/v1/{deviceId}/`.

- Event device → backend: `events/otp/verify-request`, `events/access/ack`, `events/door/state`, `events/actuator/inferred-state`, `events/scale/reading`, `events/delivery/finish-request`, `events/delivery/completed`, `events/device/health`, `commands/sync/request`, `events/maintenance/calibration-result`.
- Command backend → device: `commands/access/grant`, `commands/access/reject`, `commands/delivery/finish-result`, `commands/sync/response`, `commands/maintenance/calibration`.
- Hanya `status` yang retained. Semua command non-retained dan memiliki `expiresAt`.
- `messageId`, `requestId`, dan `commandId` mencegah replay/dedup. Cache firmware dibatasi.

Detail kontrak ada di [`docs/planning/02-contracts-invariants.md`](planning/02-contracts-invariants.md).

---

## 5. Keputusan arsitektur terkait

| ADR | Keputusan |
|---|---|
| AD-001/015/020 | Monorepo `apps/*` + `packages/contracts`, ESM, nama `smart-package-box`, git remote disetujui |
| AD-002 | `contracts` satu-satunya sumber enum/topic/schema/DTO |
| AD-003 | Backend-authoritative access; ESP32 tidak unlock lokal |
| AD-004/005 | Outbox + idempotensi `messageId`/`requestId`/`commandId` |
| AD-006 | Retained hanya availability/status |
| AD-007 | WA status tidak mengubah `Delivery.status`; `COMPLETED` terminal |
| AD-009 | WSS via Cloudflare Tunnel, host tetap, path configurable |
| AD-010 | Baileys pin exact, minimal `7.2.2`, evaluasi `7.2.3`, tidak `master` |
| AD-011 | Reconnect/restart wajib sync; tidak auto-unlock/auto-tare |
| AD-012/013 | Polling/SSE MVP; TLS verify, `setInsecure` dilarang |
| AD-016/017 | OTP courier terpisah; tare/kalibrasi via dashboard |
| AD-018/014 | Power-to-unlock, relay configurable, flyback/TVS wajib |
| AD-019/021 | Q15=C diterima dengan risiko; solenoid bukan `DoorState` |

Daftar lengkap: [`docs/planning/01-architecture-decisions.md`](planning/01-architecture-decisions.md).
