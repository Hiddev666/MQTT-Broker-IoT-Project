# Phase 1 — Broker & Tunnel

| Metadata | Value |
|---|---|
| Fokus | Mosquitto internal TCP + WebSocket, autentikasi, ACL, Cloudflare Tunnel WSS |
| Gate masuk | Phase 0 selesai; hostname `mqtt.wahidaziz.space` dan `MQTT_WS_PATH=/` dikonfirmasi (Q8) |
| Gate keluar | WSS eksternal stabil, anonymous ditolak, ACL per device teruji |
| Status | **Siap deploy (20 Des 2026)** — konfigurasi dan uji internal lolos; gate WSS eksternal menunggu verifikasi route tunnel existing `mqtt.wahidaziz.space -> http://127.0.0.1:9001` stabil (tanpa connector duplikat/502) |
| Requirement | PRD §8.2F/G, §8.4, §9, §19.1, §24.2, AC-06, NFR-01/02/08 |

---

## 1. Tujuan

Menyediakan jalur MQTT aman yang dapat dipakai ESP32 dari internet tanpa port forwarding, sekaligus jalur internal untuk API/worker. Broker bukan sumber kebenaran transaksi; perannya hanya transport terautentikasi.

---

## 2. Ruang lingkup

### Termasuk

- Docker Compose service `mosquitto` dan `cloudflared`.
- Dua listener: TCP internal (`1883`) untuk Docker network, WebSocket internal (`9001`) untuk tunnel.
- `allow_anonymous false`, password file, ACL per device dan backend.
- Persistent broker storage bila diperlukan.
- Health check/readiness untuk broker.
- Konfigurasi public hostname WSS dan path WebSocket yang identik di tiga tempat.
- Test koneksi dari dalam Docker network dan dari jaringan eksternal.
- Log autentikasi/disconnect tanpa OTP payload.

### Tidak termasuk

- Endpoint dashboard/API publik (Phase 3/5).
- Firmware ESP32 (Phase 2).
- Transaksi/OTP logic (Phase 3).
- Port `1883` diekspos ke internet — **dilarang**.
- Cloudflare Access browser-login di depan ESP32 untuk MVP.

---

## 3. Urutan kerja rencana

### WP1.1 — Network & volume

1. Buat Docker network internal khusus, misalnya `smartbox_net`.
2. Buat named volumes untuk Mosquitto config/data/log.
3. Pastikan hanya port yang diperlukan dipetakan ke host; jangan `1883`/`9001` ke public.
4. Pin image tag Mosquitto/cloudflared; hindari `latest`.

**Output:** topologi Docker sesuai PRD §8.4.

### WP1.2 — Konfigurasi Mosquitto

Rencana isi `mosquitto.conf`:

- `listener 1883` untuk TCP internal.
- `listener 9001` + `protocol websockets` untuk ESP32 via tunnel.
- `allow_anonymous false`.
- `password_file` dan `acl_file` dari path secret/config.
- `persistence true` bila dipakai; pastikan tidak menyimpan command unlock retained.
- `message_size_limit` wajar.
- Log connection/auth failure/disconnect tanpa payload.
- Max connection reasonable.

ACL yang direncanakan:

| Principal | Publish | Subscribe |
|---|---|---|
| `spb-001` | `smartbox/v1/spb-001/events/#`, `smartbox/v1/spb-001/status` | `smartbox/v1/spb-001/commands/#` |
| backend worker | `smartbox/v1/+/commands/#` | `smartbox/v1/+/events/#`, `smartbox/v1/+/status` |
| device lain | hanya topic miliknya | hanya topic miliknya |

Catatan: `commands/sync/request` tetap dipublish device sesuai PRD §10.1. ACL device mengizinkan subscribe `commands/#` **dan** secara eksplisit mengizinkan publish `commands/sync/request` miliknya; backend mengizinkan subscribe pada topik tersebut. Jika ternyata diputuskan request harus lewat `events/`, lakukan ADR + update firmware/worker.

**Output:** tidak ada cross-device publish/subscribe.

### WP1.3 — Cloudflare Tunnel

1. Pakai public hostname `mqtt.wahidaziz.space` (Q8). Hostname dashboard `smartbox.wahidaziz.space` dipakai Phase 5.
2. Default homelab: pakai **tunnel Cloudflare existing** yang connector-nya sudah berjalan sebagai service host (`cloudflared.service`).
3. Route ke origin `http://127.0.0.1:9001` (HTTP, bukan HTTPS). Path kosong (`/`). Ini dipakai karena connector host tidak berada di Docker network; `mosquitto:9001` tidak resolve dari host.
4. Compose mem-bind `9001` hanya ke loopback host (`127.0.0.1:9001:9001`). Port `1883` tetap tidak dipublish. Jangan expose `9001` ke `0.0.0.0`/LAN.
5. Pastikan WebSocket upgrade aktif.
6. Samakan path di tiga titik: Mosquitto listener, tunnel route, dan firmware. Default `MQTT_WS_PATH=/`; jangan menambahkan `/mqtt`. Nilai ini harus bisa diubah via environment/konfigurasi tunnel tanpa mengubah source.
7. Jangan pasang Cloudflare Access login UI untuk endpoint device.
8. Pastikan **tidak ada connector duplikat/asing** pada tunnel yang sama. Connector ganda dapat menyebabkan 502 intermiten. Jika isolasi penuh dibutuhkan, gunakan tunnel/token MQTT khusus + profil docker cloudflared.

