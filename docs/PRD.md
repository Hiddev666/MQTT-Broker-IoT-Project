# Product Requirements Document (PRD)
# Smart Package Box

| Metadata | Value |
|---|---|
| Nama proyek | Smart Package Box |
| Jenis dokumen | Product Requirements Document (PRD) + Technical Implementation Brief |
| Versi dokumen | 1.0.0 |
| Tanggal | 18 Desember 2026 |
| Status | Draft teknis — siap menjadi acuan implementasi awal, dengan beberapa keputusan hardware/operasional masih terbuka |
| Target pembaca | Code AI Agent, firmware engineer, backend engineer, frontend engineer, dan project owner |
| Bahasa | Indonesia |

---

## 0. Instruksi untuk Code AI Agent

Dokumen ini adalah sumber kebenaran utama (single source of truth) untuk implementasi Smart Package Box.

### 0.1 Aturan pengerjaan

1. Baca seluruh PRD sebelum membuat atau mengubah kode.
2. Jangan langsung menghasilkan seluruh aplikasi dalam satu langkah. Implementasikan per fase dan pastikan setiap fase dapat dijalankan serta diuji.
3. Pertahankan pemisahan tanggung jawab antara firmware ESP32, MQTT broker, backend API, dashboard, database, dan WhatsApp notification worker.
4. Gunakan TypeScript dan ESM untuk aplikasi Node.js. Terapkan validasi input/runtime schema pada API dan pesan MQTT; jangan hanya mengandalkan type checking TypeScript.
5. Jangan menaruh credential, OTP plaintext, session WhatsApp, private key, atau secret lain di repository.
6. Jangan menganggap pesan MQTT pasti hanya diterima sekali. Rancang handler idempotent karena QoS 1 dapat menghasilkan pesan duplikat.
7. Jangan menggunakan retained message untuk perintah membuka atau mengunci pintu.
8. Jika informasi belum ditentukan, gunakan nilai default yang ditandai sebagai konfigurasi sementara, bukan hardcode tersembunyi. Catat asumsi pada README dan `.env.example`.
9. Jangan mengubah state transaksi hanya berdasarkan pesan yang belum tervalidasi. Validasi device, transaction ID, state saat ini, event ID, timestamp, dan skema payload.
10. Jangan mengaktifkan relay/solenoid hanya karena ESP32 menerima OTP yang tampak benar. Backend harus memberikan perintah akses yang sah.
11. Jangan mengirim notifikasi “paket diterima” sebelum server menerima event penyelesaian yang valid dan status pintu sesuai aturan.
12. Jika implementasi aktual memerlukan perubahan arsitektur, jelaskan alasan, risiko, dan migrasinya sebelum mengubah kontrak API/MQTT.

### 0.2 Urutan prioritas keputusan

Jika terjadi konflik, ikuti urutan berikut:

1. Keamanan fisik dan keamanan akses pintu.
2. Kontrak dan aturan bisnis dalam PRD.
3. Konsistensi database dan idempotensi transaksi.
4. Reliabilitas komunikasi MQTT/WSS.
5. Kemudahan operasional dan pengalaman pengguna.
6. Optimasi performa dan kosmetik UI.

### 0.3 Definition of Done umum

Fitur dianggap selesai jika:

- implementasi memenuhi requirement ID terkait;
- memiliki validasi input dan penanganan error;
- memiliki log yang berguna tanpa membocorkan secret/OTP;
- memiliki test yang relevan;
- dapat dijalankan melalui instruksi repository;
- konfigurasi sensitif berasal dari environment/secret, bukan source code;
- dokumentasi teknis dan `.env.example` diperbarui.

---

## 1. Ringkasan Produk

Smart Package Box adalah kotak penyimpanan paket pintar yang memungkinkan kurir meletakkan paket ketika pemilik rumah tidak berada di tempat. Pemilik membuat OTP melalui web dashboard dan menyampaikan kode tersebut kepada kurir. Kurir memasukkan OTP melalui keypad 4x4 pada perangkat. Setelah backend memvalidasi OTP, ESP32 menerima perintah untuk membuka kunci solenoid. Kurir meletakkan paket di dalam box, menekan tombol/menu selesai, kemudian menutup pintu. Sensor pintu mendeteksi kondisi tertutup dan firmware mengaktifkan mekanisme penguncian.

Setelah proses pengiriman selesai, ESP32 mengirimkan data transaksi (terutama berat paket, kondisi pintu, kondisi aktuator/kunci, waktu, dan identitas perangkat) ke backend melalui MQTT over WebSocket Secure (WSS). Backend memvalidasi event, menyimpan riwayat ke database, lalu membuat notifikasi WhatsApp untuk pemilik menggunakan Baileys.

### 1.1 Tujuan utama

- Memungkinkan kurir menitipkan paket tanpa pemilik harus hadir.
- Membatasi akses box menggunakan OTP sekali pakai dan memiliki masa berlaku.
- Membuat proses buka/tutup kunci terkontrol dan tercatat.
- Mendeteksi adanya paket dan mengukur berat paket dengan load cell.
- Mengetahui kondisi pintu menggunakan sensor fisik.
- Mengirim notifikasi WhatsApp setelah transaksi dinyatakan selesai dan valid.
- Memungkinkan pemilik memantau status perangkat dan riwayat pengiriman melalui web dashboard.

### 1.2 Prinsip desain

- **Backend-authoritative:** backend adalah sumber kebenaran validasi OTP dan status transaksi.
- **Fail-secure:** ketika koneksi atau validasi tidak tersedia, perangkat tidak boleh membuka pintu.
- **Physical-state-aware:** firmware harus menggunakan sensor pintu fisik, bukan hanya menganggap pintu sudah tertutup karena tombol selesai ditekan.
- **At-least-once safe:** event/perintah yang terkirim berulang tidak boleh menggandakan transaksi, mengirim notifikasi berkali-kali, atau menjalankan aktuator berulang secara tidak aman.
- **Observable:** status perangkat, sensor, broker, dan proses notifikasi dapat diperiksa.
- **Recoverable:** perangkat/server dapat pulih setelah restart tanpa membuka pintu secara otomatis.

---

## 2. Latar Belakang dan Masalah

Pengiriman paket sering kali gagal atau tertunda karena pemilik rumah tidak berada di lokasi ketika kurir tiba. Menitipkan paket ke tetangga atau meletakkannya di depan rumah memiliki risiko kehilangan, kerusakan, atau akses oleh pihak yang tidak berwenang.

Smart Package Box menyediakan lokasi penyimpanan yang terkunci. OTP memberikan akses sementara kepada kurir, sensor berat membantu mencatat paket yang dititipkan, sensor pintu mengonfirmasi aktivitas pintu, dan WhatsApp memberikan informasi kepada pemilik.

---

## 3. Ruang Lingkup

### 3.1 In Scope — Fitur versi pertama (MVP)

1. Web dashboard pemilik dengan autentikasi.
2. Pembuatan OTP untuk satu perangkat/box.
3. OTP enam digit, sekali pakai, mempunyai masa berlaku, dan mempunyai batas percobaan.
4. Input OTP melalui keypad 4x4.
5. Validasi OTP oleh backend melalui komunikasi MQTT.
6. Perintah buka kunci dari backend ke ESP32 setelah OTP valid.
7. Pembacaan kondisi pintu menggunakan reed switch/door contact sensor.
8. Pembacaan berat paket menggunakan load cell dan HX711.
9. Menu/tombol selesai melalui keypad.
10. Prosedur penutupan pintu dan penguncian setelah sensor mendeteksi pintu tertutup.
11. Pengiriman telemetry dan event transaksi melalui MQTT over WSS.
12. Penyimpanan transaksi, event penting, dan notifikasi di PostgreSQL.
13. Notifikasi WhatsApp kepada nomor pemilik melalui Baileys setelah transaksi selesai dan tervalidasi.
14. Riwayat pengiriman dan status perangkat di dashboard.
15. Deployment seluruh layanan server menggunakan Docker Compose di Ubuntu Server homelab.
16. Akses eksternal MQTT WSS dan dashboard melalui Cloudflare Tunnel.
17. Logging, reconnect, error handling, dan pemulihan setelah koneksi/perangkat restart.

### 3.2 Out of Scope — Tidak wajib untuk MVP

- Aplikasi Android/iOS native.
- Pembayaran atau integrasi marketplace/kurir.
- Pengenalan wajah, kamera, atau penyimpanan foto paket.
- Penimbangan multi-paket secara terpisah dalam satu sesi.
- Integrasi WhatsApp Cloud API resmi.
- Multi-user dengan role kompleks (admin, keluarga, kurir, dan sebagainya).
- Remote unlock langsung dari dashboard tanpa OTP. Fitur ini sengaja tidak disertakan pada MVP demi mengurangi risiko akses jarak jauh.
- Firmware update OTA. Dapat direncanakan sebagai fase lanjutan.
- Kontrol motor untuk menutup pintu otomatis. Solenoid hanya berfungsi sebagai mekanisme kunci; kurir tetap menutup pintu secara fisik.

---

## 4. Aktor dan Hak Akses

| Aktor | Tanggung jawab | Hak akses |
|---|---|---|
| Pemilik rumah | Membuat OTP, menyampaikan OTP ke kurir, memantau transaksi | Login dashboard, membuat/membatalkan OTP yang belum digunakan, melihat riwayat dan status, mengatur nomor WhatsApp |
| Kurir | Memasukkan OTP, meletakkan paket, menutup box, menandai proses selesai | Interaksi fisik melalui keypad; tidak memiliki akses dashboard/API |
| ESP32 Smart Box | Mengelola keypad, sensor, load cell, dan aktuator | Publish event pada topic miliknya dan subscribe command yang diizinkan |
| Backend/API | Validasi, orkestrasi transaksi, dan penyimpanan | Sumber kebenaran aturan bisnis dan status transaksi |
| MQTT broker | Pengiriman pesan antar perangkat dan backend | Transport pesan; bukan sumber kebenaran transaksi |
| Notification worker | Mengirim notifikasi WhatsApp | Mengirim notifikasi berdasarkan transaksi yang sudah dinyatakan selesai |

---

## 5. Asumsi Awal dan Keputusan yang Belum Final

Nilai pada tabel berikut merupakan baseline untuk implementasi awal. Nilai yang berhubungan dengan keamanan atau karakteristik hardware harus dapat dikonfigurasi dan diuji sebelum box dipakai sungguhan.

| Area | Asumsi baseline | Status |
|---|---|---|
| Jumlah perangkat | Satu Smart Package Box untuk MVP, tetapi desain mendukung banyak device ID | Asumsi |
| OTP | Enam digit numerik, sekali pakai | Baseline |
| Masa berlaku OTP | 5 menit sejak dibuat | Default sementara, configurable |
| Maksimum percobaan | 5 kali per OTP/transaksi | Default sementara, configurable |
| Cooldown keypad | 60 detik setelah batas percobaan tercapai | Default sementara, configurable |
| Unlock window | 20 detik untuk mulai membuka pintu; jika pintu tetap tertutup, perangkat dapat kembali mengunci dengan aman | Default sementara, wajib diuji dengan solenoid aktual |
| Finish key | Tombol `A` pada keypad menjadi pilihan menu “Selesai” | Default sementara, configurable |
| Keypad | Key `#` untuk submit/konfirmasi; `*` untuk clear/back | Baseline |
| Sensor pintu | Reed switch/door contact sensor wajib untuk mengetahui pintu terbuka/tertutup | Wajib dikonfirmasi dan dipasang |
| Sensor berat | Load cell + HX711 | Sesuai brief |
| Ambang berat paket | Nilai awal 20 gram di atas tare, dapat diubah setelah pengujian | Default sementara, configurable |
| Stabilitas berat | Pembacaan stabil selama minimal 2 detik sebelum diterima | Default sementara, configurable |
| Notifikasi | Dikirim ke nomor WhatsApp pemilik | Asumsi; nomor disimpan pada konfigurasi aman |
| Pengiriman OTP ke kurir | Pemilik melihat OTP di dashboard lalu menyampaikan secara manual | Asumsi; dashboard tidak otomatis mengirim OTP ke kurir pada MVP |
| Firmware | ESP-IDF dengan komponen ESP-MQTT direkomendasikan untuk WSS | Rekomendasi teknis |
| Database | PostgreSQL | Rekomendasi teknis |
| Domain MQTT | Contoh: `mqtt.wahidaziz.space` | Contoh; sesuaikan DNS/tunnel aktual |
| Dashboard | Contoh: `smartbox.wahidaziz.space` | Contoh; sesuaikan DNS/tunnel aktual |
| Unit berat | Gram | Baseline |

