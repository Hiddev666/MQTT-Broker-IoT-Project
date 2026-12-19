# Phase 0 — Repository & Contract

| Metadata | Value |
|---|---|
| Fokus | Normalisasi struktur, kontrak bersama, konfigurasi dasar, dokumentasi |
| Gate masuk | PRD dibaca; audit `00-audit-repository.md` selesai |
| Gate keluar | Struktur workspace, enum/topic/schema, `.env.example`, README, dan ADR disetujui |
| Status | **Terimplementasi 20 Des 2026; menunggu review gate keluar owner** |
| Requirement | PRD §0, §8.3, §10, §15, §22, §23; ADR-001, 002, 007, 012, 015, 016, 017, 019, 020, 021 |

---

## 1. Tujuan

Membangun fondasi yang membuat semua fase berikutnya konsisten tanpa perlu mengubah kontrak di tengah jalan. Fase ini tidak membuat fitur runtime, tidak menjalankan broker, tidak menyalakan relay, dan tidak menulis kode aplikasi produksi sebelum kontrak disetujui.

> Fase ini hanya menghasilkan dokumentasi, struktur, dan kontrak.

---

## 2. Ruang lingkup

### Termasuk

- Keputusan final struktur monorepo dan penamaan package.
- `pnpm-workspace.yaml`, `package.json` root private, TypeScript base config.
- Package `packages/contracts` berisi enum, topic builder, Zod schema envelope, DTO API.
- `.gitignore` dan `.env.example` tanpa secret nyata.
- README awal berisi asumsi, daftar default, dan cara menjalankan checklist per fase.
- Dokumen arsitektur ringkas dan daftar keputusan (ADR).
- Contract test awal untuk schema/topic/enum.
- Konfirmasi daftar pertanyaan owner yang bersifat pengunci Phase 0.

### Tidak termasuk

- Docker Compose Mosquitto/PostgreSQL aktif.
- Source code API/worker/dashboard/firmware.
- Instalasi dependency produksi (kecuali toolchain minimum untuk test kontrak saat implementasi nanti).
- Perubahan kontrak setelah disetujui tanpa ADR baru.

---

## 3. Urutan kerja rencana

### WP0.1 — Putuskan identitas & struktur

1. Q10 sudah dijawab: nama package `smart-package-box`; git disetujui dengan remote `https://github.com/Hiddev666/MQTT-Broker-IoT-Project.git`. Cek dulu apakah remote memiliki riwayat/branch sebelum `git init`/`git remote add`.
2. Tetapkan path kerja: direktori tetap `D:\mqtt-broker`; metadata produk `smart-package-box`.
3. Tetapkan workspace:
   - `apps/api`, `apps/web`, `apps/mqtt-worker`, `apps/notification-worker`
   - `packages/contracts`
   - `prisma`, `infra/docker`, `infra/mosquitto`, `infra/cloudflared`
   - `firmware/esp32` untuk sketch Arduino ESP32 WROOM-32
   - `docs` termasuk `docs/planning` dan `03-critical-deviation-door-state.md`
4. Pakai `pnpm` workspace (rekomendasi PRD §23).

**Output:** struktur direktori disetujui; ADR-001/ADR-015/ADR-020 ditandai Confirmed; git init/remote dieksekusi sebagai langkah pertama implementasi (belum saat planning).

### WP0.2 — Normalisasi package metadata

1. Root `package.json` → private workspace root, bukan aplikasi.
2. Hilangkan script `test` placeholder; siapkan script test workspace yang akan dipakai phase berikutnya.
3. Pastikan ESM menjadi standar untuk aplikasi Node.js; firmware tidak dipaksa masuk pnpm build.
4. Pin TypeScript/tooling versi saat implementasi, jangan `latest`.

**Output:** tidak ada lagi `commonjs` stub yang menyesatkan.

### WP0.3 — Shared contracts

Buat spesifikasi dan later implementasi schema untuk:

- `mqtt/envelope.ts`: `schemaVersion`, `messageId`, `deviceId`, `transactionId`, `sentAt`, `type`, `data`.
- `mqtt/topics.ts`: `deviceTopic(deviceId, suffix)`, daftar suffix sesuai PRD §10.1.
- `mqtt/events.ts`: schema per event type (OTP request, door state, actuator inferred state, scale reading, finish request, completed, health, sync request, access ack).
- `mqtt/commands.ts`: schema grant/reject/finish-result/sync-response/calibration + `commandId`, `expiresAt`.
- `api/dto.ts`: request/response auth, deliveries (`courierWhatsappNumber`), devices, calibration, notifications (`purpose`), manual-complete sebagai fallback owner; enum `CompletionSource` memuat `SOLENOID_INFERRED`.
- `enums/index.ts`: semua enum di `02-contracts-invariants.md` §3 termasuk `NotificationPurpose`, `CompletionSource`.
- `redaction.ts`: aturan sanitasi payload dan log, termasuk envelope OTP kurir terenkripsi.

Aturan:

- Zod runtime validation wajib.
- Unknown `schemaVersion` ditolak.
- `otpCode` tidak pernah masuk `payloadSanitized`.
- Topic builder mencegah device crosses topic.

**Output:** kontrak bisa diimpor API/worker; test schema lulus.

### WP0.4 — Konfigurasi & dokumentasi dasar

