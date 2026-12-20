# Infra — Phase 1 Broker & Tunnel

> Status: konfigurasi siap deploy. Gate WSS eksternal baru lolos setelah route Cloudflare pada tunnel existing diverifikasi stabil (tanpa 502 intermiten).

## 1. File

| File | Dipakai | Catatan |
|---|---|---|
| `docker-compose.yml` (root) | Mosquitto (+ optional cloudflared profile) | `1883` internal only; `9001` bind `127.0.0.1:9001` saja untuk host cloudflared |
| `mosquitto/mosquitto.conf` | Mosquitto | Dua listener, `allow_anonymous false`, ACL, password file |
| `mosquitto/acl.example` | Sumber `acl` runtime | Termasuk pengecualian `commands/sync/request` |
| `mosquitto/passwords.example` | Dokumentasi | Bukan password file asli |
| `cloudflared/config.example.yml` | Referensi classic tunnel | Remote-managed token tidak memakai file ini |

File runtime yang **tidak boleh di-commit**: `.env`, `infra/mosquitto/passwd`, `infra/mosquitto/acl`, `infra/cloudflared/config.yml`, dan credential JSON.

## 2. Setup

```bash
cp .env.example .env
# Isi di .env:
#   MQTT_PASSWORD=<backend password>
#   MQTT_DEVICE_PASSWORD=<spb-001 password>
# Jangan kirim nilai-nilai ini ke chat atau commit ke git.

pnpm mosquitto:passwords
docker compose up -d mosquitto
```

Mode default (homelab ini): gunakan **tunnel Cloudflare existing** yang sudah berjalan sebagai service `cloudflared` di host. Docker Compose **tidak** menjalankan cloudflared.

Cloudflare dashboard (tunnel existing):

- Public hostname: `mqtt.wahidaziz.space`
- Service: `HTTP` → `127.0.0.1:9001` (URL lengkap: `http://127.0.0.1:9001`)
- Path: kosong (`/`)
- Jangan aktifkan Cloudflare Access/login di hostname ini.

Kenapa `127.0.0.1:9001` (bukan `mosquitto:9001`): connector host tidak berada di Docker network `smartbox_net`, jadi nama container `mosquitto` tidak bisa di-resolve dari host. Port `9001` dipublish hanya ke loopback host (`127.0.0.1:9001:9001`) agar tidak terekspos ke LAN/internet; port `1883` tetap tidak dipublish.

> Risiko mode tunnel bersama: pastikan **hanya satu connector aktif** untuk tunnel tersebut. Connector duplikat (host + container/mesin lain dengan token sama) bisa membuat WSS intermiten 502 karena request bisa diarahkan ke connector yang tidak punya akses ke `127.0.0.1:9001`. Jika isolasi penuh dibutuhkan, baru pertimbangkan tunnel/token khusus MQTT.

## 3. Verifikasi internal

```bash
docker compose exec mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 \
  -u smartbox-backend -P "$MQTT_PASSWORD" \
  -t smartbox/v1/spb-001/commands/access/grant -m '{"probe":1}' -q 1

docker compose exec mosquitto mosquitto_sub -h 127.0.0.1 -p 1883 \
  -u spb-001 -P "$MQTT_DEVICE_PASSWORD" \
  -t 'smartbox/v1/spb-001/commands/#' -C 1 -W 5
```

Negative test:

> Catatan: pada MQTT 3.1.1, Mosquitto dapat tetap mengirim SUBACK QoS 0 untuk subscription yang tidak diizinkan, tetapi tidak akan meneruskan pesan. Karena itu, negative test ACL harus memeriksa **ketiadaan pengiriman pesan**, bukan hanya exit code `mosquitto_pub`/`mosquitto_sub`.