**Penting:** sistem tidak boleh menyatakan pintu “terkunci secara fisik” hanya berdasarkan status output relay. Tanpa sensor posisi kunci, backend hanya dapat menyatakan bahwa perintah/status aktuator penguncian telah diberikan dan pintu terdeteksi tertutup. Untuk verifikasi kunci fisik, tambahkan microswitch/lock-position sensor.

---

## 6. Alur Bisnis End-to-End

### 6.1 Alur normal

1. Perangkat menyala, melakukan self-check, menginisialisasi keypad, reed switch, HX711, relay driver, dan koneksi Wi-Fi.
2. ESP32 tersambung ke MQTT broker melalui WSS menggunakan kredensial khusus perangkat.
3. ESP32 mengirim status online dan telemetry awal. Pintu harus terdeteksi tertutup dan status aktuator harus berada pada kondisi aman sebelum perangkat menampilkan status siap.
4. Pemilik membuka web dashboard dan login.
5. Pemilik memilih perangkat/box dan menekan tombol **Buat OTP**.
6. Backend memastikan tidak ada transaksi aktif yang bertentangan, membuat transaction ID, menghasilkan OTP kriptografis enam digit, menyimpan hash OTP dan waktu kedaluwarsa, lalu mengembalikan OTP plaintext sekali kepada dashboard.
7. Dashboard menampilkan OTP, hitung mundur masa berlaku, dan instruksi agar pemilik menyampaikan kode kepada kurir. OTP tidak ditampilkan kembali dari database setelah pembuatan.
8. Kurir tiba dan memasukkan enam digit melalui keypad. `*` menghapus input; `#` mengirimkan kode untuk diverifikasi.
9. ESP32 membuat `requestId` unik dan mengirim permintaan verifikasi ke topic event OTP. OTP tidak boleh dicetak ke serial log.
10. Backend menerima pesan, memverifikasi device ID, transaction ID aktif, masa berlaku OTP, jumlah percobaan, dan hash OTP.
11. Jika OTP salah, backend mengirim respons penolakan. ESP32 menampilkan pesan singkat dan tetap mengunci pintu.
12. Jika OTP kedaluwarsa, dibatalkan, telah dipakai, atau perangkat tidak berada pada state yang sesuai, backend menolak permintaan.
13. Jika OTP valid, backend menandai OTP sebagai terpakai secara atomik dan menerbitkan perintah `UNLOCK` yang berumur pendek serta terikat pada transaction ID.
14. ESP32 memverifikasi format, device ID, transaction ID, command ID, dan masa berlaku perintah. Jika valid dan device state aman, ESP32 mengaktifkan relay driver sesuai konfigurasi hardware.
15. ESP32 mengirim event acknowledgment dan menunggu sensor mendeteksi pintu terbuka.
16. Setelah akses diberikan dan sebelum paket diletakkan, firmware melakukan tare pada load cell saat box kosong dan pembacaan stabil. Jika tidak dapat memastikan box kosong/stabil, firmware melaporkan error dan tidak mengklaim berat paket valid.
17. Kurir meletakkan paket di dalam box.
18. ESP32 terus membaca berat. Pembacaan yang dikirim sebagai final harus melewati filter dan kriteria stabilitas.
19. Kurir menekan `A` untuk memilih menu **Selesai**.
20. ESP32 memeriksa bahwa transaksi sedang aktif, load cell tidak overload, berat stabil, nilai berat memenuhi ambang minimum, dan sensor tidak menunjukkan kondisi hardware error.
21. ESP32 mengirim `finish-request` beserta nilai berat final, status stabilitas, kondisi pintu, transaction ID, dan request ID.
22. Backend memvalidasi state transaksi dan data final. Jika tidak valid, backend mengirim penolakan; perangkat tetap memberi kesempatan memperbaiki kondisi dan tidak menyatakan transaksi selesai.
23. Jika valid, backend mengirim respons bahwa proses dapat dilanjutkan ke penutupan pintu.
24. ESP32 menampilkan instruksi **Tutup pintu**. Kurir menutup pintu secara fisik.
25. Reed switch mendeteksi pintu tertutup. Firmware melakukan debounce dan memastikan kondisi tertutup stabil.
26. ESP32 mengaktifkan mekanisme penguncian sesuai konfigurasi relay/solenoid. Jangan mengunci jika sensor masih menyatakan pintu terbuka.
27. Firmware mengirim event `delivery/completed` berisi berat final, door state, lock actuator state, timestamps, transaction ID, dan event ID.
28. Backend memvalidasi event, memastikan belum pernah diproses, mengubah transaksi menjadi `COMPLETED`, menyimpan data final, dan membuat notification outbox record.
29. Notification worker mengambil notifikasi pending dan mengirim pesan WhatsApp melalui Baileys.
30. Worker menyimpan hasil pengiriman (sent/failed/retry) dan dashboard memperbarui status notifikasi.
31. Dashboard menampilkan transaksi selesai, berat paket, waktu penerimaan, status pintu, status aktuator, dan status notifikasi.

### 6.2 Alur OTP tidak valid

1. ESP32 mengirim permintaan verifikasi.
2. Backend menolak dengan alasan `INVALID_OTP` atau `EXPIRED_OTP`.
3. Percobaan dihitung secara atomik di backend.
4. ESP32 menampilkan pesan umum seperti “Kode salah atau kedaluwarsa”. Jangan mengungkap detail sensitif yang memudahkan enumerasi.
5. Pintu tetap terkunci.
6. Setelah batas percobaan, OTP dinonaktifkan dan keypad masuk cooldown sesuai konfigurasi.

### 6.3 Alur koneksi terputus

- Jika MQTT/WSS terputus sebelum OTP diverifikasi, ESP32 tidak boleh membuka pintu.
- Jika koneksi terputus saat pintu terbuka, firmware tidak boleh melakukan unlock tambahan. Perangkat tetap mengikuti aturan keselamatan lokal; jika proses finish telah dimulai dan reed switch mendeteksi pintu tertutup, firmware boleh mengaktifkan penguncian lokal sesuai kebijakan fail-secure yang telah diuji.
- Saat reconnect, ESP32 mengirim status dan telemetry terbaru serta meminta sinkronisasi state transaksi.
- Perintah unlock lama yang sudah kedaluwarsa harus ditolak.
- Jangan memutar ulang retained command untuk membuka pintu.

### 6.4 Alur listrik mati/restart

- Saat startup, output relay harus diinisialisasi ke kondisi aman sebelum koneksi network dimulai.
- Boot tidak boleh memicu pulse unlock.
- Firmware membaca sensor pintu dan memuat metadata transaksi lokal yang diperlukan untuk recovery.
- Backend menjadi sumber kebenaran transaksi; firmware melakukan sinkronisasi sebelum menerima akses baru.
- Jika status fisik atau state transaksi tidak dapat dipastikan, tampilkan kondisi error dan jangan membuka pintu.
- Sediakan mechanical override/emergency access secara fisik di luar sistem elektronik.

---

## 7. State Machine

### 7.1 State transaksi backend

| State | Makna | Transisi yang diizinkan |
|---|---|---|
| `OTP_ISSUED` | OTP dibuat dan belum digunakan | `ACCESS_GRANTED`, `EXPIRED`, `CANCELLED`, `LOCKED_OUT` |
| `ACCESS_GRANTED` | OTP valid dan perintah unlock diterbitkan | `DOOR_OPEN`, `ACCESS_TIMEOUT`, `FAILED` |
| `DOOR_OPEN` | Sensor/event menunjukkan pintu terbuka | `FINISH_REQUESTED`, `EXPIRED/ABANDONED`, `FAILED` |
| `FINISH_REQUESTED` | Kurir menekan selesai dan data berat dikirim | `WAITING_DOOR_CLOSE`, `REJECTED/DOOR_OPEN` |
| `WAITING_DOOR_CLOSE` | Data diterima; sistem menunggu pintu tertutup | `LOCKING`, `FAILED` |
| `LOCKING` | Perangkat menjalankan perintah penguncian | `COMPLETED`, `LOCK_FAILED` |
| `COMPLETED` | Event akhir valid dan data tersimpan | `NOTIFICATION_PENDING` |
| `NOTIFICATION_PENDING` | Menunggu pengiriman WhatsApp | `NOTIFIED`, `NOTIFICATION_FAILED` |
| `NOTIFIED` | WhatsApp berhasil dikirim | Terminal |
| `EXPIRED` | OTP kedaluwarsa sebelum digunakan | Terminal |
| `CANCELLED` | Pemilik membatalkan OTP sebelum digunakan | Terminal |
| `LOCKED_OUT` | Percobaan OTP melewati batas | Terminal |
| `ACCESS_TIMEOUT` | Akses diberikan tetapi pintu tidak dibuka dalam waktu yang ditentukan | Terminal/penutupan aman |
| `LOCK_FAILED` | Proses mengunci gagal atau status tidak aman | Perlu perhatian pemilik |
| `FAILED` | Transaksi gagal karena kondisi yang tidak dapat dipulihkan otomatis | Perlu perhatian pemilik |

Status notifikasi idealnya disimpan pada entitas notification, bukan mengubah state fisik pengiriman dari `COMPLETED` menjadi gagal. Kegagalan WhatsApp tidak membatalkan fakta bahwa paket telah masuk.

### 7.2 State firmware ESP32

```mermaid
stateDiagram-v2
    [*] --> BOOT_SAFE
    BOOT_SAFE --> CONNECTING: self-check aman
    CONNECTING --> IDLE_LOCKED: MQTT/WSS connected + sync sukses
    CONNECTING --> OFFLINE_LOCKED: koneksi gagal
    OFFLINE_LOCKED --> CONNECTING: reconnect
    IDLE_LOCKED --> OTP_INPUT: digit mulai dimasukkan
    OTP_INPUT --> OTP_VERIFYING: tombol #
    OTP_VERIFYING --> IDLE_LOCKED: OTP ditolak
    OTP_VERIFYING --> UNLOCKING: command grant valid
    UNLOCKING --> WAITING_DOOR_OPEN: aktuator unlock
    WAITING_DOOR_OPEN --> PACKAGE_LOADING: reed switch open
    WAITING_DOOR_OPEN --> IDLE_LOCKED: unlock timeout + pintu tetap closed
    PACKAGE_LOADING --> FINISH_CHECK: tombol A
    FINISH_CHECK --> PACKAGE_LOADING: berat tidak valid / request ditolak
    FINISH_CHECK --> WAITING_DOOR_CLOSE: backend menerima finish request
    WAITING_DOOR_CLOSE --> LOCKING: reed switch closed stabil
    LOCKING --> COMPLETED: event final publish/ack
    COMPLETED --> IDLE_LOCKED: transaksi disinkronkan
    PACKAGE_LOADING --> RECOVERY_REQUIRED: fault/restart ambiguity
    WAITING_DOOR_CLOSE --> RECOVERY_REQUIRED: sensor fault
    RECOVERY_REQUIRED --> CONNECTING: recovery check
```

**Catatan:** state diagram merupakan baseline. Implementasi boleh memecah state menjadi lebih rinci, tetapi transisi yang dapat membuka pintu harus tetap melalui command backend yang valid.

---

## 8. Arsitektur Sistem

### 8.1 Arsitektur logis