1. `.env.example` per service mengikuti PRD §22 dengan placeholder `CHANGE_ME`.
2. `.gitignore` mencakup minimal: `node_modules`, `dist`, `.env`, `*.env`, Baileys auth, firmware build artifacts, Mosquitto password file nyata, TLS private key.
3. README awal:
   - purposes sistem;
   - peta phase;
   - default sementara dan statusnya;
   - cara menjalankan test kontrak;
   - peringatan fail-secure;
   - status Q1–Q15 yang sudah dikunci; waiver Q15=C aktif sejak 20 Des 2026;
   - default baru: load cell 20 kg, calibration factor `101.785`, LCD I2C, `MQTT_WS_PATH=/`, solenoid 12 V power-to-unlock.
4. `docs/architecture.md` ringkas: komponen + alur data + keputusan AD.

**Output:** tidak ada secret di repository; asumsi terdokumentasi.

### WP0.5 — Gate kontrak

Sudah dikonfirmasi Q1–Q15:

- hostname `mqtt.wahidaziz.space`, `smartbox.wahidaziz.space`, `MQTT_WS_PATH=/` (dapat diubah via config);
- device ID awal `spb-001`, MVP satu box;
- status notifikasi dipisah dari delivery state (AD-007/Q11);
- git disetujui + nama package `smart-package-box` (Q10);
- Arduino WROOM-32, load cell 20 kg/factor `101.785`, LCD 16x2 I2C;
- kalibrasi via dashboard, OTP kurir via WhatsApp dengan nomor input owner (Q14);
- Q15=C: solenoid sebagai indikator, bukan `DoorState`; `CompletionSource.SOLENOID_INFERRED`.

Sudah dipenuhi sebelum Phase 4:

- tanda tangan `04-risk-acceptance-door-state.md` (20 Des 2026) dan `Q15_RISK_ACCEPTED=true` di `.env.example`.

Masih diperlukan sebelum Phase 4: gate fisik Phase 2 (flyback/TVS dan boot-safe).

Jika ada konfigurasi belum final, tandai "konfigurasi sementara", jangan hardcode diam-diam.

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
package.json                  (dimodifikasi: private workspace, ESM)
pnpm-workspace.yaml
tsconfig.base.json
.gitignore
.env.example
README.md
packages/contracts/package.json
packages/contracts/src/index.ts
packages/contracts/src/enums/index.ts
packages/contracts/src/mqtt/envelope.ts
packages/contracts/src/mqtt/topics.ts
packages/contracts/src/mqtt/events.ts
packages/contracts/src/mqtt/commands.ts
packages/contracts/src/api/dto.ts
packages/contracts/src/redaction.ts
docs/architecture.md
```

> Daftar ini sudah dibuat saat implementasi Phase 0. File aplikasi runtime/firmware tetap belum dibuat.

---

## 5. Verifikasi & test

| Test | Tujuan |
|---|---|
| Schema test | Envelope valid diterima; `schemaVersion=999` ditolak |
| Topic test | Topic builder hanya menghasilkan prefix device sendiri |
| Enum test | Semua reason/state sesuai PRD; tidak ada alias liar |
| Redaction test | Payload mengandung `otpCode` tidak muncul di `payloadSanitized` |
| Lint config test | `.env.example` tidak mengandung secret nyata; `.gitignore` menutup pola sensitif |

Perintah yang dipakai: `pnpm --filter @smartbox/contracts test`, `pnpm lint`, dan `pnpm verify`. Hasil eksekusi dicatat di laporan implementasi.

---

## 6. Definition of Done / gate keluar

- [x] Owner menyetujui struktur, penamaan, remote git, hostname, dan Q1–Q13.
- [x] `contracts` menjadi satu-satunya sumber enum/schema/topic, termasuk `OTP_COURIER` dan `CompletionSource`.
- [x] Q14/Q15 tercatat sebagai terjawab; waiver Q15=C aktif dan `Q15_RISK_ACCEPTED=true` di `.env.example`.
- [x] `.env.example`, `.gitignore`, README, `docs/architecture.md`, dan ADR tersedia.
- [x] Tidak ada secret, OTP, session, atau private key di repository.
- [x] Contract test lulus (`pnpm verify`).
- [x] Semua asumsi belum final ditandai jelas dan masuk `open-questions.md`.
- [x] Tidak ada kode aplikasi runtime/firmware yang dibuat; hanya `packages/contracts` dan dokumentasi.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Kontrak berubah setelah phase 3/4 | ADR wajib + versioned `schemaVersion` + test kompatibilitas |
| Nama repo menyesatkan | Metadata produk dipakai di dokumentasi; path tidak diubah tanpa konfirmasi |
| Secret tidak sengaja masuk commit | `.gitignore` + `.env.example` + pre-commit scan saat git aktif |
| ESM/CommonJS mix | Standar ESM per app; firmware Arduino tetap di luar workspace build |
| Remote git sudah punya riwayat | Cek `git ls-remote`/status sebelum init; jangan force push |
| OTP kurir tersimpan plaintext di outbox | Enkripsi ciphertext + TTL + test redaction sejak Phase 0 |

---

## 8. Rollback

Karena phase ini hanya menambah dokumentasi dan metadata, rollback dilakukan dengan mengembalikan `package.json` stub dan menghapus file kontrak yang baru dibuat. Tidak ada data produksi yang terpengaruh.
