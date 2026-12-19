# Kontrak & Invariant Lintas Komponen — Rencana (Update Q1–Q13)

> Dokumen ini adalah spesifikasi rencana. Implementasi schema nyata dibuat di `packages/contracts` pada Phase 0. Tidak ada kode aplikasi yang dibuat saat planning.
> Update 18 Des 2026 memasukkan jawaban owner Q1–Q15. Q15=C dipilih dengan guardrail dan waiver risiko tertulis.

---

## 1. Envelope MQTT (schemaVersion 1)

Semua payload JSON minimal:

```json
{
  "schemaVersion": 1,
  "messageId": "uuid-v4",
  "deviceId": "spb-001",
  "transactionId": "uuid-or-null",
  "sentAt": "2026-12-18T05:00:00.000Z",
  "type": "event.type",
  "data": {}
}
```

Invariant:

- `messageId` unik per pesan baru → idempotensi `DeviceEvent.messageId`.
- `transactionId` wajib untuk event terkait transaksi; `null` hanya untuk health/status umum.
- `sentAt` UTC ISO-8601; `receivedAt` selalu memakai jam server.
- `schemaVersion` tidak dikenal → tolak / dead-letter, **jangan** mengubah state.
- Runtime validation wajib (Zod), tidak hanya TypeScript type.

---

## 2. Topic, QoS, retained

Prefix: `smartbox/v1/{deviceId}/`.

| Topic | Arah | QoS | Retained | Catatan |
|---|---|---:|---|---|
| `events/otp/verify-request` | ESP32 → worker | 1 | Tidak | `data.otpCode` plaintext; dilarang di log |
| `commands/access/grant` | Backend → ESP32 | 1 | Tidak | `commandId`, `expiresAt`, `action=UNLOCK` |
| `commands/access/reject` | Backend → ESP32 | 1 | Tidak | reason enum; `remainingAttempts` |
| `events/access/ack` | ESP32 → worker | 1 | Tidak | ACK command |
| `events/door/state` | ESP32 → worker | 1 | Tidak | Nonaktif tanpa reed; `doorState=UNKNOWN` |
| `events/actuator/inferred-state` | ESP32 → worker | 1 | Tidak | **Q15=C**: `actuatorInferredDoorState`, bukan `DoorState` |
| `events/scale/reading` | ESP32 → worker | 0/1 | Tidak | `rawValue` opsional |
| `events/delivery/finish-request` | ESP32 → worker | 1 | Tidak | `requestId`, weight/stability |
| `commands/delivery/finish-result` | Backend → ESP32 | 1 | Tidak | accept/reject finish |
| `events/delivery/completed` | ESP32 → worker | 1 | Tidak | final event; idempotent |
| `events/device/health` | ESP32 → worker | 0/1 | Tidak | RSSI, uptime, sensor state |
| `commands/sync/request` | ESP32 → worker | 1 | Tidak | **Pengecualian nama**: device → worker |
| `commands/sync/response` | Backend → ESP32 | 1 | Tidak | hasil sinkronisasi |
| `commands/maintenance/calibration` | Backend → ESP32 | 1 | Tidak | **Tambahan ADR-017**: tare/calibration via dashboard |
| `events/maintenance/calibration-result` | ESP32 → worker | 1 | Tidak | **Tambahan ADR-017**: hasil tare/calibration |
| `status` | ESP32/LWT → backend | 1 | **Ya** | online/offline terakhir saja |

Path WebSocket publik: `MQTT_WS_PATH=/` (default), dapat diubah via environment/tunnel/firmware (Q8). Command unlock/lock **tidak boleh retained**.

---

## 3. Enum yang akan distandardisasi