```mermaid
flowchart LR
    Owner[Owner / Browser]
    Courier[Courier]
    ESP[ESP32 Smart Box\nKeypad + HX711 + Reed Switch + Relay]
    CF[Cloudflare Edge + Tunnel]
    MQTT[Mosquitto Broker\nMQTT 1883 internal\nWebSocket 9001 internal]
    API[Express API]
    Worker[MQTT Worker]
    DB[(PostgreSQL)]
    WA[WhatsApp Notification Worker\nBaileys]
    WhatsApp[WhatsApp]

    Owner -->|HTTPS| CF
    CF -->|HTTP internal| API
    ESP <-->|WSS 443| CF
    CF <-->|WebSocket origin| MQTT
    API <-->|Internal MQTT| MQTT
    Worker <-->|Internal MQTT| MQTT
    API <--> DB
    Worker <--> DB
    WA <--> DB
    WA -->|Baileys connection| WhatsApp
    Courier -->|Keypad / physical door| ESP
    Worker -->|validated events| DB
```

### 8.2 Komponen backend

**A. Web Dashboard**
- Rekomendasi: React + Vite + TypeScript.
- Menyediakan login, pembuatan OTP, status transaksi, riwayat, status perangkat, dan status WhatsApp.
- Tidak menyimpan MQTT credential di browser.
- Tidak berkomunikasi langsung dengan Mosquitto. Semua operasi melalui HTTPS API.

**B. REST API**
- Rekomendasi: Node.js Active LTS + Express.js + TypeScript + ESM.
- Validasi request menggunakan Zod atau library schema validation sejenis.
- Mengurus auth owner, OTP, transaksi, device metadata, status, history, serta pengelolaan notification.
- Menulis record dan outbox secara transactional ke PostgreSQL.
- Tidak perlu mempertahankan koneksi MQTT dalam proses HTTP request.

**C. MQTT Worker / Bridge**
- Service Node.js terpisah menggunakan package `mqtt`.
- Terhubung ke Mosquitto melalui jaringan internal Docker pada listener TCP internal.
- Subscribe event ESP32 dan memvalidasi payload.
- Menerbitkan command hasil keputusan backend.
- Memastikan idempotensi menggunakan `messageId`/`eventId`.
- Memproses outbox perintah supaya perintah yang gagal publish dapat dicoba ulang dengan aturan expiry.

**D. WhatsApp Notification Worker**
- Service Node.js terpisah untuk koneksi Baileys.
- Mengambil notification outbox dari PostgreSQL.
- Mempertahankan auth state pada Docker volume persisten dengan akses file terbatas.
- Mengelola QR/pairing, reconnect, retry, dan deduplikasi notifikasi.
- Tidak membuat transaksi menjadi gagal hanya karena WhatsApp sementara offline.

**E. PostgreSQL**
- Menyimpan user, device, delivery transaction, device event, audit log, dan notification outbox.
- Data harus tetap ada setelah container restart.
- Memiliki backup terjadwal.

**F. Mosquitto**
- Menjadi message broker MQTT.
- Listener internal TCP untuk komunikasi service di Docker network.
- Listener WebSocket untuk koneksi ESP32 eksternal melalui Cloudflare Tunnel.
- Autentikasi dan ACL wajib; anonymous access dinonaktifkan.

**G. Cloudflare Tunnel**
- Menyediakan hostname publik HTTPS/WSS tanpa port forwarding langsung ke homelab.
- Route hostname MQTT ke listener WebSocket Mosquitto.
- Route dashboard/API ke service web/API.
- Port MQTT TCP internal tidak dipublikasikan langsung ke internet.

### 8.3 Stack teknologi yang direkomendasikan

| Layer | Teknologi | Catatan |
|---|---|---|
| Firmware | ESP-IDF + ESP-MQTT | Pilihan utama karena native mendukung MQTT over WSS dan kontrol event/task ESP32 |
| Hardware interface | GPIO, Keypad matrix, HX711, reed switch, relay driver | Pin mapping dan wiring final mengikuti board serta modul aktual |
| Dashboard | React + Vite + TypeScript | SPA responsif |
| Backend API | Node.js + Express + TypeScript + ESM | REST API |
| Runtime validation | Zod | Validasi API dan payload MQTT |
| ORM | Prisma | Schema dan migration |
| Database | PostgreSQL | Data transaksi dan outbox |
| MQTT client backend | MQTT.js (`mqtt`) | Komunikasi internal ke broker |
| MQTT broker | Eclipse Mosquitto | Listener TCP internal + WebSocket |
| Notification | Baileys | WhatsApp Web socket library, tidak resmi dari WhatsApp |
| Container | Docker + Docker Compose | Deployment homelab |
| Public ingress | Cloudflare Tunnel (`cloudflared`) | HTTPS dan WSS |
| Test | Vitest/Jest, Supertest, test firmware/hardware | Sesuaikan package dan framework yang dipilih |

### 8.4 Topologi Docker yang disarankan

Service minimum:

- `mosquitto`
- `postgres`
- `api`
- `mqtt-worker`
- `notification-worker`
- `web` (dapat juga dibuild menjadi static asset dan disajikan melalui web server)
- `cloudflared`

Semua service internal memakai Docker network khusus. Hanya service yang memang perlu diakses dari host atau tunnel yang diberi port mapping. Jangan mempublikasikan port `1883` ke internet. Listener WebSocket Mosquitto `9001` sebaiknya hanya dapat dijangkau oleh `cloudflared` melalui Docker network; tidak perlu dibuka pada router.

Contoh pemetaan konseptual:

| Hostname publik | Origin/service internal | Keterangan |
|---|---|---|
| `mqtt.wahidaziz.space` | `http://mosquitto:9001` | Cloudflare menerima WSS; origin diarahkan ke listener WebSocket Mosquitto |
| `smartbox.wahidaziz.space` | `http://web:3000` atau reverse proxy internal | Dashboard |
| API | path `/api` pada hostname dashboard atau hostname terpisah | Direkomendasikan same-origin untuk MVP |

Hostname di atas hanya contoh. Gunakan hostname yang benar-benar dikonfigurasi pada Cloudflare Tunnel.

---

## 9. Ketentuan MQTT over WSS dan Cloudflare Tunnel

### 9.1 Koneksi perangkat

- ESP32 menggunakan `wss://mqtt.wahidaziz.space:<port-default-443>/<path-yang-dikonfigurasi>`.
- Default HTTPS/WSS port publik adalah 443.
- MQTT broker menerima protokol WebSocket pada listener internal (contoh port `9001`).
- Cloudflare Tunnel mengarahkan hostname publik ke service Mosquitto listener WebSocket.
- Path WebSocket harus konsisten antara Mosquitto, Cloudflare routing, dan konfigurasi firmware. Jangan menambahkan path `/mqtt` jika listener yang dipakai tidak dikonfigurasi untuk path tersebut.
- TLS certificate harus diverifikasi oleh ESP32. Jangan menggunakan mode insecure atau menonaktifkan validasi sertifikat hanya untuk mengatasi error koneksi.

### 9.2 Listener broker

Mosquitto harus mengonfigurasi sekurang-kurangnya dua listener terpisah:

1. Listener MQTT TCP internal untuk API/worker di Docker network.
2. Listener WebSocket untuk ESP32 yang diteruskan oleh Cloudflare Tunnel.

Nama port internal dapat menggunakan `1883` untuk TCP dan `9001` untuk WebSocket, tetapi keduanya tidak boleh diasumsikan sebagai port publik.

Konfigurasi wajib:

- `allow_anonymous false` atau padanan per-listener yang sesuai.
- password/authentication backend dan device.
- ACL topic per device.
- persistence aktif untuk broker bila diperlukan.
- log connection, authentication failure, dan disconnect tanpa mencatat OTP payload.
- batasi ukuran pesan dan jumlah koneksi sesuai kebutuhan.

### 9.3 Cloudflare Tunnel

- Buat public hostname untuk WSS yang diarahkan ke origin WebSocket Mosquitto.
- Gunakan Cloudflare Tunnel, bukan port forwarding router, untuk akses dari luar jaringan.
- Pastikan Cloudflare mendukung WebSocket upgrade pada konfigurasi hostname tersebut.
- Jangan menganggap Cloudflare Tunnel menggantikan autentikasi MQTT. Broker tetap harus mewajibkan kredensial dan ACL.
- Jangan menempatkan browser login Cloudflare Access di depan endpoint ESP32 kecuali firmware/client memang dapat memenuhi mekanisme autentikasi Access yang dipilih. Untuk MVP, gunakan MQTT username/password unik per device dan ACL ketat.
- Batasi akses dashboard/API dengan autentikasi aplikasi.

### 9.4 Keepalive dan reconnect

- MQTT keepalive awal: 30 detik (dapat dikonfigurasi setelah tes jaringan).
- Reconnect exponential backoff dengan jitter, misalnya mulai 1–2 detik dan maksimum 30–60 detik.
- Setelah reconnect, publish status online, telemetry terbaru, dan request sinkronisasi transaksi.
- Jangan menganggap WebSocket tersambung berarti MQTT CONNECT dan SUBSCRIBE sudah berhasil. Setiap tahap harus dilacak.
- Perangkat tidak menerima transaksi baru sampai proses MQTT connect, subscribe, dan sinkronisasi state berhasil.

### 9.5 QoS dan retained message

| Jenis pesan | QoS rekomendasi | Retained |
|---|---:|---|
| OTP verification request | 1 | Tidak |
| Access grant/reject command | 1 | Tidak |
| Finish request/result | 1 | Tidak |
| Delivery completed event | 1 | Tidak |
| Telemetry berkala | 0 atau 1 | Tidak |
| Device status/availability | 1 | Ya, status terakhir saja |
| Command unlock/lock | 1 | **Tidak boleh** |
| Configuration snapshot | 1 | Opsional, hanya jika desain versioning dan stale config sudah aman |

Semua command harus mempunyai `commandId`, `createdAt`, `expiresAt`, dan transaction binding. Perangkat harus menolak command yang sudah kedaluwarsa atau pernah dieksekusi.

---

## 10. Kontrak Topic MQTT

Gunakan namespace versi agar perubahan payload di masa depan tidak merusak firmware lama.

### 10.1 Pola topic

Prefix:

```text
smartbox/v1/{deviceId}/
```

| Topic | Publisher | Subscriber | Kegunaan |
|---|---|---|---|
| `smartbox/v1/{deviceId}/events/otp/verify-request` | ESP32 | MQTT Worker | Permintaan validasi OTP |
| `smartbox/v1/{deviceId}/commands/access/grant` | Backend | ESP32 | Memberi izin satu transaksi untuk membuka kunci |
| `smartbox/v1/{deviceId}/commands/access/reject` | Backend | ESP32 | Menolak akses |
| `smartbox/v1/{deviceId}/events/access/ack` | ESP32 | MQTT Worker | Konfirmasi command diproses |
| `smartbox/v1/{deviceId}/events/door/state` | ESP32 | MQTT Worker | Perubahan kondisi pintu |
| `smartbox/v1/{deviceId}/events/scale/reading` | ESP32 | MQTT Worker | Pembacaan berat/health load cell |
| `smartbox/v1/{deviceId}/events/delivery/finish-request` | ESP32 | MQTT Worker | Kurir menekan menu selesai |
| `smartbox/v1/{deviceId}/commands/delivery/finish-result` | Backend | ESP32 | Backend menerima/menolak permintaan selesai |
| `smartbox/v1/{deviceId}/events/delivery/completed` | ESP32 | MQTT Worker | Laporan final transaksi |
| `smartbox/v1/{deviceId}/events/device/health` | ESP32 | MQTT Worker | Health, firmware version, RSSI, uptime, sensor state |
| `smartbox/v1/{deviceId}/commands/sync/request` | ESP32 | MQTT Worker | Meminta sinkronisasi state setelah reconnect |
| `smartbox/v1/{deviceId}/commands/sync/response` | Backend | ESP32 | Jawaban sinkronisasi |
| `smartbox/v1/{deviceId}/status` | ESP32/LWT | Dashboard/backend | Availability online/offline; retained |

