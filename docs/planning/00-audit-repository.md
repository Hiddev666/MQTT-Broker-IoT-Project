# Audit Repository — Smart Package Box

| Metadata | Value |
|---|---|
| Tanggal audit | 18 Desember 2026 |
| Lokasi | `D:\mqtt-broker` |
| Sumber | Observasi langsung filesystem + `docs/PRD.md` |
| Hasil ringkas | Greenfield scaffold; belum ada implementasi aplikasi/firmware/infrastruktur |

---

## 1. Temuan kondisi aktual

| Item | Kondisi | Implikasi |
|---|---|---|
| `docs/PRD.md` | Ada, 82.149 byte, 1.825 baris, versi 1.0.0 | Menjadi acuan utama. Sudah dibaca lengkap sebelum planning. |
| `package.json` | Ada, 247 byte | Package stub bawaan npm: `name: "mqtt-broker"`, `main: "index.js"`, `type: "commonjs"`, script `test` masih placeholder. |
| `docs/` | Hanya berisi `PRD.md` | Belum ada folder `planning/`, `architecture.md`, `mqtt-contract.md`, dll. |
| `apps/`, `packages/`, `prisma/`, `infra/`, `firmware/` | Tidak ada | Seluruh struktur Phase 0 masih harus dibuat saat implementasi. |
| `docker-compose.yml` | Tidak ada | Phase 1 belum bisa dijalankan. |
| `.env.example`, `.gitignore` | Tidak ada | Risiko credential/commit session WhatsApp perlu ditangani di Phase 0. |
| Lockfile / dependency | Tidak ada | Versi dependency belum dipin; Baileys harus dipin eksplisit di Phase 6. |
| Test | Tidak ada, script `test` masih `exit 1` | Setiap phase wajib menambahkan test sebelum gate keluar. |
| Git | Workspace bukan git repository | Perlu keputusan owner apakah akan `git init` sebelum commit pertama. Tidak dilakukan pada tahap planning. |
| README | Tidak ada | Phase 0 harus menulis README berisi asumsi, cara run, dan daftar konfigurasi. |

---

## 2. Gap terhadap PRD

| Area PRD | Gap saat ini | Phase penutup gap |
|---|---|---|
| §8.3 stack TypeScript/ESM | `package.json` masih `commonjs` dan bukan workspace | Phase 0 |
| §8.4 topologi Docker | Belum ada compose/network/volume | Phase 1 |
| §9 MQTT WSS + ACL | Belum ada Mosquitto config, password, ACL | Phase 1 |
| §10 kontrak topic | Belum ada shared schema/topic builder | Phase 0 |
| §14 firmware | Belum ada `firmware/esp32` | Phase 2 |
| §15 REST API | Belum ada `apps/api` | Phase 3 |
| §16 data model | Belum ada Prisma schema/migration | Phase 3 |
| §17 Baileys | Belum ada worker dan volume auth | Phase 6 |
| §18 dashboard | Belum ada `apps/web` | Phase 5 |
| §20 observability | Belum ada logging/health check terstruktur | Phase 1–7 |
| §25 testing | Belum ada test sama sekali | Semua phase |

---

## 3. Temuan penting yang perlu diputuskan

### 3.1 Nama repository vs nama produk

Direktori/workspace bernama `mqtt-broker`, tetapi produk yang dibangun adalah **Smart Package Box**. Rekomendasi:

- Path direktori tidak diubah dulu agar sesi kerja tidak terganggu.
- Metadata `name` pada `package.json` diubah menjadi `smart-package-box` di Phase 0 setelah owner mengonfirmasi.
- Seluruh dokumentasi menggunakan nama produk, bukan `mqtt-broker`, kecuali merujuk path aktual.

Status: **Disetujui owner Q10 (18 Des 2026)**. `package.json.name = smart-package-box` dan remote git `Hiddev666/MQTT-Broker-IoT-Project.git` menjadi WP Phase 0; eksekusi `git init` belum dilakukan saat planning.

### 3.2 CommonJS vs ESM

PRD §0.1.4 mewajibkan TypeScript + ESM untuk aplikasi Node.js. Kondisi aktual `type: "commonjs"` bertentangan. Rekomendasi:

- Root `package.json` menjadi private workspace root dengan `type: "module"` atau menggunakan `"type": "module"` per app package.
- Package aplikasi (`api`, `mqtt-worker`, `notification-worker`, `web`) menggunakan ESM konsisten.
- Tidak ada campuran `require`/`import` tanpa alasan terdokumentasi.

Status: **rencana Phase 0**.

### 3.3 Model status Delivery vs Notification

