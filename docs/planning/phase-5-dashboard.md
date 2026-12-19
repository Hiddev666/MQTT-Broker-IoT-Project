# Phase 5 — Dashboard

| Metadata | Value |
|---|---|
| Fokus | Antarmuka owner: login, OTP, status, riwayat, device, notifikasi |
| Gate masuk | API Phase 3/4 stabil |
| Gate keluar | Owner dapat mengoperasikan alur melalui browser tanpa melihat OTP dua kali |
| Status | **Rencana — belum diimplementasi** |
| Requirement | PRD §15, §18, §20.2, AC-01/07/08, NFR-07/11/13 |

---

## 1. Tujuan

Memberi owner kontrol dan visibilitas: membuat OTP, mengirimkan OTP ke WhatsApp kurir (Q7) dengan fallback tampil di dashboard, memantau transaksi, melakukan kalibrasi (Q12), dan melihat status perangkat/notifikasi. Dashboard bukan pengendali langsung MQTT.

---

## 2. Ruang lingkup

### Termasuk

- `apps/web`: React + Vite + TypeScript.
- Halaman sesuai PRD §18.1:
  1. Login
  2. Overview
  3. Create OTP
  4. Active Delivery
  5. Delivery History
  6. Delivery Detail
  7. Device Detail
  8. WhatsApp Settings/Status
  9. Settings (read-only atau dikonfigurasi aman)
- Form Create OTP dengan input opsional `courierWhatsappNumber` (Q14 terjawab: input owner per transaksi, E.164) + status pengiriman `OTP_COURIER`.
- UI kalibrasi/tare owner-only (ADR-017) dengan konfirmasi box kosong; factor awal `101.785`.
- UI `manual-complete` sebagai **fallback recovery** owner-only, dengan checkbox konfirmasi dan label "dikonfirmasi manual"; bukan jalur utama Q15=C.
- API client same-origin `/api/v1`; credential browser tidak menyimpan MQTT username/password.
- Polling 2–3 detik untuk active view; evaluasi SSE jika NFR-07 tidak tercapai.
- Countdown OTP berdasarkan `expiresAt`.
- Tombol cancel hanya saat OTP belum digunakan.
- Tampilan status yang dibedakan sesuai PRD §18.4.
- Health bar: API, DB, MQTT worker, device last seen, notification worker, Baileys status.
- Error/empty/loading state.

### Tidak termasuk

- Endpoint remote unlock.
- Menampilkan OTP plaintext dari history/detail/refresh.
- Koneksi WebSocket/MQTT langsung dari browser.
- Fitur kurir native app.

---

## 3. Urutan kerja rencana

### WP5.1 — Shell & auth

1. Setup Vite + TypeScript + routing.
2. Login form → cookie session HttpOnly; CSRF token bila dipakai.
3. Guard route; `GET /auth/me` untuk restore session.
4. Logout.

**Output:** session tidak disimpan di `localStorage`.

### WP5.2 — Create OTP UX

1. Pilih device dari `GET /devices` (MVP: `spb-001`); tampilkan konfirmasi nama/ID.
2. Input opsional nomor WhatsApp kurir (E.164), dengan teks konfirmasi bahwa OTP akan dikirim ke nomor tersebut (Q14 terjawab).
3. `POST /deliveries` dengan `courierWhatsappNumber`.
4. Tampilkan OTP 6 digit sekali + copy + countdown dari `expiresAt`.
5. Tampilkan status `OTP_COURIER`: `PENDING/SENT/FAILED`; jika gagal, instruksi fallback: "Sampaikan kode ini manual kepada kurir."
6. Teks instruksi: "Kode hanya dapat digunakan satu kali."
7. Jika halaman refresh: hanya status transaksi, tanpa kode.
8. Cancel aktif hanya di `OTP_ISSUED`.

**Output:** AC-01 sisi UI + Q7/Q14.

### WP5.3 — Overview & active delivery

1. Ringkasan: device online/offline, transaksi aktif, jumlah paket diterima, notifikasi terakhir.
2. Active delivery polling status + timeline event dari API.
3. Tampilkan stage: OTP issued → access granted → inferensi `INFERRED_OPEN` → finish requested → inferensi `INFERRED_CLOSED` → completed. Tanpa reed, jangan tampilkan "door open/closed" sebagai fakta; tampilkan `doorState=UNKNOWN`, `Status pintu tidak terverifikasi`, dan label **"diperkirakan tertutup dari status solenoid (tanpa sensor)"** untuk completion Q15=C.
4. Latensi target < 5 detik setelah event diterima server (NFR-07).

**Output:** status real-time tanpa MQTT langsung.

### WP5.4 — History & detail