### 10.2 Envelope standar

Setiap payload JSON minimal memiliki struktur metadata berikut (field khusus event ditambahkan sesuai kebutuhan):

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

Aturan:

- `messageId` unik untuk setiap pesan baru dan dipakai sebagai kunci idempotensi.
- `transactionId` wajib untuk event yang terkait transaksi; `null` hanya untuk health/status umum.
- `sentAt` ISO-8601 UTC. Backend menyimpan `receivedAt` berdasarkan jam server.
- Backend tidak boleh mempercayai `sentAt` perangkat sebagai satu-satunya sumber waktu transaksi.
- Payload harus divalidasi dengan schema runtime.
- Unknown `schemaVersion` harus ditolak atau masuk dead-letter/error log tanpa mengubah state transaksi.

### 10.3 Contoh OTP verification request

```json
{
  "schemaVersion": 1,
  "messageId": "f4f00f2e-0200-4a16-a3f8-92d65c2d5d14",
  "deviceId": "spb-001",
  "transactionId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
  "sentAt": "2026-12-18T05:00:00.000Z",
  "type": "otp.verify.request",
  "data": {
    "requestId": "61d6b50a-7acb-4db8-b568-a7aa1a2b8f4b",
    "otpCode": "123456"
  }
}
```

**Security:** contoh OTP di atas hanyalah contoh dummy. OTP plaintext hanya boleh hidup selama diperlukan untuk proses verifikasi. Jangan menulis payload ini ke log, database event mentah, error tracking, atau dashboard monitoring.

### 10.4 Contoh access grant

```json
{
  "schemaVersion": 1,
  "messageId": "d44da8b4-93a3-41db-8bfe-90aa98bcf8ba",
  "deviceId": "spb-001",
  "transactionId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
  "sentAt": "2026-12-18T05:00:02.000Z",
  "type": "access.grant",
  "data": {
    "commandId": "4f7af50d-3a10-4d11-9bfe-09f93c4a0ca4",
    "action": "UNLOCK",
    "expiresAt": "2026-12-18T05:00:12.000Z"
  }
}
```

ESP32 hanya menjalankan perintah jika:

- topic sesuai device ID miliknya;
- `transactionId` sama dengan transaksi yang sedang ditunggu;
- `commandId` belum pernah diproses;
- `action` merupakan enum yang dikenal;
- `expiresAt` masih berlaku;
- kondisi sensor dan state firmware mengizinkan unlock;
- pesan diterima melalui koneksi broker yang terautentikasi.

### 10.5 Contoh access reject

```json
{
  "schemaVersion": 1,
  "messageId": "a4bd54b7-9d26-4efb-9763-7e40ee1a0e5e",
  "deviceId": "spb-001",
  "transactionId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
  "sentAt": "2026-12-18T05:00:02.000Z",
  "type": "access.reject",
  "data": {
    "requestId": "61d6b50a-7acb-4db8-b568-a7aa1a2b8f4b",
    "reason": "INVALID_OTP",
    "remainingAttempts": 4,
    "message": "Kode tidak valid"
  }
}
```

Reason enum minimal:

- `INVALID_OTP`
- `EXPIRED_OTP`
- `OTP_ALREADY_USED`
- `OTP_LOCKED_OUT`
- `NO_ACTIVE_TRANSACTION`
- `DEVICE_NOT_READY`
- `TRANSACTION_MISMATCH`
- `INTERNAL_ERROR`

### 10.6 Contoh finish request

```json
{
  "schemaVersion": 1,
  "messageId": "53f70a43-2a86-4c82-a4b4-d4c68131f2e4",
  "deviceId": "spb-001",
  "transactionId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
  "sentAt": "2026-12-18T05:05:00.000Z",
  "type": "delivery.finish.request",
  "data": {
    "requestId": "d007b0e6-aed4-4ab9-af1d-85f4c9b71d4e",
    "weightGrams": 850,
    "weightStable": true,
    "stabilityDurationMs": 2500,
    "doorState": "OPEN",
    "scaleState": "READY",
    "overload": false
  }
}
```

### 10.7 Contoh delivery completed

```json
{
  "schemaVersion": 1,
  "messageId": "949a949e-2b89-47cc-9d8a-cac9b06a0f11",
  "deviceId": "spb-001",
  "transactionId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
  "sentAt": "2026-12-18T05:06:00.000Z",
  "type": "delivery.completed",
  "data": {
    "weightGrams": 850,
    "weightStable": true,
    "doorState": "CLOSED",
    "lockActuatorState": "LOCK_COMMAND_APPLIED",
    "lockVerified": false,
    "scaleState": "READY"
  }
}
```

`lockVerified: false` menunjukkan bahwa posisi kunci fisik belum diverifikasi oleh sensor posisi kunci. Backend/dashboard harus membedakan `door closed`, `lock command applied`, dan `lock physically verified`.

### 10.8 Contoh status perangkat

```json
{
  "schemaVersion": 1,
  "messageId": "5c2ab9c6-3e30-48e6-bcb5-920011c2aa6e",
  "deviceId": "spb-001",
  "transactionId": null,
  "sentAt": "2026-12-18T05:06:10.000Z",
  "type": "device.health",
  "data": {
    "firmwareVersion": "0.1.0",
    "uptimeSeconds": 3600,
    "wifiRssi": -58,
    "mqttConnected": true,
    "doorState": "CLOSED",
    "lockActuatorState": "LOCK_COMMAND_APPLIED",
    "scaleState": "READY",
    "deviceState": "IDLE_LOCKED"
  }
}
```

### 10.9 Idempotensi dan ordering

- Backend menyimpan `messageId`/`eventId` yang sudah diproses dengan unique constraint.
- Setiap permintaan OTP dan finish request memiliki `requestId`/idempotency key.
- Command memiliki `commandId`; firmware menyimpan command ID terbaru/processed IDs dengan batas penyimpanan yang wajar.
- Duplicate `delivery.completed` tidak boleh membuat transaksi atau notifikasi kedua.
- Event tidak boleh memundurkan transaksi dari state terminal ke state sebelumnya.
- Bila pesan datang tidak berurutan, backend menggunakan valid transition rules dan transaction row locking/optimistic concurrency.
- Semua pesan command bersifat non-retained.

---

## 11. Aturan Bisnis OTP

### 11.1 Pembuatan OTP

- OTP berupa enam digit numerik, termasuk kemungkinan angka nol di depan.
- Generate menggunakan cryptographically secure random generator dari Node.js `crypto`, bukan `Math.random()`.
- OTP terikat dengan `deviceId` dan `transactionId`.
- Hanya satu OTP aktif per device untuk MVP.
- Pembuatan OTP baru membatalkan OTP sebelumnya yang masih berstatus `OTP_ISSUED`, selama belum ada akses diberikan.
- OTP mempunyai `expiresAt`; default awal 5 menit.
- Backend hanya mengirim plaintext OTP pada response pembuatan yang ditujukan kepada dashboard yang sudah terautentikasi.
- Database menyimpan HMAC/hash OTP, bukan plaintext.
- Gunakan compare yang timing-safe ketika membandingkan hash.
- OTP tidak boleh muncul dalam API history, audit log, MQTT log, serial log, atau pesan error.

### 11.2 Validasi OTP

Backend wajib memeriksa secara atomik:

1. Device terdaftar dan aktif.
2. Ada transaksi aktif untuk device tersebut.
3. Transaction ID pada pesan sesuai.
4. OTP belum kedaluwarsa.
5. OTP belum digunakan.
6. Jumlah percobaan belum melewati batas.
7. Hash OTP cocok.
8. State transaksi mengizinkan pemberian akses.
9. Tidak ada transaksi lain yang sedang menggunakan device.

Jika valid:

- tandai OTP sebagai digunakan dalam transaksi database yang sama dengan perubahan state;
- catat `accessGrantedAt`;
- buat command unlock dengan waktu kedaluwarsa singkat;
- publish command lewat outbox atau mekanisme reliable publish.

Jika invalid:

- increment attempt count dengan operasi atomik;
- bila batas terlampaui, set `LOCKED_OUT`;
- jangan mengirim rincian yang memperlihatkan OTP benar sebagian.

### 11.3 Pembatalan OTP

- Pemilik dapat membatalkan OTP yang belum digunakan dari dashboard.
- OTP tidak dapat dibatalkan untuk menghapus jejak transaksi yang sudah mendapat akses; transaksi tersebut harus diselesaikan melalui recovery/administrative state.
- Pembatalan harus masuk audit log.

---

## 12. Aturan Sensor, Pintu, dan Solenoid

### 12.1 Door sensor

- Reed switch/door contact sensor wajib untuk MVP.
- Status pintu menggunakan enum `OPEN`, `CLOSED`, atau `UNKNOWN`.
- Input harus memiliki debounce; nilai debounce awal 50–100 ms dan dituning sesuai sensor.
- Pada startup, jika input tidak valid atau kabel/sensor rusak, gunakan `UNKNOWN`, bukan menganggap pintu tertutup.
- Jangan mengunci selama status pintu `OPEN` atau `UNKNOWN`.
- Kirim event ketika status berubah, bukan hanya mengirim nilai yang sama berulang.

### 12.2 Solenoid dan relay

- ESP32 GPIO tidak boleh menggerakkan coil solenoid secara langsung.
- Gunakan relay module/driver transistor/MOSFET yang sesuai dengan tegangan dan arus solenoid.
- Pastikan level input relay cocok dengan output logika ESP32 3.3 V; jangan menganggap GPIO ESP32 menghasilkan 5 V.
- Jika memakai coil DC, sediakan proteksi flyback yang benar (diode/TVS sesuai rangkaian dan jenis driver).
- Gunakan catu daya solenoid terpisah yang sesuai spesifikasi arus/tegangan aktuator.
- Perhatikan ground/reference dan isolasi sesuai modul yang digunakan.
- Konfigurasikan polaritas relay (`activeLow` atau `activeHigh`) dan jenis kunci melalui konfigurasi, bukan asumsi di business logic.
- Definisikan fungsi abstrak `unlock()` dan `lock()` agar aturan bisnis tidak bergantung pada HIGH/LOW.
- Saat boot, atur GPIO ke kondisi aman sedini mungkin.
- Solenoid tidak boleh diberi daya terus-menerus kecuali perangkat memang dirancang untuk duty cycle tersebut.

### 12.3 Perilaku lock

- Setelah grant, firmware menjalankan `unlock()` dan mengirim acknowledgment.
- Jika pintu tidak terbuka hingga `unlockWindowSec`, perangkat boleh mengunci kembali hanya jika sensor menyatakan pintu tertutup stabil.
- Setelah finish diterima, firmware meminta kurir menutup pintu.
- Begitu pintu tertutup stabil, firmware menjalankan `lock()`.
- Bila pintu tidak kunjung tertutup, jangan melakukan locking yang dapat merusak mekanisme; tampilkan instruksi dan kirim alert setelah timeout.
- Bila lock output tidak dapat dipastikan, tandai `LOCK_FAILED` atau `LOCK_UNVERIFIED` sesuai sensor yang tersedia.
- Sediakan mekanisme pembukaan darurat manual yang tidak bergantung pada firmware/jaringan.

---

## 13. Aturan Load Cell dan HX711

### 13.1 Fungsi

Load cell digunakan untuk mengukur berat paket setelah OTP valid dan sebelum transaksi dinyatakan selesai.

### 13.2 Persyaratan firmware

