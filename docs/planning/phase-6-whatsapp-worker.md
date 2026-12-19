# Phase 6 — WhatsApp Notification Worker

| Metadata | Value |
|---|---|
| Fokus | Baileys, notification outbox, retry, dedup, status pairing |
| Gate masuk | Phase 3/4 menghasilkan outbox `OTP_COURIER` saat create dan `DELIVERY_RECEIVED` saat completion valid |
| Gate keluar | Kedua purpose terkirim/tercatat; retry aman; delivery tetap `COMPLETED` saat WA down |
| Status | **Rencana — belum diimplementasi** |
| Requirement | PRD §8.2D, §17, §20, §25.1/25.5, AC-08, NFR-05/09/11 |

---

## 1. Tujuan

Mengirim dua jenis pesan: `OTP_COURIER` saat owner membuat OTP (Q7/Q14) dan `DELIVERY_RECEIVED` setelah completion valid sesuai Q15=C. WhatsApp adalah kanal pemberitahuan, bukan penentu fakta pengiriman; kegagalannya tidak mengubah `Delivery.status`.

---

## 2. Ruang lingkup

### Termasuk

- `apps/notification-worker` terpisah dengan Baileys versi pinned.
- Named volume auth state dengan permission ketat; tidak commit session.
- Outbox polling: klaim `PENDING/RETRY` menjadi `PROCESSING` secara atomik.
- Single socket Baileys; reconnect backoff + jitter; tidak loop ganda.
- Status koneksi: `CONNECTED`, `DISCONNECTED`, `PAIRING_REQUIRED`, `RECONNECTING`.
- QR/pairing hanya untuk owner yang login dan hanya saat diperlukan.
- Retry terbatas exponential backoff + retry manual via API.
- Deduplikasi `(deliveryId, purpose)`; satu `OTP_COURIER` dan satu `DELIVERY_RECEIVED` per delivery.
- Penanganan OTP: decrypt ciphertext dari outbox hanya di memory saat kirim; laporkan `SENT/FAILED` ke dashboard sebagai fallback.
- Template pesan sesuai PRD §17.2 dengan terminologi jujur Q15=C: **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**, bukan "pintu tertutup".
- Audit log pairing/retry.
- Integrasi status ke dashboard Phase 5.

### Tidak termasuk

- WhatsApp Cloud API resmi (out of scope MVP).
- Kirim OTP ke nomor selain yang diberikan owner di form Create OTP (Q14).
- Bulk messaging/spam.
- Mengubah `Delivery.status` karena WA gagal.

---

## 3. Urutan kerja rencana

### WP6.1 — Dependency & isolasi

1. Pin Baileys exact version: evaluasi `7.2.3`; minimal patched `7.2.2`; jangan branch `master`.
2. Verifikasi advisory sebelum lockfile final.
3. Docker image/node user non-root; `BAILEYS_AUTH_DIR` named volume.
4. `.gitignore` + volume permission untuk auth state.
5. Tidak ada credential WA di source.

**Output:** dependency audit tercatat.

### WP6.2 — Outbox claim & dedup

1. Query `Notification` `PENDING`/`RETRY` dengan `nextRetryAt <= now`.
2. Claim atomik → `PROCESSING` (row lock / conditional update).
3. Kirim satu pesan per `(deliveryId, purpose)`.
4. Jika crash saat `PROCESSING`, recovery job mengembalikan ke `RETRY` setelah timeout yang ditentukan.
5. `providerMessageId` disimpan bila tersedia.
6. Unique `(deliveryId, purpose)` mencegah notifikasi kedua; OTP kurir didekripsi hanya di memory dan tidak dicatat.

**Output:** restart worker tidak mengirim ganda.

### WP6.3 — Baileys lifecycle

1. Inisialisasi socket tunggal; guard `initializing`/`connecting`.
2. Jika auth state tidak ada → `PAIRING_REQUIRED`, expose QR aman ke owner.
3. Reconnect dengan backoff; hentikan socket lama sebelum buat baru.
4. Publish status ke API/DB untuk dashboard.
5. Log tanpa session/QR payload/token.

**Output:** status pairing teramati.

### WP6.4 — Template & retry

Template `OTP_COURIER` (Q7):

```text
Kode akses Smart Package Box: <OTP 6 digit>
Berlaku selama <OTP_TTL_SECONDS> detik dan hanya untuk satu kali penggunaan.
Jangan bagikan kode ini kepada pihak lain.
```

Template `DELIVERY_RECEIVED`:

```text
📦 Paket berhasil diterima!

Smart Package Box: SPB-001
Berat paket: 850 gram
Waktu diterima: 18 Desember 2026, 12:06 WIB
Kondisi pintu: Tidak terverifikasi (doorState = UNKNOWN)
Status perkiraan: diperkirakan tertutup dari status solenoid (tanpa sensor)
Status kunci: Perintah penguncian berhasil dijalankan (lockVerified = false)
Sumber konfirmasi: SOLENOID_INFERRED

ID transaksi: <deliveryId>
```

Aturan:

- Jika `lockVerified = true`, boleh tulis "kunci terverifikasi". MVP tidak punya sensor bolt, jadi gunakan "perintah penguncian berhasil dijalankan" dan `lockVerified=false`.
- Q15=C: teks wajib **"diperkirakan tertutup dari status solenoid (tanpa sensor)"**; dilarang menulis "pintu tertutup", "terkunci fisik", atau "kunci terverifikasi".
- Fallback `MANUAL_ADMIN`: teks "Keberadaan paket dikonfirmasi manual oleh pemilik".
- `DELIVERY_RECEIVED` tidak dibuat sebelum `Q15_RISK_ACCEPTED=true` dan completion valid.
- OTP hanya dikirim ke nomor yang disimpan di transaksi; tidak ada log plaintext OTP.
- Retry `NOTIFICATION_MAX_RETRIES` dengan backoff; retry manual dari dashboard.
- Gagal → `Notification.FAILED`, `Delivery` tetap `COMPLETED`.

### WP6.5 — Observability & test

- Health worker + Baileys status di dashboard.
- Audit pairing dan retry.
- Test: worker offline saat completion → notification `PENDING`; worker online → terkirim.
- Test: duplicate completion → satu pesan.
- Test: retry manual tidak mengirim dua kali berturut-turut.

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
apps/notification-worker/package.json
apps/notification-worker/src/main.ts
apps/notification-worker/src/baileys/socket.ts
apps/notification-worker/src/baileys/status.ts
apps/notification-worker/src/queue/outbox.ts
apps/notification-worker/src/queue/retry.ts
apps/notification-worker/src/template.ts
docker-compose.yml               (diperbarui: notification-worker + volume)
.env.example                     (diperbarui)
docs/architecture.md              (diperbarui status WA)
```

---

## 5. Verifikasi & test

| Test | Ekspektasi |
|---|---|
| Create delivery + nomor kurir | Satu `OTP_COURIER` `PENDING`, lalu `SENT`; OTP tidak di log |
| Completion valid | Satu Notification `DELIVERY_RECEIVED` `PENDING`, lalu `SENT` |
| Worker restart sebelum kirim | Pesan tetap terkirim sekali per purpose |
| Worker restart setelah `SENT` | Tidak ada pesan ulang |
| Duplicate completion | Satu notifikasi `DELIVERY_RECEIVED`, tidak menggandakan `OTP_COURIER` |
| WA disconnect | Delivery tetap `COMPLETED`; status `FAILED/RETRY` |
| Retry manual | Satu percobaan tambahan, dedup tetap jalan |
| Pairing | QR hanya saat `PAIRING_REQUIRED` dan owner login |
| Log scan | Tidak ada session/token/QR secret |

---

## 6. Definition of Done / gate keluar

- [ ] Baileys version pinned dan advisories diverifikasi.
- [ ] Auth state persisten, tidak di repository.
- [ ] Single socket + reconnect backoff.
- [ ] Outbox claim atomik + dedup `(deliveryId, purpose)` + bounded retry.
- [ ] `OTP_COURIER` terkirim ke nomor transaksi; ciphertext di outbox, plaintext tidak di log.
- [ ] `DELIVERY_RECEIVED` hanya setelah completion valid dan `Q15_RISK_ACCEPTED=true`.
- [ ] Teks Q15=C memakai "diperkirakan tertutup dari status solenoid (tanpa sensor)"; tidak ada klaim `CLOSED`/`lockVerified=true`.
- [ ] Kegagalan WA tidak membatalkan delivery.
- [ ] Status tampil di dashboard.
- [ ] Audit log pairing/retry tersedia.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Protokol WA berubah | Pin version, update terkontrol, Cloud API sebagai opsi lanjutan |
| Akun ter-logout | Status pairing; QR owner-only |
| Double socket | Guard lifecycle + hentikan socket lama |
| Pesan ganda | Unique `(deliveryId, purpose)` + claim atomik |
| OTP kurir terkirim ke nomor salah | Validasi E.164 + konfirmasi UI (Q14) + fallback dashboard |
| Teks klaim pintu tertutup tanpa reed | Q15=C: wajib "diperkirakan tertutup dari status solenoid (tanpa sensor)"; `lockVerified=false` |
| Session bocor | Volume permission + .gitignore + audit |

---

## 8. Rollback

Hentikan worker; notification tetap `PENDING/RETRY` di DB dan akan dikirim setelah worker kembali. Tidak perlu membatalkan delivery.