| Grup | Nilai |
|---|---|
| `DoorState` | `OPEN`, `CLOSED`, `UNKNOWN` (tanpa reed selalu `UNKNOWN`) |
| `ActuatorInferredDoorState` | `INFERRED_OPEN`, `INFERRED_CLOSED`, `UNKNOWN` — **Q15=C, bukan `DoorState`** |
| `ScaleState` | `READY`, `UNSTABLE`, `FAULT`, `OVERLOAD`, `UNKNOWN` |
| `ActuatorCommandState` | `UNLOCK_COMMAND_APPLIED`, `LOCK_COMMAND_APPLIED`, `UNKNOWN`, `FAULT` |
| `LockVerification` | `VERIFIED`, `UNVERIFIED` (`lockVerified` boolean di payload) |
| `AccessRejectReason` | `INVALID_OTP`, `EXPIRED_OTP`, `OTP_ALREADY_USED`, `OTP_LOCKED_OUT`, `NO_ACTIVE_TRANSACTION`, `DEVICE_NOT_READY`, `TRANSACTION_MISMATCH`, `INTERNAL_ERROR` |
| `DeliveryStatus` | `OTP_ISSUED`, `ACCESS_GRANTED`, `DOOR_OPEN`, `FINISH_REQUESTED`, `WAITING_DOOR_CLOSE`, `LOCKING`, `COMPLETED`, `EXPIRED`, `CANCELLED`, `LOCKED_OUT`, `ACCESS_TIMEOUT`, `LOCK_FAILED`, `FAILED` |
| `NotificationPurpose` | `OTP_COURIER`, `DELIVERY_RECEIVED` |
| `NotificationStatus` | `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `RETRY` |
| `CompletionSource` | `DEVICE_EVENT`, `MANUAL_ADMIN`, `SOLENOID_INFERRED` (Q15=C, setelah waiver) |
| `BaileysStatus` | `CONNECTED`, `DISCONNECTED`, `PAIRING_REQUIRED`, `RECONNECTING` |
| `DeviceState` | `BOOT_SAFE`, `CONNECTING`, `IDLE_LOCKED`, `OFFLINE_LOCKED`, `OTP_INPUT`, `OTP_VERIFYING`, `UNLOCKING`, `WAITING_DOOR_OPEN`, `PACKAGE_LOADING`, `FINISH_CHECK`, `WAITING_DOOR_CLOSE`, `LOCKING`, `COMPLETED`, `RECOVERY_REQUIRED`, `MAINTENANCE` |

### Aturan status pintu tanpa reed (Q3/Q4/Q15=C)

- Solenoid **tidak boleh** dipetakan ke `DoorState`.
- Tanpa reed: `doorState = UNKNOWN` secara default.
- `lockActuatorState` mencatat perintah/aktuator.
- Q15=C: `actuatorInferredDoorState` membawa status perkiraan (`INFERRED_OPEN`/`INFERRED_CLOSED`); ini bukan bukti sensor.
- `lockVerified = false` karena tidak ada microswitch.
- Completion dari inferensi wajib memakai `CompletionSource.SOLENOID_INFERRED` dan hanya setelah waiver di `04-risk-acceptance-door-state.md`.
- UI/WA wajib memakai frase **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**.
- Lihat `03-critical-deviation-door-state.md` dan ADR-021.

### Completion

- `CompletionSource.DEVICE_EVENT` hanya jika `events/door/state` benar-benar tersedia dan `CLOSED` stabil (Opsi A).
- `CompletionSource.MANUAL_ADMIN` tetap tersedia sebagai fallback recovery owner.
- `CompletionSource.SOLENOID_INFERRED` untuk Q15=C setelah waiver; `doorState` tetap `UNKNOWN`, `lockVerified=false`.
- `Delivery.status` tetap terminal di `COMPLETED` (Q11/AD-007).

---

## 4. Aturan transisi state backend

Transisi sesuai PRD §7.1. Invariant tambahan:

1. Transisi terminal tidak boleh mundur.
2. Event duplikat dengan `messageId` sama → no-op.
3. Event out-of-order → evaluasi aturan transisi + row lock/optimistic concurrency.
4. State fisik delivery tidak berubah karena WhatsApp gagal.
5. Expiry OTP/command dievaluasi dengan jam server, bukan `sentAt`.
6. `COMPLETED` hanya boleh ditulis jika `CompletionSource` valid dan sesuai keputusan Q15.
7. Manual admin completion tidak boleh muncul sebagai `DEVICE_EVENT`.
8. `SOLENOID_INFERRED` tidak boleh ditulis sebelum waiver Q15=C ditandatangani, dan tidak boleh menaikkan `lockVerified`.

---

## 5. Aturan command

Sebelum ESP32 mengeksekusi command, semua harus benar:

- topic sesuai `deviceId` sendiri;
- `transactionId` cocok untuk command transaksi; untuk calibration boleh `null` tetapi wajib `requestId` owner;
- `commandId` belum diproses;
- `action` termasuk enum dikenal (`UNLOCK`, `TARE`, `SET_CALIBRATION_FACTOR`);
- `expiresAt` masih berlaku;
- state firmware & sensor mengizinkan;
- koneksi broker terautentikasi.

Calibration command tambahan (ADR-017):

- hanya dari endpoint owner;
- firmware menolak calibration saat transaksi aktif atau `scaleState != READY`;
- hasil dikirim ke `events/maintenance/calibration-result`;
- audit log menyimpan actor, bukan OTP/secret.

---

## 6. REST API ringkas (update Q7/Q12)

Prefix `/api/v1`.

| Method | Endpoint | Catatan |
|---|---|---|
| POST | `/auth/login` | Public + rate limit |
| POST | `/auth/logout` | Owner |
| GET | `/auth/me` | Owner |
| GET | `/dashboard/summary` | Owner |
| POST | `/deliveries` | 201; OTP plaintext hanya di response; field opsional `courierWhatsappNumber` (Q14) |
| GET | `/deliveries` | Pagination/filter; tanpa OTP |
| GET | `/deliveries/:id` | Detail; tanpa OTP |
| POST | `/deliveries/:id/cancel` | Hanya sebelum akses diberikan |
| POST | `/deliveries/:id/manual-complete` | Fallback recovery owner-only; audit; tetap tersedia meski Q15=C dipilih |
| GET | `/devices`, `/devices/:id` | Owner; termasuk `actuatorInferredDoorState` (Q15=C) dengan label "perkiraan" |
| POST | `/devices/:id/calibration/tare` | ADR-017; owner-only; command expiry |
| POST | `/devices/:id/calibration/factor` | ADR-017; nilai awal `101.785` |
| GET | `/notifications?purpose=` | Filter `OTP_COURIER` / `DELIVERY_RECEIVED` |
| POST | `/notifications/:id/retry` | Owner + rate limit |

Dilarang: endpoint `unlock` langsung.

Request create delivery (rencana):

```json
{
  "deviceId": "spb-001",
  "courierWhatsappNumber": "628xxxxxxxxxx"
}
```

Field `courierWhatsappNumber` opsional; jika kosong, OTP hanya tampil di dashboard. Validasi E.164.

Format umum:

```json
{ "data": {}, "meta": {} }
```

```json
{ "error": { "code": "DEVICE_BUSY", "message": "...", "details": {} } }
```

---

## 7. Model data — constraint yang wajib dipertahankan

| Entitas | Constraint kunci |
|---|---|
| `User` | `email` unique; password hash kuat |
| `Device` | `deviceCode` unique (`spb-001`); enums sensor/actuator; tanpa MQTT password plaintext |
| `Delivery` | UUID PK; index `(deviceId, status)`, `(createdAt)`, `(otpExpiresAt)`; satu transaksi aktif per device; `otpHash` HMAC; `courierWhatsappNumber` nullable; `completionSource`; `actuatorInferredDoorStateAtCompletion` (Q15=C) |
| `DeviceEvent` | `messageId` unique; `payloadSanitized` tanpa `otpCode` |
| `Notification` | Unique `(deliveryId, purpose)` — **diubah dari unique `deliveryId`** karena ada 2 purpose (ADR-016); `recipient`, `status`, retry |
| `AuditLog` | Aksi sensitif login, OTP, cancel, calibration, pairing, retry, manual complete — tanpa OTP/password |

Transaksi DB atomik wajib untuk:

1. create delivery + invalidate OTP lama + buat notification `OTP_COURIER` bila nomor ada;
2. validasi OTP + attempt/consumption + state change;
3. completion event + delivery update + notification `DELIVERY_RECEIVED`;
4. manual admin completion + audit + notification.

---

## 8. Keamanan data & logging

Dilarang di log, DB event mentah, error tracking, dashboard:

- OTP plaintext / `otpCode` / partial match — termasuk OTP yang dikirim ke WhatsApp kurir;
- password, HMAC secret, session cookie;
- MQTT username/password;
- WhatsApp auth state/session;
- private key;
- nomor kurir di log bebas (boleh di audit sebagai hash/masked bila diperlukan).

Khusus `OTP_COURIER`: plaintext OTP hanya boleh ada di memory proses saat generate dan saat pengiriman. Outbox wajib menyimpan ciphertext dengan secret/TTL terpisah; setelah `SENT` atau gagal akhir, payload terenkripsi dihapus sesuai retention. Plaintext tidak pernah ditulis ke `DeviceEvent`, `AuditLog`, log worker, atau response selain response create OTP ke owner.

Log minimal: timestamp UTC, service, severity, `messageId`/correlation id, `deviceId`, `transactionId`, error code stabil, ringkasan tanpa secret.

Sanitizer:

- allow-list field per event type;
- deny-list `otp|password|secret|token|cookie|authorization|courierWhatsappNumber`;
- unit test "no OTP in logs/events/notifications audit".

---

## 9. Konektivitas & recovery

- Keepalive 30 detik; backoff 1–2 detik → maks 30–60 detik + jitter.
- WS connected ≠ MQTT CONNECT/SUBSCRIBE sukses; semua tahap dilacak.
- Reconnect → status + telemetry + `sync/request`; tunggu `sync/response`.
- Command lama ditolak; tidak ada replay retained unlock.
- TLS verify aktif; `setInsecure` dilarang (Q13 default).
- Arduino WROOM-32: spike library WSS Phase 2; fallback via ADR baru.

---

## 10. Config baseline

| Nama | Default | Status |
|---|---|---|
| `OTP_TTL_SECONDS` | 300 | configurable |
| `OTP_MAX_ATTEMPTS` | 5 | configurable |
| `OTP_LOCKOUT_SECONDS` | 60 | configurable |
| `UNLOCK_WINDOW_SEC` | 20 | wajib uji hardware |
| `FINISH_KEY` | `A` | configurable; B/C/D no-op |
| `MIN_PACKAGE_WEIGHT_G` | 20 | tunable |
| `WEIGHT_STABLE_MS` | 2000 | tunable |
| `SCALE_CAPACITY_G` | 20000 | Q5 (20 kg) |
| `HX711_CALIBRATION_FACTOR` | 101.785 | Q5, dashboard-changeable via ADR-017 |
| `DOOR_DEBOUNCE_MS` | 50–100 | tidak aktif tanpa reed |
| `DOOR_STATE_SOURCE` | `SOLENOID_INFERRED` | Q15=C; bukan sensor |
| `Q15_RISK_ACCEPTED` | `false` di schema; `true` di `.env.example` setelah waiver 20 Des 2026 | waiver aktif; wajib `true` sebelum Phase 4 |
| `MQTT_KEEPALIVE_SECONDS` | 30 | tunable |
| `MQTT_WS_PATH` | `/` | Q8, configurable |
| `PUBLIC_MQTT_HOST` | `mqtt.wahidaziz.space` | Q8 |
| `PUBLIC_APP_HOST` | `smartbox.wahidaziz.space` | Q8 |
| `COURIER_OTP_ENABLED` | true | Q7 |
| `CALIBRATION_VIA_DASHBOARD` | true | Q12 |
| `RELAY_TRIGGER_MODE` | `ACTIVE_LOW` | Q2, configurable high/low |
| `SOLENOID_POWER_MODE` | `POWER_TO_UNLOCK` | Q2 |
| `FLYBACK_INSTALLED` | false → **wajib true sebelum Phase 4** | Q2 |

Semua nilai sensitif memakai placeholder `CHANGE_ME`. Tidak ada secret, OTP, atau session di repository.

---

## 11. Catatan non-ASCII

Beberapa kata dalam dokumen planning mungkin masih memakai tanda baca Unicode; tidak memengaruhi kontrak. Versi final implementation wajib memakai ASCII untuk nama field/enum.