- Implementasikan tare/zeroing secara eksplisit.
- Gunakan calibration factor yang dapat diatur tanpa mengubah logika transaksi.
- Simpan konfigurasi kalibrasi pada NVS/konfigurasi perangkat yang sesuai.
- Gunakan filter (misalnya median atau moving average) untuk mengurangi noise.
- Definisikan `weightStable` berdasarkan variasi pembacaan dalam window waktu tertentu.
- Nilai berat final hanya boleh dikirim jika pembacaan stabil selama minimal baseline 2 detik.
- Deteksi nilai negatif ekstrem, sensor disconnected, timeout HX711, dan overload.
- Backend menyimpan berat dalam gram sebagai nilai numerik dengan pembulatan yang konsisten.
- Simpan `rawValue` opsional untuk diagnosis, tetapi jangan menjadikannya ukuran bisnis utama.

### 13.3 Prosedur tare

- Tare dilakukan setelah akses berhasil dan sebelum paket ditempatkan, ketika box dipastikan kosong.
- Jangan menjalankan tare otomatis ketika perangkat restart jika ada kemungkinan paket masih berada di dalam box.
- Jika tare gagal atau pembacaan tidak stabil, perangkat tidak boleh menyatakan pengukuran valid.
- Sediakan mode kalibrasi lokal/maintenance yang tidak dapat diakses kurir melalui alur OTP normal.

### 13.4 Validasi berat

- `weightGrams` harus non-negative dan berada di bawah kapasitas maksimum load cell yang dikonfigurasi.
- Baseline minimum paket: lebih dari 20 gram; nilai final harus dituning dengan paket uji.
- Jika berat di bawah minimum atau tidak stabil, ESP32 menolak finish request dan menampilkan instruksi memeriksa posisi paket.
- Jika overload, hentikan pengukuran sebagai nilai valid, tampilkan error, dan kirim event kesehatan sensor.
- Nilai `0` tidak boleh dianggap sebagai berat paket valid.

---

## 14. Firmware ESP32

### 14.1 Modul firmware

Pisahkan firmware ke modul berikut:

- `app_state`: finite state machine perangkat.
- `keypad`: scan matrix, debounce, buffer OTP, menu selesai.
- `display`: tampilan LCD/OLED bila digunakan.
- `door_sensor`: pembacaan reed switch dan debounce.
- `load_cell`: HX711, tare, calibration, filtering, stability check.
- `lock_controller`: abstraksi relay/solenoid dan polaritas output.
- `wifi_manager`: koneksi Wi-Fi, reconnect, status RSSI.
- `mqtt_client`: koneksi WSS, TLS verification, subscribe/publish, reconnect.
- `message_codec`: JSON encoding/decoding dan schema version.
- `device_storage`: konfigurasi non-secret/state recovery yang memang perlu disimpan.
- `diagnostics`: log, error code, uptime, sensor health.

### 14.2 UX keypad

Baseline layout keypad 4x4:

```text
1  2  3  A
4  5  6  B
7  8  9  C
*  0  #  D
```

Perilaku baseline:

- Digit `0–9`: menambahkan digit ke input OTP.
- `*`: menghapus seluruh input atau kembali sesuai context.
- `#`: submit OTP jika enam digit sudah lengkap.
- `A`: menu/tombol Selesai setelah akses diberikan.
- `B`, `C`, `D`: reserved untuk fitur lanjutan atau maintenance; jangan memberi fungsi kritis tanpa kebutuhan.
- OTP pada display harus dimask atau ditampilkan hanya selama input jika diperlukan. Jangan mempertahankan kode sesudah verifikasi.
- Setelah beberapa detik tidak ada input, clear buffer OTP.
- Input keypad dibatasi panjang maksimal enam digit untuk OTP.

### 14.3 Display dan feedback

Jika LCD 16x2 digunakan, tampilkan pesan singkat seperti:

| Kondisi | Pesan contoh |
|---|---|
| Siap | `Smart Box Ready` / `Masukkan OTP` |
| Memvalidasi | `Memvalidasi...` |
| OTP salah | `Kode tidak valid` |
| OTP kedaluwarsa | `Kode kedaluwarsa` |
| Akses diberikan | `Akses diterima` / `Buka pintu` |
| Pintu terbuka | `Silakan taruh paket` |
| Menimbang | `Berat: 850 g` |
| Menunggu stabil | `Menstabilkan berat` |
| Finish diterima | `Tutup pintu` |
| Pintu belum tertutup | `Pintu belum tertutup` |
| Selesai | `Paket tersimpan` |
| Offline | `Koneksi server gagal` |
| Sensor error | `Periksa sensor` |

Jangan tampilkan password, broker credentials, atau detail internal server pada display.

### 14.4 Pin mapping

Pin mapping final belum menjadi bagian dari keputusan PRD karena harus disesuaikan dengan board ESP32, jenis keypad, LCD, reed switch, HX711, relay module, dan pin yang tersedia.

Catatan pengujian awal yang dapat dijadikan referensi, bukan pin map final:

- HX711 pernah diuji menggunakan `DT = GPIO4` dan `SCK = GPIO5`.
- Relay pernah diuji menggunakan `GPIO26` dan modul relay active-low.
- Pengujian akhir wajib memastikan tidak ada konflik dengan pin keypad, boot-strapping pin, flash/PSRAM, dan peripheral lain.
- Output GPIO ESP32 adalah level logika 3.3 V; pilih driver/relay module yang kompatibel.

### 14.5 Keamanan firmware

- Sertifikat TLS broker harus diverifikasi.
- Jangan hardcode Wi-Fi password/MQTT password di repository.
- Jangan menulis OTP ke serial console.
- Jangan menerima command dari topic perangkat lain.
- Jangan mengeksekusi command unknown atau stale.
- Gunakan watchdog dan timeout untuk task sensor/network.
- Saat broker offline, tampilkan status offline dan fail closed.
- Saat terjadi brownout/reset, pastikan output aktuator tidak menghasilkan pulse unlock.

---

## 15. REST API

Semua endpoint API menggunakan prefix `/api/v1`.

### 15.1 Auth

| Method | Endpoint | Tujuan | Auth |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Login owner | Public + rate limit |
| `POST` | `/api/v1/auth/logout` | Logout dan invalidasi session | Owner |
| `GET` | `/api/v1/auth/me` | Informasi session saat ini | Owner |

Gunakan session cookie `HttpOnly`, `Secure`, dan `SameSite` yang sesuai deployment. Hindari menyimpan access token jangka panjang pada `localStorage`. Terapkan CSRF protection bila memakai cookie-based auth.

### 15.2 Dashboard dan transaksi

| Method | Endpoint | Tujuan | Auth |
|---|---|---|---|
| `GET` | `/api/v1/dashboard/summary` | Ringkasan transaksi, device, notifikasi | Owner |
| `POST` | `/api/v1/deliveries` | Membuat transaksi + OTP baru | Owner |
| `GET` | `/api/v1/deliveries` | Daftar riwayat dengan pagination/filter | Owner |
| `GET` | `/api/v1/deliveries/:id` | Detail transaksi | Owner |
| `POST` | `/api/v1/deliveries/:id/cancel` | Membatalkan OTP yang belum digunakan | Owner |
| `GET` | `/api/v1/devices` | Daftar perangkat | Owner |
| `GET` | `/api/v1/devices/:id` | Detail/status perangkat | Owner |
| `GET` | `/api/v1/notifications` | Daftar status notifikasi | Owner |
| `POST` | `/api/v1/notifications/:id/retry` | Retry notifikasi gagal secara manual | Owner |

Tidak ada endpoint `unlock` langsung pada MVP.

### 15.3 Create delivery request

Request:

```json
{
  "deviceId": "spb-001"
}
```

Response sukses (OTP plaintext hanya pada response ini):

```json
{
  "data": {
    "deliveryId": "0fb683bc-a9c5-4db3-a6fa-8bd282d4a101",
    "deviceId": "spb-001",
    "otp": "123456",
    "status": "OTP_ISSUED",
    "createdAt": "2026-12-18T05:00:00.000Z",
    "expiresAt": "2026-12-18T05:05:00.000Z"
  }
}
```

Response berikutnya (history/detail) tidak boleh berisi OTP plaintext.

### 15.4 Format response umum

Sukses:

```json
{
  "data": {},
  "meta": {}
}
```

Error:

```json
{
  "error": {
    "code": "DEVICE_BUSY",
    "message": "Perangkat sedang memiliki transaksi aktif",
    "details": {}
  }
}
```

### 15.5 HTTP status

- `200`: request berhasil.
- `201`: resource berhasil dibuat.
- `400`: payload tidak valid.
- `401`: belum login.
- `403`: tidak memiliki hak akses.
- `404`: resource tidak ditemukan.
- `409`: konflik state, device busy, atau OTP masih aktif.
- `422`: aturan bisnis tidak terpenuhi.
- `429`: rate limit.
- `500`: internal server error tanpa stack trace ke client.
- `503`: layanan dependensi penting tidak tersedia.

### 15.6 Validasi dan keamanan API

- Zod/schema validation untuk seluruh body, query, dan params.
- Rate limit login, pembuatan OTP, pembatalan, dan retry notification.
- CORS hanya mengizinkan domain dashboard.
- Helmet/security headers.
- Jangan mengekspos stack trace, SQL query, secret, OTP hash, atau broker credentials.
- Audit log untuk login, logout, pembuatan OTP, pembatalan OTP, dan retry notifikasi.
- Semua endpoint detail/history harus memeriksa ownership.

---

## 16. Model Data PostgreSQL

Gunakan Prisma ORM. Nama field dapat disesuaikan tetapi semantik dan constraint harus dipertahankan.

### 16.1 `User`

| Field | Type | Keterangan |
|---|---|---|
| `id` | UUID | Primary key |
| `email` | String unique | Login owner |
| `passwordHash` | String | Password hash kuat (Argon2id/bcrypt dengan parameter aman) |
| `createdAt` | DateTime | Timestamp |
| `updatedAt` | DateTime | Timestamp |

### 16.2 `Device`

| Field | Type | Keterangan |
|---|---|---|
| `id` | UUID | Primary key |
| `deviceCode` | String unique | Contoh `spb-001`, dipakai topic MQTT |
| `name` | String | Nama tampilan |
| `isActive` | Boolean | Status administrasi |
| `firmwareVersion` | String nullable | Versi terakhir |
| `lastSeenAt` | DateTime nullable | Last status online |
| `lastDoorState` | Enum | `OPEN`, `CLOSED`, `UNKNOWN` |
| `lastLockState` | Enum | `LOCKED`, `UNLOCKED`, `UNKNOWN`, `UNVERIFIED` |
| `lastScaleState` | Enum | `READY`, `UNSTABLE`, `FAULT`, `OVERLOAD`, `UNKNOWN` |
| `createdAt` | DateTime | Timestamp |
| `updatedAt` | DateTime | Timestamp |

Jangan menyimpan MQTT password plaintext di tabel device kecuali benar-benar diperlukan dengan enkripsi at-rest. Password broker dikelola secara aman melalui secret/configuration management.

### 16.3 `Delivery`

| Field | Type | Keterangan |
|---|---|---|
| `id` | UUID | Transaction ID |
| `deviceId` | UUID | FK ke Device |
| `status` | Enum | State transaksi |
| `otpHash` | String nullable | HMAC/hash OTP, tidak pernah plaintext |
| `otpExpiresAt` | DateTime nullable | Expiry OTP |
| `otpUsedAt` | DateTime nullable | Waktu OTP dikonsumsi |
| `otpAttemptCount` | Int | Jumlah percobaan gagal |
| `accessGrantedAt` | DateTime nullable | Waktu akses diberikan |
| `doorOpenedAt` | DateTime nullable | Pintu terdeteksi terbuka |
| `finishRequestedAt` | DateTime nullable | Finish request diterima |
| `doorClosedAt` | DateTime nullable | Pintu terdeteksi tertutup |
| `completedAt` | DateTime nullable | Penyelesaian tervalidasi |
| `weightGrams` | Decimal nullable | Berat final gram |
| `weightStable` | Boolean nullable | Hasil stability check |
| `doorStateAtCompletion` | Enum nullable | Kondisi pintu final |
| `lockActuatorState` | Enum nullable | Kondisi output aktuator |
| `lockVerified` | Boolean | Apakah posisi kunci diverifikasi sensor |
| `failureReason` | String nullable | Kode kegagalan |
| `createdAt` | DateTime | Timestamp |
| `updatedAt` | DateTime | Timestamp |