**Output:** `wss://<host>:443/<path>` siap dipakai firmware melalui tunnel existing yang stabil.

### WP1.4 — Uji konektivitas

Uji yang direncanakan:

1. Dari container internal: `mosquitto_pub/sub` via `mqtt://mosquitto:1883` dengan credential backend.
2. Dari jaringan eksternal: MQTT client WSS ke `wss://mqtt.wahidaziz.space:443/` (path dari `MQTT_WS_PATH`).
3. Negative test: anonymous connection ditolak.
4. Negative test: password salah ditolak.
5. ACL test: user `spb-001` tidak bisa publish/subscribe topic `spb-002`.
6. Retained test: publish status retained boleh; publish command retained harus ditolak oleh kebijakan aplikasi/worker (ACL broker bisa diimbangi dengan test contract).
7. Broker restart → worker/client reconnect otomatis (diuji lebih lanjut Phase 3).

---

## 4. File/direktori yang akan dibuat saat implementasi

```text
docker-compose.yml
infra/mosquitto/mosquitto.conf
infra/mosquitto/acl.example
infra/mosquitto/passwords.example
infra/cloudflared/config.example.yml
.env.example                    (diperbarui: MQTT/tunnel vars)
docs/architecture.md            (diperbarui topologi jaringan)
```

File passwords asli, token tunnel, dan credential tidak boleh masuk repository.

---

## 5. Verifikasi & test

| Test | Ekspektasi |
|---|---|
| Internal TCP connect | Berhasil dengan credential backend |
| External WSS connect | Berhasil via `wss://mqtt.wahidaziz.space:443/` |
| Anonymous | Ditolak |
| Wrong password | Ditolak |
| ACL device A → device B | Tidak ada pesan terkirim/diterima; SUBACK 3.1.1 bisa tetap 0, jadi uji pengiriman aktual |
| WebSocket upgrade | Handshake sukses, MQTT CONNECT sukses |
| Retained command | Tidak ada command unlock retained |
| Log scan | Tidak ada OTP/secret di log broker |

Tool yang direncanakan: `mosquitto_pub`, `mosquitto_sub`, MQTT.js CLI/client WSS, `docker compose config`.

Verifikasi internal yang sudah dijalankan di homelab pada 20 Des 2026:

- `pnpm verify`: build/typecheck lolos; 4 file test, 20 test lolos. `pnpm lint` lolos.
- Positive: backend → device diterima; `commands/sync/request` device → backend diterima.
- Negative: anonymous dan wrong password ditolak saat CONNECT; publish lintas device dan subscribe lintas device tidak menghasilkan pengiriman pesan; tidak ada retained command.
- WebSocket internal `ws://mosquitto:9001/`: HTTP 101, `Sec-WebSocket-Accept` valid, CONNACK `0x00`, PUBACK QoS 1, retain bit `false`.
- Scan log broker: tidak ditemukan OTP, password, atau token.

Gate WSS eksternal belum dijalankan karena owner akan membuat tunnel dan route `mqtt.wahidaziz.space -> http://mosquitto:9001` melalui dashboard Cloudflare.

---

## 6. Definition of Done / gate keluar

- [x] Listener TCP internal tidak dipublikasikan ke internet.
- [x] Listener WebSocket hanya reachable oleh cloudflared/internal network.
- [x] Anonymous access nonaktif (NFR-02).
- [x] Username/password unik per device dan backend terpisah.
- [x] ACL per device lolos positive dan negative test (uji pengiriman aktual, bukan SUBACK).
- [ ] WSS eksternal lolos dari luar jaringan (AC-06, NFR-01) — menunggu token/route Cloudflare.
- [x] Path WebSocket konsisten (`MQTT_WS_PATH=/` default) dan dapat diubah tanpa hardcode.
- [x] Konfigurasi sensitif berasal dari secret/volume, bukan source.
- [x] Health check broker tersedia.

---

## 7. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Path WS mismatch | ESP32 tidak bisa connect | checklist 3 titik: mosquitto/tunnel/firmware |
| Sertifikat tidak trusted | TLS gagal | CA bundle disiapkan di Phase 2; tidak pakai insecure mode |
| Port internal terbuka | Ekspos broker | review `ports:` compose; expose hanya via network internal |
| Cloudflare Access aktif | Device tidak bisa auth | pastikan tidak dipasang di hostname MQTT device |
| Persistence menyimpan stale command | Command replay | command non-retained + expiry + firmware rejection |

---

## 8. Rollback

Hentikan stack `cloudflared`/`mosquitto`, hapus volume konfigurasi yang salah, kembalikan `docker-compose.yml` ke versi sebelumnya. Karena belum ada transaksi pada fase ini, rollback tidak berdampak pada data bisnis.