PRD §7.1 menampilkan transisi `COMPLETED → NOTIFICATION_PENDING → NOTIFIED`, tetapi §7.1 catatan dan §16.5 menyatakan status notifikasi sebaiknya disimpan di entitas `Notification`, bukan mengubah fakta fisik delivery. Rekomendasi:

- `Delivery.status` berhenti di `COMPLETED` sebagai fakta fisik/paket.
- `Notification.status` menyimpan `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `RETRY`.
- Dashboard menampilkan `effectiveStatus` turunan untuk label lama `NOTIFICATION_PENDING`/`NOTIFIED` agar tidak ada dua sumber kebenaran.

Status: **Disetujui owner Q11 (18 Des 2026)**; ADR-007 dikonfirmasi.

### 3.4 Semantics `lockActuatorState` vs `lastLockState`

PRD §10.7 memakai `LOCK_COMMAND_APPLIED`, sementara §16.2 memakai enum `LOCKED | UNLOCKED | UNKNOWN | UNVERIFIED`. Rekomendasi:

- Pisahkan dua konsep:
  - `actuatorCommandState`: `UNLOCK_COMMAND_APPLIED`, `LOCK_COMMAND_APPLIED`, `UNKNOWN`, `FAULT`.
  - `lockVerified`: boolean; `true` hanya jika ada sensor posisi kunci.
- `Device.lastLockState` dipetakan dari status actuator + verifikasi, bukan klaim kunci fisik.

Status: **rencana Phase 0**, dikunci di `02-contracts-invariants.md`.

### 3.5 Topic `sync/request` bukan benar-benar command backend

PRD §10.1 mendefinisikan `commands/sync/request` dipublish ESP32 dan disubscribe worker. Ini pengecualian dari pola umum `commands/* = backend → device`. Rekomendasi: ikuti PRD apa adanya, dokumentasikan sebagai pengecualian kontrak agar ACL dan test tidak keliru.

Status: **diterima sebagai kontrak**, dicatat di `02-contracts-invariants.md`.

### 3.6 Klaim versi Baileys

PRD menyebut rilis `7.2.3` saat dokumen dibuat serta advisory `>=7.1.1, <7.2.2`. Rekomendasi:

- Saat implementasi Phase 6, verifikasi ulang rilis terbaru dan advisory.
- Pin exact version, bukan range `^` dan bukan branch `master`.
- Minimal versi patched `7.2.2`; gunakan `7.2.3` atau rilis stabil terbaru yang sudah diaudit.

Status: **rencana Phase 6**.

### 3.7 Deviasi status pintu tanpa reed switch

Owner menjawab Q3/Q4/Q15=C bahwa reed switch belum dipasang dan solenoid dipakai sebagai indikator. Ini bertentangan dengan prioritas keamanan fisik PRD §0.2, §1.2, §5, dan §12. Keputusan planning dengan guardrail:

- `doorState = UNKNOWN` tanpa reed; solenoid menghasilkan `lockActuatorState` dan `actuatorInferredDoorState`, bukan `DoorState`.
- `lockVerified = false` karena tidak ada sensor posisi bolt.
- Completion memakai `CompletionSource.SOLENOID_INFERRED` hanya setelah waiver tertulis dan `Q15_RISK_ACCEPTED=true`.

Status: **Q15=C dipilih; waiver ditandatangani 20 Des 2026. Phase 4 masih menunggu Phase 0–3 dan gate fisik Phase 2 (flyback/TVS + boot-safe)**. Detail di `03-critical-deviation-door-state.md`, `04-risk-acceptance-door-state.md`, ADR-019, dan ADR-021.

### 3.8 Perubahan scope: OTP kurir & kalibrasi dashboard

- Q7/Q14: OTP juga dikirim ke WhatsApp kurir → purpose `OTP_COURIER` terpisah dari `DELIVERY_RECEIVED` (ADR-016). Sumber nomor: input owner di form Create OTP.
- Q12: tare/kalibrasi via dashboard owner, bukan tombol B/C/D (ADR-017).
- Q5: load cell 20 kg, calibration factor awal `101.785`, sudah terpasang.
- Q6: LCD 16x2 I2C.

Status: **Dicatat sebagai ADR; implementasi menunggu Phase 0–6**.

---

## 4. Kesimpulan audit

Repository berada pada kondisi **pre-implementasi**. Tidak ada kode yang perlu dipertahankan selain PRD. Phase 0 harus memnormalisasi struktur, kontrak, dan konfigurasi sebelum Phase 1. Karena tidak ada git, semua keputusan perubahan awal perlu dicatat di ADR agar bisa diaudit setelah version control diaktifkan.

Tidak ada implementasi yang dilakukan selama audit ini.