Index yang disarankan:

- `(deviceId, status)`;
- `(createdAt)`;
- `(otpExpiresAt)`;
- unique/partial constraint atau transactional logic untuk mencegah dua transaksi aktif pada satu device.

### 16.4 `DeviceEvent`

| Field | Type | Keterangan |
|---|---|---|
| `id` | UUID | Primary key internal |
| `messageId` | String unique | ID event dari envelope |
| `deviceId` | UUID | FK device |
| `deliveryId` | UUID nullable | FK transaksi |
| `eventType` | String | Event type |
| `payloadSanitized` | JSON | Payload tanpa OTP/token/credential |
| `receivedAt` | DateTime | Waktu diterima server |

Jangan menyimpan `otpCode` di `payloadSanitized`.

### 16.5 `Notification`

| Field | Type | Keterangan |
|---|---|---|
| `id` | UUID | Primary key |
| `deliveryId` | UUID unique | Satu notifikasi utama per delivery pada MVP |
| `channel` | Enum | `WHATSAPP` |
| `recipient` | String | Nomor WhatsApp tujuan |
| `status` | Enum | `PENDING`, `PROCESSING`, `SENT`, `FAILED`, `RETRY` |
| `attemptCount` | Int | Jumlah percobaan |
| `nextRetryAt` | DateTime nullable | Waktu retry |
| `providerMessageId` | String nullable | ID pesan dari Baileys/WhatsApp bila tersedia |
| `lastErrorCode` | String nullable | Error teredaksi |
| `sentAt` | DateTime nullable | Waktu sukses |
| `createdAt` | DateTime | Timestamp |
| `updatedAt` | DateTime | Timestamp |

### 16.6 `AuditLog`

Simpan aksi sensitif seperti login sukses/gagal, OTP dibuat/dibatalkan, perubahan konfigurasi, pairing WhatsApp, dan retry notifikasi. Jangan simpan OTP atau password.

### 16.7 Transaksi database

- Pembuatan OTP + invalidasi OTP lama + pembuatan Delivery harus dalam satu transaction.
- Validasi OTP + increment attempt/consumption + perubahan state harus atomic.
- Event completion + perubahan Delivery + create Notification outbox harus dalam satu transaction.
- Terapkan unique constraint pada message/event ID untuk mencegah duplikasi.

---

## 17. WhatsApp Notification dengan Baileys

### 17.1 Trigger

Notifikasi hanya dibuat ketika:

1. delivery transaction masih valid;
2. event completion diterima dari device terdaftar;
3. berat final valid dan stabil;
4. pintu dinyatakan tertutup;
5. proses penguncian sudah dijalankan dan status aktuator tercatat;
6. event belum pernah diproses sebelumnya.

### 17.2 Isi pesan

Contoh pesan:

```text
📦 Paket berhasil diterima!

Smart Package Box: SPB-001
Berat paket: 850 gram
Waktu diterima: 18 Desember 2026, 12:06 WIB
Kondisi pintu: Tertutup
Status kunci: Perintah penguncian berhasil dijalankan

ID transaksi: 0fb683bc-a9c5-4db3-a6fa-8bd282d4a101
```

Jangan menulis “terkunci secara fisik” jika tidak ada sensor yang memverifikasi posisi kunci. Gunakan terminologi yang sesuai dengan data yang benar-benar tersedia.

### 17.3 Perilaku worker

- Baileys berjalan sebagai service/worker terpisah.
- Gunakan versi rilis npm yang stabil dan dipin dalam lockfile. Pada tanggal dokumen ini, repository Baileys menampilkan rilis `7.2.3`; jangan mengambil kode langsung dari branch `master` untuk deployment.
- Persist auth state pada named Docker volume.
- Batasi permission folder auth state.
- Jangan commit file session/credential.
- QR/pairing hanya dapat dilihat owner yang sudah login dan hanya ketika pairing diperlukan.
- Status koneksi Baileys (`CONNECTED`, `DISCONNECTED`, `PAIRING_REQUIRED`, `RECONNECTING`) tersedia pada dashboard.
- Implementasikan reconnect dengan backoff dan hentikan loop ganda agar tidak membuka banyak socket bersamaan.
- Gunakan outbox database supaya notifikasi tidak hilang saat worker/container restart.
- Deduplikasi berdasarkan `deliveryId`/notification ID.
- Retry secara terbatas dengan exponential backoff. Retry manual tersedia untuk pemilik.
- Kegagalan WhatsApp tidak boleh mengubah status transaksi paket yang sudah `COMPLETED`.

### 17.4 Batasan Baileys

Baileys adalah library tidak resmi yang berinteraksi dengan WhatsApp Web dan tidak berafiliasi dengan WhatsApp. Penggunaan bergantung pada perubahan protokol WhatsApp serta ketentuan layanan yang berlaku. Project owner menerima risiko disconnect, perubahan API, atau pembatasan akun. Jangan gunakan untuk spam/bulk messaging. Untuk layanan yang menuntut dukungan resmi/keandalan bisnis lebih tinggi, pertimbangkan WhatsApp Business Platform/Cloud API sebagai alternatif fase selanjutnya.

---

## 18. Web Dashboard

### 18.1 Halaman

1. **Login** — email/password owner.
2. **Overview** — status perangkat, transaksi aktif, jumlah paket diterima, notifikasi terakhir.
3. **Create OTP** — pilih device, generate OTP, tampilkan kode dan countdown.
4. **Active Delivery** — status real-time/polling transaksi aktif.
5. **Delivery History** — riwayat dengan pagination dan filter tanggal/status/device.
6. **Delivery Detail** — berat, timestamps, event timeline, door/lock status, notification status.
7. **Device Detail** — online/offline, firmware, RSSI, sensor status, terakhir terlihat.
8. **WhatsApp Settings/Status** — status pairing, nomor penerima, QR pairing yang hanya tampil jika diperlukan.
9. **Settings** — OTP TTL, max attempts, cooldown, minimum package weight, dan konfigurasi aman lainnya.

### 18.2 Create OTP UX

- Pemilik memilih device.
- UI menampilkan konfirmasi device yang dipilih.
- Tombol Generate OTP.
- Setelah sukses tampilkan enam digit dengan tombol copy dan masa berlaku.
- Tampilkan pesan: “Sampaikan kode ini kepada kurir. Kode hanya dapat digunakan satu kali.”
- Tampilkan hitung mundur berdasarkan `expiresAt`.
- Tombol cancel hanya aktif selama OTP belum digunakan.
- OTP plaintext tidak muncul lagi setelah meninggalkan response awal/refresh halaman. Jika halaman refresh, UI menampilkan status transaksi tanpa kode; pemilik dapat membuat OTP baru bila aturan mengizinkan.

### 18.3 Status real-time

Untuk MVP gunakan polling berkala atau Server-Sent Events/WebSocket API bila kebutuhan real-time sudah jelas. Jangan membuat dashboard terhubung langsung ke MQTT broker.

### 18.4 Status yang wajib dibedakan

- Device online vs offline.
- Door open vs closed vs unknown.
- Lock command applied vs lock physically verified.
- Scale ready vs unstable vs fault/overload.
- Delivery completed vs notification sent.
- OTP issued vs expired/cancelled/used/locked out.

---

## 19. Keamanan Sistem

### 19.1 MQTT

- Anonymous access dinonaktifkan.
- Gunakan username/password unik untuk masing-masing device.
- Gunakan credential backend terpisah dari credential ESP32.
- Terapkan ACL per device:
  - device hanya boleh publish pada `smartbox/v1/{deviceId}/events/#` dan status miliknya;
  - device hanya boleh subscribe pada `smartbox/v1/{deviceId}/commands/#`;
  - device tidak boleh membaca atau menulis topic device lain;
  - backend worker memiliki hak yang diperlukan secara terpisah.
- Password kuat dan dapat dirotasi.
- Jangan menggunakan satu username/password untuk semua perangkat.
- MQTT over WSS wajib memverifikasi TLS certificate di ESP32.
- Broker tidak mengekspos listener 1883 ke internet.
- Command unlock selalu non-retained dan mempunyai expiry.

### 19.2 OTP

- OTP enam digit, CSPRNG, single-use, TTL, max attempts, cooldown.
- OTP disimpan sebagai HMAC/hash dan bukan plaintext.
- OTP plaintext hanya diberikan ke dashboard saat pembuatan dan dikirim dari device ke backend untuk validasi.
- Jangan log OTP.
- Rate limit API dan verifikasi MQTT.
- OTP terikat ke device dan transaction ID.
- Perubahan state OTP dilakukan secara atomic.

### 19.3 Dashboard/API

- Password di-hash dengan Argon2id atau bcrypt yang dikonfigurasi kuat.
- Session cookie aman.
- HTTPS wajib untuk dashboard/API publik.
- Security headers dan CORS allowlist.
- Validasi dan sanitasi data.
- Rate limit dan audit trail.
- Hindari endpoint remote unlock pada MVP.

### 19.4 Infrastruktur

- Simpan `.env` di server, jangan commit.
- Sediakan `.env.example` dengan dummy values.
- Jangan gunakan `privileged: true` atau host networking tanpa kebutuhan yang terdokumentasi.
- Jalankan container dengan user non-root bila memungkinkan.
- Pin image tag; jangan memakai `latest` untuk deployment produksi.
- Batasi Docker network dan port mapping.
- Backup database, Mosquitto persistence, dan Baileys auth state.
- Terapkan update dependency rutin dan periksa security advisory.

### 19.5 Keamanan fisik

- Solenoid/relay harus memiliki kondisi boot yang aman.
- Box membutuhkan mechanical override.
- Pastikan bentuk lock sesuai karakter pintu dan tidak menjepit/merusak mekanisme.
- Pengujian power loss, relay stuck, sensor rusak, dan pintu macet wajib dilakukan sebelum deployment nyata.
- Jangan menempatkan kabel sensor/aktuator sehingga mudah diakses dari luar box.

---

## 20. Reliability, Error Handling, dan Recovery

| Kondisi | Perilaku yang diharapkan |
|---|---|
| Wi-Fi mati | Tidak ada akses baru; tetap pada kondisi aman; reconnect otomatis |
| Cloudflare Tunnel down | WSS gagal; fail closed; dashboard menunjukkan device offline |
| Mosquitto down | ESP32 reconnect; tidak mengeksekusi unlock lokal tanpa grant valid |
| Credential MQTT salah | Device tidak dianggap online; tampilkan error komunikasi tanpa membocorkan credential |
| OTP salah | Tetap terkunci; hitung attempt di backend |
| OTP expired | Tolak dan minta OTP baru |
| OTP digunakan ulang | Tolak; tidak membuka pintu |
| MQTT duplicate event | Backend idempotent; tidak membuat delivery/notifikasi duplikat |
| Command unlock stale | ESP32 mengabaikan command |
| Sensor pintu rusak | Door state UNKNOWN; jangan melakukan klaim door closed/lock verified |
| HX711 tidak stabil | Jangan menerima berat final |
| Load cell overload | Tandai OVERLOAD, jangan menyimpan sebagai berat valid |
| Pintu tidak tertutup | Jangan mengklaim completion; tampilkan instruksi dan alert timeout |
| Relay output gagal | Tandai actuator error dan informasikan pemilik |
| ESP32 restart saat transaksi aktif | Recovery/sync dengan backend; tidak otomatis unlock |
| PostgreSQL restart | API/worker retry koneksi; outbox menjaga event/notifikasi pending |
| WhatsApp disconnect | Delivery tetap COMPLETED; notification retry ketika Baileys pulih |
| Notification duplicate | Deduplikasi notification berdasarkan delivery ID |
| Server restart setelah menerima completion | Transaction + outbox atomic agar notifikasi tidak hilang |

### 20.1 Logging

Log minimal:

