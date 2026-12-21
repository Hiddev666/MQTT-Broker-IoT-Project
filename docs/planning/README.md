# Implementation Planning — Smart Package Box

| Metadata | Value |
|---|---|
| Dokumen | Indeks rencana implementasi |
| Versi | 1.3.0-implemented |
| Tanggal | 20 Desember 2026 |
| Sumber kebenaran | `docs/PRD.md` v1.0.0 |
| Status | Jawaban Q1–Q15 diterima; waiver Q15=C aktif 20 Des 2026; **Phase 0 selesai, Phase 1 siap deploy, Phase 2–3 terimplementasi di level kode**. Phase 4–7 masih rencana. |
| Ruang lingkup saat ini | Phase 0: workspace, `packages/contracts`, konfigurasi dasar, README, arsitektur. Phase 1: Docker Compose, Mosquitto/ACL, contoh cloudflared. Phase 2: fondasi firmware Arduino. Phase 3: Prisma/Postgres, API owner, OTP, MQTT worker, idempotensi, command outbox, enkripsi `OTP_COURIER`, health/readiness, dan test otomatis. |

---

## 1. Tujuan paket dokumen ini

Paket dokumen ini menerjemahkan PRD menjadi rencana kerja yang dapat dieksekusi fase demi fase dengan gate yang jelas. PRD tetap menjadi *single source of truth*. Jika rencana ini bertentangan dengan PRD, berlaku urutan prioritas PRD §0.2 dan perubahan harus dicatat sebagai keputusan arsitektur di `01-architecture-decisions.md`.

Plan ini dirancang supaya:

1. Setiap fase dapat dijalankan dan diuji sebelum fase berikutnya dimulai.
2. Akses fisik pintu tidak pernah bergantung pada logika lokal ESP32 yang tidak tervalidasi backend.
3. Idempotensi, expiry command, dan sanitasi data menjadi bagian dari desain sejak awal, bukan tambahan di akhir.
4. Gate keamanan fisik dilewati sebelum solenoid benar-benar dipasang ke alur otomatis transaksi.
5. Perubahan scope owner (OTP kurir, kalibrasi dashboard) tetap tercatat sebagai ADR, bukan asumsi tersembunyi.

---

## 2. Peta dokumen

| File | Isi | Bacaan awal |
|---|---|---|
| `00-audit-repository.md` | Audit kondisi repository saat ini, gap, dan implikasi | Wajib |
| `01-architecture-decisions.md` | ADR-001â€¦ADR-021 beserta status terkini | Wajib |
| `02-contracts-invariants.md` | Kontrak MQTT/API/data/invariant lintas komponen | Wajib |
| `03-critical-deviation-door-state.md` | Deviasi Q3/Q4/Q15=C — solenoid bukan `DoorState` | Wajib sebelum hardware |
| `04-risk-acceptance-door-state.md` | Waiver Q15=C — ditandatangani 20 Des 2026; gate Phase 4 aktif | Wajib sebelum hardware |
| `phase-0-repository-contract.md` | Phase 0 — repository, kontrak, konfigurasi dasar | Sebelum coding |
| `phase-1-broker-tunnel.md` | Phase 1 — Mosquitto, ACL, Cloudflare Tunnel WSS | Sebelum jaringan |
| `phase-2-firmware-foundation.md` | Phase 2 — fondasi firmware Arduino, I/O, WSS, boot-safe | Sebelum hardware |
| `phase-3-backend-database.md` | Phase 3 — Prisma, auth, OTP, MQTT worker, mock actuator | Sebelum integrasi fisik |
| `phase-4-physical-delivery.md` | Phase 4 — alur fisik Q15=C dengan `SOLENOID_INFERRED` | Setelah waiver + gate fisik |
| `phase-5-dashboard.md` | Phase 5 — dashboard owner, OTP kurir, kalibrasi | Setelah API stabil |
| `phase-6-whatsapp-worker.md` | Phase 6 — Baileys, outbox `OTP_COURIER` + `DELIVERY_RECEIVED` | Setelah completion valid |
| `phase-7-hardening-acceptance.md` | Phase 7 — hardening, failure injection, backup/restore, acceptance | Sebelum produksi rumah |
| `testing-acceptance-matrix.md` | Traceability requirement, test, dan AC MVP | Pendamping tiap fase |
| `open-questions.md` | Q1–Q15 terjawab; waiver Q15=C ditandatangani 20 Des 2026 | Sebelum Phase 1/2/4 final |

---

## 3. Ringkasan phase dan gate