1. List dengan pagination/filter tanggal, status, device.
2. Detail menampilkan:
   - berat gram;
   - timestamps;
   - `doorState=UNKNOWN` dengan label "tidak terverifikasi";
   - `actuatorInferredDoorState` dengan label "perkiraan dari solenoid";
   - actuator command state;
   - `lockVerified=false` / `UNVERIFIED`;
   - `completionSource` (`SOLENOID_INFERRED`, `MANUAL_ADMIN`, atau `DEVICE_EVENT` setelah migrasi reed);
   - notification status;
   - timeline event sanitized.
3. Pastikan tidak ada field `otp`, `otpHash`, atau raw sensitive di response.

**Output:** AC-07 sisi UI.

### WP5.5 — Device, WhatsApp, Settings

1. Device detail: online/offline, firmware, RSSI, last seen, sensor states.
2. WhatsApp status: `CONNECTED`, `DISCONNECTED`, `PAIRING_REQUIRED`, `RECONNECTING`; QR hanya saat pairing dibutuhkan dan owner login (Phase 6 integrasi).
3. Settings: TTL/attempts/cooldown/min weight, `SCALE_CAPACITY_G=20000`, factor `101.785`, `MQTT_WS_PATH=/` ditampilkan dari config aman. Kalibrasi/tare memakai endpoint owner-only dengan audit; tombol B/C/D firmware tetap no-op.
4. Sertakan tombol `Tandai paket diterima (konfirmasi manual)` hanya sebagai fallback recovery, dengan checkbox eksplisit dan audit. Jangan tampilkan sebagai jalur normal Q15=C.

**Output:** status tidak saling tertukar (completed vs notified, `UNKNOWN` door vs inferred solenoid vs lock verified, `SOLENOID_INFERRED` vs `MANUAL_ADMIN` vs `DEVICE_EVENT`).

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
apps/web/package.json
apps/web/src/main.tsx
apps/web/src/App.tsx
apps/web/src/pages/Login.tsx
apps/web/src/pages/Overview.tsx
apps/web/src/pages/CreateOtp.tsx
apps/web/src/pages/ActiveDelivery.tsx
apps/web/src/pages/DeliveryHistory.tsx
apps/web/src/pages/DeliveryDetail.tsx
apps/web/src/pages/DeviceDetail.tsx
apps/web/src/pages/WhatsAppStatus.tsx
apps/web/src/pages/Settings.tsx
apps/web/src/lib/api.ts
apps/web/src/lib/status.ts       (effectiveStatus mapping)
apps/web/src/components/
```

---

## 5. Verifikasi & test

| Test | Ekspektasi |
|---|---|
| Login valid/invalid | Session benar, error umum |
| OTP create | Kode tampil sekali, countdown benar, status WA kurir terlihat |
| Nomor kurir invalid | Ditolak E.164; tidak ada OTP dikirim |
| Refresh setelah create | Kode hilang, status tetap tampil |
| Kalibrasi dashboard | Hanya owner; audit; command expiry; ditolak saat transaksi aktif |
| Manual-complete | Fallback owner-only; checkbox + audit wajib; teks "dikonfirmasi manual" |
| Cancel | Hanya aktif sebelum used |
| History/detail | Tidak ada OTP plaintext/hash |
| Polling | Status update < 5 detik setelah event server |
| Status distinctions | `UNKNOWN` vs `INFERRED_CLOSED` vs `lockVerified`, `SOLENOID_INFERRED` vs `MANUAL_ADMIN`, `COMPLETED` vs `SENT` jelas |
| Ownership | User tidak melihat resource bukan miliknya |
| Accessibility dasar | Tombol/label dapat dibaca keyboard/screen reader |

Tool: Vitest + Testing Library + Playwright/Cypress bila tersedia.

---

## 6. Definition of Done / gate keluar

- [ ] Semua 9 halaman tersedia dan dapat diakses sesuai role owner.
- [ ] OTP hanya tampil sekali, termasuk saat WA kurir gagal ada fallback dashboard.
- [ ] Kalibrasi via dashboard owner-only; tidak ada akses kurir.
- [ ] Dashboard tidak terhubung langsung ke MQTT.
- [ ] Polling/SSE memenuhi NFR-07.
- [ ] Semua status wajib dibedakan tampil konsisten.
- [ ] Completion Q15=C menampilkan **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**, bukan `CLOSED`/`lockVerified=true`.
- [ ] Manual-complete hanya tampil sebagai fallback owner dengan audit.
- [ ] Tidak ada secret/MQTT credential di browser bundle.
- [ ] Test UI kritis lulus.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| OTP tersimpan di browser state/history | Hanya simpan di memory komponen; clear saat unmount |
| Polling terlalu berat | Polling hanya halaman aktif; interval wajar |
| Status membingungkan | Mapping `effectiveStatus` + label eksplisit |
| CORS/session gagal via tunnel | Same-origin `/api` + cookie Secure/SameSite sesuai domain |

---

## 8. Rollback

Kembalikan build web sebelumnya; API tidak berubah. Karena UI statis, rollback tidak memengaruhi data.