- timestamp UTC;
- service name;
- severity;
- correlation ID / message ID;
- device ID dan transaction ID jika relevan;
- error code yang stabil;
- ringkasan tanpa secret.

Log yang dilarang:

- OTP plaintext;
- password dan token;
- MQTT credential;
- WhatsApp auth state;
- private key/certificate private key;
- cookie/session ID.

### 20.2 Monitoring

Dashboard/health endpoint setidaknya memperlihatkan:

- API health;
- database readiness;
- Mosquitto connectivity;
- device last seen;
- MQTT worker health;
- notification worker health;
- Baileys connection status;
- pending/failed notification count.

---

## 21. Non-Functional Requirements (NFR)

| ID | Kategori | Requirement | Target awal |
|---|---|---|---|
| NFR-01 | Security | Semua koneksi publik dashboard/API/MQTT harus terenkripsi | HTTPS/WSS |
| NFR-02 | Security | MQTT anonymous access harus nonaktif | 100% |
| NFR-03 | Security | OTP tidak disimpan plaintext/log | 100% |
| NFR-04 | Safety | Perangkat gagal secara aman saat backend/MQTT tidak tersedia | Tidak ada unlock tanpa grant valid |
| NFR-05 | Reliability | Duplicate event tidak menyebabkan duplicate transaction/notification | Idempotent |
| NFR-06 | Latency | Respons validasi OTP dari backend | Target < 5 detik pada kondisi jaringan normal |
| NFR-07 | Latency | Update status transaksi di dashboard | Target < 5 detik setelah event diterima server |
| NFR-08 | Availability | Recovery koneksi MQTT | Reconnect otomatis dengan backoff |
| NFR-09 | Persistence | Riwayat transaksi tidak hilang saat restart container | Persistent database volume + backup |
| NFR-10 | Maintainability | Payload/API memiliki versi dan validasi schema | Versioned contract |
| NFR-11 | Observability | Error penting tercatat tanpa secret | Structured logs |
| NFR-12 | Scalability | Arsitektur mendukung penambahan device ID | Multi-device-ready |
| NFR-13 | Usability | Alur keypad dapat digunakan tanpa aplikasi kurir | Instruksi display yang jelas |
| NFR-14 | Recovery | Power/network restart tidak menyebabkan unlock | Aman saat boot/reconnect |

Target latency adalah target pengujian, bukan jaminan pada kondisi jaringan seluler/internet yang buruk.

---

## 22. Konfigurasi Environment

Buat `.env.example` tanpa nilai secret yang sesungguhnya. Nama variabel dapat diperbaiki, tetapi pisahkan konfigurasi per service.

### 22.1 API

```dotenv
NODE_ENV=production
PORT=3000
PUBLIC_APP_URL=https://smartbox.wahidaziz.space
DATABASE_URL=postgresql://smartbox:CHANGE_ME@postgres:5432/smartbox
SESSION_SECRET=CHANGE_ME_LONG_RANDOM_SECRET
OTP_HMAC_SECRET=CHANGE_ME_LONG_RANDOM_SECRET
OTP_TTL_SECONDS=300
OTP_MAX_ATTEMPTS=5
OTP_LOCKOUT_SECONDS=60
OWNER_WHATSAPP_NUMBER=628xxxxxxxxxx
```

### 22.2 MQTT worker

```dotenv
DATABASE_URL=postgresql://smartbox:CHANGE_ME@postgres:5432/smartbox
MQTT_URL=mqtt://mosquitto:1883
MQTT_USERNAME=smartbox-backend
MQTT_PASSWORD=CHANGE_ME
MQTT_CLIENT_ID=smartbox-backend-worker
MQTT_KEEPALIVE_SECONDS=30
```

### 22.3 Mosquitto

Path file secret/ACL ditentukan oleh konfigurasi container, misalnya:

```dotenv
MOSQUITTO_CONFIG_PATH=/mosquitto/config/mosquitto.conf
MOSQUITTO_PASSWORD_FILE=/mosquitto/config/passwords
MOSQUITTO_ACL_FILE=/mosquitto/config/acl
```

### 22.4 Notification worker

```dotenv
DATABASE_URL=postgresql://smartbox:CHANGE_ME@postgres:5432/smartbox
BAILEYS_AUTH_DIR=/data/baileys-auth
WHATSAPP_RECIPIENT=628xxxxxxxxxx
NOTIFICATION_MAX_RETRIES=8
```

### 22.5 Firmware

Konfigurasi firmware harus disimpan melalui mekanisme konfigurasi aman yang sesuai project (misalnya menu provisioning/NVS). Jangan commit file berisi credential aktual.

- Wi-Fi SSID/password.
- MQTT WSS URI/hostname/path.
- MQTT device username/password.
- device ID.
- TLS root CA/certificate bundle.
- pin mapping.
- relay polarity.
- solenoid mode/duty cycle.
- HX711 calibration factor.
- max scale capacity.
- minimum package weight.
- weight stability threshold/window.
- debounce interval.

---

## 23. Struktur Repository yang Direkomendasikan

Monorepo TypeScript + firmware terpisah dalam satu repository:

```text
smart-package-box/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── modules/
│   │   │   │   ├── auth/
│   │   │   │   ├── deliveries/
│   │   │   │   ├── devices/
│   │   │   │   ├── notifications/
│   │   │   │   └── dashboard/
│   │   │   ├── middleware/
│   │   │   ├── config/
│   │   │   └── server.ts
│   │   └── package.json
│   ├── web/
│   │   ├── src/
│   │   └── package.json
│   ├── mqtt-worker/
│   │   ├── src/
│   │   │   ├── consumers/
│   │   │   ├── publishers/
│   │   │   ├── handlers/
│   │   │   └── main.ts
│   │   └── package.json
│   └── notification-worker/
│       ├── src/
│       │   ├── baileys/
│       │   ├── queue/
│       │   └── main.ts
│       └── package.json
├── packages/
│   └── contracts/
│       ├── src/
│       │   ├── mqtt/
│       │   ├── api/
│       │   └── enums/
│       └── package.json
├── firmware/
│   └── esp32/
│       ├── main/
│       ├── components/
│       └── CMakeLists.txt
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── infra/
│   ├── docker/
│   ├── mosquitto/
│   │   ├── mosquitto.conf
│   │   └── acl.example
│   └── cloudflared/
├── docs/
│   ├── architecture.md
│   ├── mqtt-contract.md
│   ├── hardware-wiring.md
│   └── testing.md
├── docker-compose.yml
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

Catatan:

- Struktur adalah rekomendasi. Agent dapat menyederhanakan folder jika repo awal sudah mempunyai struktur yang baik.
- Shared contract digunakan API/worker untuk konsistensi payload dan enum.
- Firmware ESP-IDF tetap memiliki build system sendiri; tidak harus dipaksa masuk ke pnpm build.
- Pisahkan config production dan local development.

---

## 24. Deployment dan Operasional

### 24.1 Persyaratan host

- Ubuntu Server pada homelab.
- Docker Engine dan Docker Compose plugin.
- Storage persisten untuk PostgreSQL, Mosquitto, dan Baileys auth state.
- Cloudflared yang sudah terhubung ke akun/domain Cloudflare.
- NTP/time synchronization aktif pada host.
- Backup ke media terpisah dari disk utama bila memungkinkan.

### 24.2 Deployment order

1. Buat Docker networks dan persistent volumes.
2. Deploy PostgreSQL.
3. Deploy Mosquitto dengan listener internal, WebSocket, password, dan ACL.
4. Uji MQTT TCP dari internal Docker network.
5. Deploy Cloudflare Tunnel dan public hostname WSS menuju listener WebSocket Mosquitto.
6. Uji WebSocket upgrade dari jaringan eksternal menggunakan MQTT client yang mendukung WSS.
7. Deploy API dan jalankan Prisma migration.
8. Deploy MQTT worker dan uji event dummy.
9. Deploy notification worker dan pairing WhatsApp.
10. Deploy dashboard.
11. Flash firmware ESP32 dengan endpoint WSS dan device credentials.
12. Lakukan acceptance test lengkap di hardware nyata.

### 24.3 Health checks

Setiap container harus mempunyai health check atau readiness check yang sesuai. `depends_on` saja tidak cukup untuk menjamin database/broker sudah siap menerima koneksi.

### 24.4 Backup

Backup minimal:

- PostgreSQL dump/backup terjadwal;
- Mosquitto persistence file dan config/ACL;
- Baileys auth volume;
- config tunnel dan secret yang diperlukan, disimpan terenkripsi;
- firmware release dan konfigurasi kalibrasi.

Uji restore backup, bukan hanya membuat backup.

---

## 25. Testing Strategy

### 25.1 Unit test backend

- Generate OTP enam digit dengan leading zero tetap valid.
- OTP hash/HMAC tidak menyimpan plaintext.
- OTP expiry.
- OTP single-use.
- Max attempts dan lockout.
- OTP terikat device dan transaction ID.
- Status transition valid/invalid.
- Idempotent event processing.
- Notification enqueue sekali.
- Retry/backoff notification.
- Sanitasi log payload OTP.

### 25.2 API integration test

- Login valid/invalid.
- Create OTP pada device ready.
- Create OTP ketika device busy.
- Cancel OTP.
- List/detail transaction tidak menampilkan OTP.
- Ownership/access control.
- Rate limit.
- Retry notification.

### 25.3 MQTT integration test

- Device connect dengan credential benar.
- Credential salah ditolak.
- Anonymous connection ditolak.
- ACL device A tidak dapat subscribe/publish ke device B.
- WSS handshake melalui Cloudflare Tunnel.
- OTP request menghasilkan grant/reject yang tepat.
- Duplicate request/event tidak menggandakan transaksi.
- Stale command ditolak.
- Retained unlock command tidak ada.
- Worker reconnect setelah broker restart.

### 25.4 Firmware/hardware test

- Keypad setiap tombol terbaca benar.
- `*` clear input.
- `#` submit enam digit.
- Tombol selesai hanya bekerja saat state mengizinkan.
- Relay default aman saat boot/reset.
- Uji active-low/active-high sesuai relay aktual.
- Pintu open/close terbaca benar dengan debounce.
- Sensor putus menghasilkan UNKNOWN/fault.
- HX711 tare dan kalibrasi.
- Pembacaan stabil/unstable.
- Beban minimum, beban maksimum, overload.
- Door close sebelum finish dan sesudah finish.
- Unlock timeout saat pintu tidak dibuka.
- Power loss ketika idle, saat door open, dan saat waiting close.
- Wi-Fi/MQTT disconnect pada setiap state.

### 25.5 End-to-end acceptance test

Lakukan minimal skenario berikut pada hardware nyata:

1. Transaksi normal dengan OTP benar dan paket mempunyai berat valid.
2. OTP salah.
3. OTP kedaluwarsa.
4. OTP dipakai dua kali.
5. Percobaan OTP melebihi batas.
6. MQTT/WSS offline saat OTP dimasukkan.
7. Door sensor menunjukkan pintu masih terbuka ketika finish ditekan.
8. Pintu tidak tertutup hingga timeout.
9. HX711 unstable atau disconnected.
10. Relay/solenoid gagal merespons.
11. ESP32 restart saat transaksi berjalan.
12. Mosquitto/API restart saat transaksi berjalan.
13. WhatsApp worker offline ketika delivery selesai lalu pulih.
14. MQTT event completion duplikat.
15. Dashboard refresh setelah OTP dibuat.

---

## 26. Acceptance Criteria MVP

MVP dinyatakan memenuhi PRD jika semua kriteria berikut tercapai:

### AC-01 — Generate OTP
- Owner dapat login.
- Owner dapat memilih device dan membuat OTP.
- OTP enam digit tampil satu kali dan memiliki countdown.
- OTP disimpan sebagai hash/HMAC, tidak plaintext.
- OTP mempunyai expiry dan max attempts.