| Phase | Fokus | Gate masuk | Gate keluar |
|---|---|---|---|
| 0 | Repository & kontrak | PRD dibaca, audit selesai, Q1–Q13 dijawab | Kontrak/enum/env example disetujui; package `smart-package-box`; git remote terdaftar saat implementasi |
| 1 | Broker & tunnel | Hostname/path WSS dikonfirmasi (Q8) | WSS `mqtt.wahidaziz.space` lolos; anonymous ditolak; ACL per device teruji |
| 2 | Firmware foundation | Arduino WROOM-32, pin, load cell, display, TLS dikonfirmasi | FSM/I/O/WSS/boot-safe lolos; spike library WSS Arduino lolos; **solenoid masih mock** |
| 3 | Backend + database | Kontrak Phase 0 + broker Phase 1 tersedia | OTP end-to-end via MQTT lolos; outbox OTP kurir aman; actuator mock |
| 4 | Physical delivery | Q15=C dipilih + **waiver ditandatangani** + gate fisik lulus (flyback wajib) | Satu transaksi fisik dengan `SOLENOID_INFERRED`, label perkiraan, `doorState=UNKNOWN` |
| 5 | Dashboard | API Phase 3/4 stabil | Owner bisa buat OTP, input nomor kurir, lihat status/riwayat, kalibrasi, tanpa OTP plaintext berulang |
| 6 | WhatsApp worker | Outbox `OTP_COURIER` + `DELIVERY_RECEIVED` berjalan | Kedua purpose terkirim/tercatat; retry aman; delivery tetap `COMPLETED` saat WA down |
| 7 | Hardening & acceptance | Semua phase sebelumnya lolos | 15 skenario E2E, AC-01..AC-09, backup/restore, docs final |

---

## 4. Aturan pengerjaan turunan

- Gunakan TypeScript + ESM untuk semua aplikasi Node.js. Firmware memakai **Arduino IDE/Arduino framework di ESP32 WROOM-32** dan memiliki build system sendiri.
- Gunakan shared package `contracts` sebagai satu sumber enum, topic builder, dan Zod schema.
- Semua tulisan state transaksi harus melalui validasi schema + transaksi DB + aturan transisi.
- Semua command bersifat non-retained, punya `commandId`, `expiresAt`, dan transaction binding.
- Hanya status/availability yang boleh retained.
- Jangan mencatat OTP plaintext, password, MQTT credential, session WhatsApp, private key, atau cookie di log/database event. Outbox `OTP_COURIER` wajib menyimpan OTP dalam bentuk terenkripsi, bukan plaintext.
- Solenoid adalah **actuator**, bukan sensor pintu. Tanpa reed switch, `doorState = UNKNOWN`, status solenoid hanya `actuatorInferredDoorState`, dan `lockVerified = false` (lihat `03-critical-deviation-door-state.md`).
- Tare/kalibrasi hanya lewat dashboard owner (ADR-017), bukan tombol B/C/D.
- Jangan mengaktifkan solenoid dari fase mana pun sebelum gate fisik Phase 2 ditandai lulus, waiver Q15=C ditandatangani, dan `Q15_RISK_ACCEPTED=true`.
- Git init/remote ke `Hiddev666/MQTT-Broker-IoT-Project.git` sudah disetujui, tetapi dieksekusi sebagai langkah pertama Phase 0 saat implementasi dimulai.
- Setiap perubahan kontrak API/MQTT harus melalui ADR baru dan migrasi yang terdokumentasi.

---

## 5. Status saat ini

- [x] PRD dibaca lengkap.
- [x] Repository diaudit (`00-audit-repository.md`).
- [x] Rencana phase 0–7 disusun.
- [x] Jawaban owner Q1–Q15 dicatat dan ADR diperbarui.
- [x] Deviasi kritis Q3/Q4/Q15=C didokumentasikan (`03-critical-deviation-door-state.md`).
- [x] Q14 — sumber nomor WhatsApp kurir: input owner di form Create OTP.
- [x] Q15 — strategi status pintu: C, solenoid sebagai indikator.
- [x] Waiver tertulis Q15=C di `04-risk-acceptance-door-state.md` (20 Des 2026); `Q15_RISK_ACCEPTED=true`.
- [x] Git init + remote sesuai AD-020 dieksekusi pada Phase 0.
- [x] Implementasi Phase 0 selesai: workspace ESM, `packages/contracts`, `.env.example`, `.gitignore`, README, dan `docs/architecture.md`.

> Catatan: Phase 0 tidak membuat `docker-compose.yml`, schema Prisma, source API/worker/dashboard, firmware, `.env` nyata, atau konfigurasi broker. Perubahan kontrak berikutnya wajib melalui ADR baru.

