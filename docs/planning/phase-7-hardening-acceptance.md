# Phase 7 — Hardening & Acceptance

| Metadata | Value |
|---|---|
| Fokus | Security review, failure injection, restart tests, backup/restore, dokumentasi final |
| Gate masuk | Phase 0–6 selesai |
| Gate keluar | MVP siap diuji di lingkungan rumah dengan prosedur recovery jelas |
| Status | **Rencana — belum diimplementasi** |
| Requirement | PRD §19, §20, §21, §24, §25.5, §26, §29; AC-01..AC-09 |

---

## 1. Tujuan

Membuktikan sistem tetap aman saat segala sesuatu gagal, bukan hanya saat alur normal berhasil. Fokus utama adalah keamanan akses fisik, konsistensi data, dan pemulihan.

---

## 2. Ruang lingkup

### Termasuk

- Security review menyeluruh (MQTT, OTP, API, firmware, infrastruktur, fisik).
- Failure injection sesuai PRD §20 dan §25.5.
- Power/network restart test pada beberapa state.
- Backup/restore test PostgreSQL, Mosquitto config/persistence, Baileys auth volume, tunnel config.
- Finalisasi health/monitoring dashboard.
- Dokumentasi deployment, operasi, recovery, dan runbook insiden.
- Acceptance sign-off terhadap AC-01..AC-09.

### Tidak termasuk

- Fitur baru di luar MVP.
- OTA/multi-box hardening lanjutan (kecuali sudah dikonfirmasi owner).

---

## 3. Urutan kerja rencana

### WP7.1 — Security review checklist

| Area | Pemeriksaan |
|---|---|
| MQTT | anonymous off; ACL per device; 1883 tidak publik; command non-retained; TLS verify |
| OTP | CSPRNG; HMAC; TTL; single-use; attempts; cooldown; tidak ada plaintext di log/DB/history; outbox `OTP_COURIER` terenkripsi |
| API | Zod; auth/ownership; rate limit; Helmet; CORS; CSRF; error tanpa stack trace; kalibrasi & manual-complete owner-only |
| Firmware | Arduino ESP32 boot-safe; stale command reject; topic isolation; watchdog; tidak log OTP; B/C/D no-op |
| Infra | non-root; pin image; env secret; volume permission; backup terenkripsi; hostname `mqtt.wahidaziz.space` |
| Fisik | emergency override; relay high/low trigger; **flyback/TVS wajib**; duty cycle; kabel tidak mudah diakses |
| Deviasi Q15=C | Tanpa reed: `doorState=UNKNOWN`; `actuatorInferredDoorState` berlabel perkiraan; `lockVerified=false`; `04-risk-acceptance-door-state.md` tertandatangani dan `Q15_RISK_ACCEPTED=true` |

Setiap temuan masuk log perbaikan dengan severity dan status.

### WP7.2 — Failure injection

Matriks akan dijalankan:

| Kondisi | Ekspektasi |
|---|---|
| Wi-Fi mati | Tidak ada akses baru; reconnect; status offline |
| Tunnel down | WSS gagal; fail closed |
| Mosquitto down | Tidak ada unlock tanpa grant valid |
| Credential salah | Device tidak online; error tanpa credential bocor |
| OTP salah/expired/used/lockout | Tolak; attempt atomik; pintu tetap terkunci |
| Duplicate event | Satu transaksi/satu notifikasi |
| Command stale | Diabaikan firmware |
| Door sensor rusak | `UNKNOWN`; jangan lock/claim complete |
| HX711 unstable/overload | Berat invalid; tidak complete |
| Pintu tidak tertutup / inferensi bukan `INFERRED_CLOSED` | Tidak complete; alert timeout; `SOLENOID_INFERRED` ditolak |
| Relay gagal | Actuator error; owner diinformasi |
| ESP32 restart saat transaksi | Sync; tidak auto-unlock/tare |
| Postgres restart | Outbox menjaga data; retry koneksi |
| WA disconnect | Delivery tetap `COMPLETED`; notifikasi retry |
| Server restart setelah completion | Tidak ada notifikasi hilang/duplikat |
| `OTP_COURIER` gagal kirim | OTP tetap tampil di dashboard; `Delivery` tidak berubah |
| Nomor kurir salah | Tidak ada OTP terkirim; audit tanpa nomor penuh |
| Calibration command stale/aktif saat transaksi | Ditolak firmware/backend; audit |
| Manual admin completion | Fallback owner-only; `CompletionSource.MANUAL_ADMIN`; teks WA "dikonfirmasi manual" |
| Flyback dilepas | Gate fisik gagal; jangan operasikan solenoid |