### AC-02 — OTP validation
- ESP32 mengirim OTP verification request melalui WSS.
- Backend menolak OTP salah, expired, used, atau transaksi/device mismatch.
- Pintu tidak terbuka jika backend tidak memberi grant valid.
- OTP hanya dapat dipakai satu kali.

### AC-03 — Door access
- ESP32 menjalankan unlock hanya untuk command yang valid dan belum kedaluwarsa.
- Door sensor mengidentifikasi OPEN/CLOSED/UNKNOWN.
- Perangkat tidak mengunci saat pintu masih OPEN/UNKNOWN.
- Kondisi relay aman ketika boot/reset.

### AC-04 — Package weighing
- Load cell dapat ditare dan dikalibrasi.
- Berat final hanya diterima jika stabil dan tidak overload.
- Nilai berat final dikirim dalam gram.
- Nilai berat tidak valid tidak menghasilkan delivery completion.

### AC-05 — Finish and lock
- Kurir dapat menekan menu selesai.
- Backend memvalidasi finish request.
- Firmware menunggu pintu tertutup secara fisik.
- Penguncian dijalankan sesudah pintu tertutup stabil.
- Status aktuator dibedakan dari verifikasi fisik posisi kunci.

### AC-06 — MQTT WSS
- ESP32 tersambung dari jaringan eksternal ke domain Cloudflare melalui WSS.
- TLS certificate diverifikasi.
- Mosquitto menolak anonymous connection.
- ACL membatasi device pada topic miliknya.
- Port MQTT TCP internal tidak diekspos langsung ke internet.

### AC-07 — Persistence and dashboard
- Transaksi dan event penting tersimpan di PostgreSQL.
- Dashboard menampilkan status transaksi, berat, pintu, aktuator, dan notifikasi.
- Restart container tidak menghilangkan data transaksi.

### AC-08 — WhatsApp
- Setelah completion valid, notification outbox dibuat.
- Baileys mengirim notifikasi ke nomor owner.
- Kegagalan WhatsApp tidak membatalkan delivery completion.
- Retry tidak menghasilkan pesan ganda secara tidak terkendali.

### AC-09 — Failure safety
- Tidak ada jalur akses yang membuka pintu ketika backend/MQTT offline tanpa grant valid.
- Stale/duplicate command tidak memicu unlock tambahan.
- Power cycle tidak menyebabkan pulse unlock.
- Sensor error menghasilkan status error/unknown, bukan data palsu.

---

## 27. Tahapan Implementasi yang Direkomendasikan

### Phase 0 — Repository & contract

- Audit repository yang sudah ada sebelum mengubah file.
- Buat architecture diagram, shared enums/schema, `.env.example`, dan README.
- Finalisasi device ID, hostname, dan pin plan setelah hardware dikonfirmasi.

**Output:** struktur project dan kontrak API/MQTT disepakati.

### Phase 1 — Broker & tunnel

- Docker Compose Mosquitto.
- TCP internal + WebSocket listener.
- Password/ACL.
- Cloudflare Tunnel public WSS hostname.
- Uji WSS dari luar jaringan.

**Output:** MQTT WSS end-to-end stabil dan aman.

### Phase 2 — Firmware foundation

- Keypad, display, reed switch, HX711, relay driver.
- Local finite state machine.
- Boot-safe dan sensor diagnostics.
- Wi-Fi + MQTT WSS + TLS verification.

**Output:** ESP32 dapat connect, subscribe, publish dan mengendalikan I/O pada simulator/meja uji.

### Phase 3 — Backend + database

- Prisma schema/migration.
- Auth owner.
- Device registry.
- OTP generation/validation.
- MQTT worker dan idempotent event handlers.

**Output:** OTP dashboard-to-device-to-backend-to-device berfungsi tanpa membuka pintu dulu (gunakan mock actuator).

### Phase 4 — Physical delivery flow

- Integrasi grant, solenoid, door sensor, HX711, finish flow.
- Completion event dan recovery.

**Output:** satu transaksi fisik dapat diselesaikan dengan data valid.

### Phase 5 — Dashboard

- Overview, create OTP, active transaction, history, device status.
- UX expiry/cancel OTP.

**Output:** pemilik dapat mengoperasikan alur melalui browser.

### Phase 6 — WhatsApp worker

- Pair Baileys.
- Notification outbox + retry.
- Notifikasi saat delivery completed.

**Output:** notifikasi WhatsApp berjalan dan status tampil di dashboard.

### Phase 7 — Hardening & acceptance

- Security review.
- Failure injection tests.
- Power/network restart tests.
- Backup/restore.
- Dokumentasi deployment final.

**Output:** MVP siap diuji di lingkungan rumah dengan prosedur recovery yang jelas.

---

## 28. Open Questions / Konfirmasi Project Owner

Bagian ini tidak menghalangi agent untuk mulai membangun fondasi software. Namun jawaban berikut harus dikunci sebelum firmware final dan deployment produksi.

1. **Board ESP32:** tipe board yang dipakai apa (ESP32 DevKit V1/WROOM-32, ESP32-S3, atau varian lain)? Framework firmware yang sudah dipakai saat ini ESP-IDF, Arduino IDE, atau Arduino as ESP-IDF component?
2. **Solenoid lock:** tipe dan tegangan solenoid berapa volt, arusnya berapa, dan apakah solenoid perlu diberi daya untuk membuka (power-to-unlock) atau untuk mengunci (power-to-lock)? Jenis relay/driver yang dipakai apa?
3. **Sensor pintu:** apakah reed switch sudah tersedia dan dipasang? Jika belum, perlu ditambahkan agar sistem tidak menebak kondisi pintu.
4. **Sensor kunci:** apakah hanya ada reed switch pintu, atau ada sensor posisi bolt/lock juga? Ini menentukan apakah notifikasi dapat menyatakan “kunci terverifikasi” atau hanya “perintah mengunci telah dijalankan”.
5. **Load cell:** kapasitas load cell berapa kg (misalnya 5 kg, 10 kg, 20 kg)? Apakah HX711 dan load cell sudah terpasang pada box?
6. **Display:** apakah menggunakan LCD 16x2 I2C seperti pengujian sebelumnya, OLED, atau tidak ada display?
7. **WhatsApp:** notifikasi ditujukan ke nomor WhatsApp pemilik saja, atau perlu nomor lain? Apakah OTP tetap disampaikan manual oleh pemilik, atau ingin ada fitur kirim OTP ke WhatsApp kurir?
8. **Domain:** apakah bersedia memakai subdomain `mqtt.wahidaziz.space` dan `smartbox.wahidaziz.space`, atau sudah ada hostname lain yang ingin dipakai?
9. **Jumlah box:** untuk MVP hanya satu box, atau dari awal harus mendukung beberapa box di rumah/lokasi berbeda?

---

## 29. Risiko dan Mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Internet/homelab mati | OTP tidak bisa diverifikasi | Fail closed; sediakan mekanisme akses manual darurat |
| Cloudflare/broker tidak tersedia | Device offline | Reconnect dan dashboard health state |
| OTP bocor | Akses tidak sah | TTL pendek, single-use, attempt limit, jangan log plaintext |
| MQTT credential bocor | Akses broker/topik | Credential per device, ACL, rotasi |
| Relay active-low/level mismatch | Kunci selalu aktif/tidak bekerja | Uji polarity dan logic level, gunakan driver kompatibel 3.3 V |
| Solenoid panas karena duty cycle | Kerusakan/risiko panas | Pilih aktuator sesuai duty cycle dan batasi durasi energize |
| Sensor pintu gagal | Status pintu salah | State UNKNOWN, jangan lock/declare completion saat status tidak jelas |
| HX711 noise | Berat tidak akurat | Mechanical mounting, calibration, filtering, stable window |
| Restart ketika paket masih di box | Tare/berat hilang atau state salah | Jangan auto-tare; sinkronisasi dan recovery transaction |
| Baileys/protokol WhatsApp berubah | Notifikasi gagal | Pin versi, update terkontrol, retry, pertimbangkan Cloud API resmi |
| Notifikasi ganda | Pemilik menerima pesan berulang | Outbox, unique delivery ID, idempotent worker |
| Kunci tidak benar-benar masuk | Box tampak tertutup namun belum terkunci | Tambahkan lock-position sensor atau tampilkan status tidak terverifikasi |

---

## 30. Definisi Istilah

| Istilah | Definisi |
|---|---|
| OTP | One-Time Password; kode numerik sekali pakai untuk satu transaksi dan satu device |
| WSS | WebSocket Secure, koneksi WebSocket di atas TLS |
| MQTT | Protokol publish/subscribe untuk komunikasi perangkat dan backend |
| Broker | Server MQTT yang menerima dan meneruskan pesan antar client |
| Retained message | Pesan terakhir yang disimpan broker untuk subscriber baru; tidak boleh digunakan untuk command unlock |
| QoS 1 | MQTT delivery level at-least-once; pesan dapat diterima lebih dari satu kali |
| LWT | Last Will and Testament; pesan status yang broker terbitkan ketika client putus secara tidak normal |
| HX711 | ADC/amplifier yang umum digunakan bersama load cell |
| Tare | Mengatur pembacaan dasar/zero sebelum mengukur beban |
| Reed switch | Sensor magnetik untuk mendeteksi kondisi pintu terbuka/tertutup |
| Outbox pattern | Pola penyimpanan event/notification dalam database terlebih dahulu sebelum dikirim ke sistem eksternal |
| Idempotency | Sifat operasi yang aman diproses lebih dari sekali tanpa efek samping ganda |
| Fail-secure | Ketika sistem gagal, akses tetap terkunci/tidak diberikan |

---

## 31. Referensi Teknis

Referensi berikut menjadi titik awal untuk memeriksa dokumentasi resmi ketika implementasi dilakukan. Versi dependency harus tetap diverifikasi ketika agent membuat lockfile/deployment.

1. Cloudflare Tunnel FAQ — WebSockets support: https://developers.cloudflare.com/cloudflare-one/faq/cloudflare-tunnels-faq/
2. Eclipse Mosquitto configuration manual — listener `websockets`, `allow_anonymous`, `password_file`, ACL: https://mosquitto.org/man/mosquitto-conf-5.html
3. ESP-MQTT Programming Guide — MQTT over WebSocket Secure (`wss://`) dan TLS certificate verification: https://docs.espressif.com/projects/esp-mqtt/en/stable/esp32/
4. WhiskeySockets Baileys repository — installation, releases, production/security notices: https://github.com/WhiskeySockets/Baileys
5. Baileys security advisory GHSA-gr39-hf76-ppfv — affected versions `>=7.1.1, <7.2.2`, patched in `7.2.2`: https://github.com/WhiskeySockets/Baileys/security/advisories/GHSA-gr39-hf76-ppfv
6. Baileys releases — check current stable release: https://github.com/WhiskeySockets/Baileys/releases

### Catatan versi Baileys saat PRD dibuat

Pada 18 Desember 2026, halaman rilis repository menampilkan `v7.2.3` sebagai rilis terbaru pada 15 Desember 2026. Advisory kritis menyebut versi `7.1.1` sampai sebelum `7.2.2` terdampak dan versi `7.2.2` merupakan patched version. Untuk implementasi awal, gunakan rilis stabil yang telah diperiksa dan dipin pada lockfile (rilis `7.2.3` tersedia saat dokumen ini dibuat); jangan menggunakan rentang versi yang dapat menarik versi rentan.

---

## 32. Catatan Penutup

Smart Package Box harus diperlakukan sebagai sistem kontrol akses fisik yang kebetulan menggunakan MQTT, bukan sekadar proyek monitoring sensor. Karena itu, validasi akses harus terpusat, command harus mempunyai expiry dan idempotency, sensor fisik harus menjadi sumber status pintu, dan kondisi gagal harus tetap aman.

Mulai implementasi dari Phase 0 dan Phase 1. Jangan mengintegrasikan solenoid ke alur otomatis sebelum pengujian relay polarity, level logic 3.3 V, catu daya solenoid, boot-safe state, reed switch, dan emergency override dinyatakan lulus.