```bash
# anonymous harus ditolak saat CONNECT (exit 5)
docker compose exec mosquitto mosquitto_pub -h 127.0.0.1 -p 1883 \
  -t smartbox/v1/spb-001/status -m probe 2>&1

# device tidak boleh publish ke topik device lain.
# Backend subscribe ke events semua device; tidak boleh menerima probe spb-002.
docker compose exec -e "MQTT_DEVICE_PASSWORD=$MQTT_DEVICE_PASSWORD" mosquitto sh -c '
  timeout 5 mosquitto_sub -h 127.0.0.1 -p 1883 \
    -u smartbox-backend -P "$MQTT_PASSWORD" \
    -t "smartbox/v1/+/events/#" -C 1 -W 4 >/tmp/spb_neg_pub.out 2>/dev/null &
  pid=$!
  sleep 1
  mosquitto_pub -h 127.0.0.1 -p 1883 \
    -u spb-001 -P "$MQTT_DEVICE_PASSWORD" \
    -t smartbox/v1/spb-002/events/door.state -m acl-probe -q 1
  wait "$pid" || true
  if [ -s /tmp/spb_neg_pub.out ]; then echo FAIL; else echo PASS; fi
'

# device tidak boleh menerima command device lain.
# Device subscribe ke command spb-002; backend publish; tidak boleh diterima.
docker compose exec -e "MQTT_DEVICE_PASSWORD=$MQTT_DEVICE_PASSWORD" mosquitto sh -c '
  timeout 5 mosquitto_sub -h 127.0.0.1 -p 1883 \
    -u spb-001 -P "$MQTT_DEVICE_PASSWORD" \
    -t "smartbox/v1/spb-002/commands/#" -C 1 -W 4 >/tmp/spb_neg_sub.out 2>/dev/null &
  pid=$!
  sleep 1
  mosquitto_pub -h 127.0.0.1 -p 1883 \
    -u smartbox-backend -P "$MQTT_PASSWORD" \
    -t smartbox/v1/spb-002/commands/access/grant -m acl-probe -q 1
  wait "$pid" || true
  if [ -s /tmp/spb_neg_sub.out ]; then echo FAIL; else echo PASS; fi
'
```

Jalankan dengan variabel `MQTT_PASSWORD` dan `MQTT_DEVICE_PASSWORD` sudah diekspor dari `.env`.

## 4. Verifikasi WSS eksternal

Setelah tunnel aktif, dari mesin dengan akses internet:

```bash
npx --yes mqtt@5.14.1 pub \
  -h mqtt.wahidaziz.space -p 443 -l wss \
  -u spb-001 -P "$MQTT_DEVICE_PASSWORD" \
  -t smartbox/v1/spb-001/events/device.health \
  -m '{"schemaVersion":1,"messageId":"11111111-1111-4111-8111-111111111111","deviceId":"spb-001","transactionId":null,"sentAt":"2026-12-20T00:00:00.000Z","type":"device.health","data":{"connection":"online","deviceState":"IDLE_LOCKED","uptimeSeconds":1,"firmwareVersion":"phase1-probe"}}' \
  -q 1
```

Payload contoh di atas hanya probe dan tidak mengandung OTP/secret. Jangan kirim OTP asli melalui CLI/log.

## 5. Fail-secure checklist

- [ ] `docker compose config` tidak menampilkan `ports:`.
- [ ] `allow_anonymous false`.
- [ ] ACL `spb-001` tidak bisa menulis/ membaca topik `spb-002`.
- [ ] Command tidak pernah dipublish dengan retain.
- [ ] Log broker tidak mengandung payload OTP.
- [ ] Tunnel MQTT khusus aktif dan **hanya** connector yang dipercaya yang terhubung (tidak ada connector duplikat/asing).
- [ ] Route MQTT lama di tunnel homelab existing sudah dihapus/dinonaktifkan.
- [ ] Tidak ada Cloudflare Access/login pada `mqtt.wahidaziz.space`.
- [ ] `Q15_RISK_ACCEPTED` tidak mengubah perilaku broker; solenoid tetap tidak aktif sampai Phase 4.