### WP7.3 — Power & network restart

Uji minimal:

- power cycle saat idle;
- power cycle saat door open;
- power cycle saat waiting door close;
- cabut Wi-Fi saat OTP verification;
- cabut Wi-Fi saat finish request;
- restart Mosquitto/API/Postgres/notification-worker bergantian;
- pastikan tidak ada pulse unlock saat boot berulang.

### WP7.4 — Backup & restore

1. Backup PostgreSQL dump terjadwal dan uji restore ke instance uji.
2. Backup Mosquitto config/password/ACL/persistence.
3. Backup Baileys auth volume dengan permission terjaga.
4. Backup tunnel config/secret terenkripsi.
5. Backup firmware release + calibration config.
6. Catat RPO/RTO realistis untuk homelab; jangan hanya membuat backup tanpa restore test.

### WP7.5 — Dokumentasi final & sign-off

- README final: arsitektur, environment, runbook, daftar asumsi terkunci.
- `docs/testing.md`: prosedur test hardware & E2E 15 skenario.
- `docs/hardware-wiring.md`: pin final + foto/diagram bila tersedia.
- Runbook insiden: WA logout, broker down, sensor rusak, power loss, OTP lockout.
- Sign-off AC-01..AC-09 dengan AC-03/AC-05/AC-09 ditandai **waived dengan risiko** sesuai `04-risk-acceptance-door-state.md`.

---

## 4. File/direktori yang akan dibuat/diperbarui

```text
docs/testing.md
docs/runbook.md
docs/hardware-wiring.md
docs/architecture.md
README.md
docs/planning/testing-acceptance-matrix.md   (diperbarui hasil)
```

---

## 5. Definition of Done / gate keluar

- [ ] Semua temuan security review critical/high ditutup atau disetujui owner dengan risiko tercatat.
- [ ] 15 skenario E2E PRD §25.5 dijalankan di hardware nyata.
- [ ] AC-01/02/04/06/07/08 lolos; AC-03/AC-05/AC-09 ditandai **waived dengan risiko** dan waiver Q15=C tertandatangani.
- [ ] `OTP_COURIER` dan `DELIVERY_RECEIVED` diuji tanpa duplikat/plaintext OTP.
- [ ] Flyback/TVS terpasang dan boot-safe diuji berulang.
- [ ] Backup/restore diuji, bukan hanya dibuat.
- [ ] Tidak ada secret di repository.
- [ ] Runbook recovery tersedia.
- [ ] Owner menandatangani kesiapan deployment rumah.

---

## 6. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Gate fisik baru lolos di meja uji, bukan di box | Ulangi di enclosure final |
| Backup tidak bisa di-restore | Uji restore berkala |
| Gate fisik Phase 2 belum lulus meski waiver aktif | Tandai status sebagai belum produksi; jangan aktifkan solenoid otomatis; `FLYBACK_INSTALLED=false` mengikat |
| Baileys berubah di produksi | Pin + runbook update |
| Q15=C dipakai tanpa waiver | Tandai belum produksi; `Q15_RISK_ACCEPTED=false`; jangan klaim AC-03/AC-05/AC-09 penuh |
| OTP kurir bocor | Ciphertext + redaction + audit test |

---

## 7. Rollback

Kembalikan ke release terakhir yang lolos acceptance. Jika insiden keamanan terjadi, matikan akses OTP dan actuator, gunakan mechanical override, dan pulihkan DB dari backup terbaik.
