import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function readRootFile(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../${name}`, import.meta.url)), 'utf8');
}

describe('Phase 1 broker and tunnel configuration', () => {
  it('keeps broker ports unpublished and pins both images', () => {
    const compose = readRootFile('docker-compose.yml');

    expect(compose).toContain('name: smart-package-box');
    expect(compose).toContain('smartbox_net');
    expect(compose).toContain('eclipse-mosquitto:2.0.23@sha256:');
    expect(compose).toContain('cloudflare/cloudflared:2026.12.2@sha256:');
    expect(compose).toMatch(/profiles:\s*\n\s*- tunnel/);
    expect(compose).not.toMatch(/^\s+ports:/m);
  });

  it('configures two authenticated listeners without stale command persistence', () => {
    const config = readRootFile('infra/mosquitto/mosquitto.conf');

    expect(config).toContain('listener 1883');
    expect(config).toContain('protocol mqtt');
    expect(config).toContain('listener 9001');
    expect(config).toContain('protocol websockets');
    expect(config).toContain('allow_anonymous false');
    expect(config).toContain('password_file /mosquitto/config/passwd');
    expect(config).toContain('acl_file /mosquitto/config/acl');
    expect(config).toContain('persistence false');
    expect(config).toContain('max_packet_size 16384');
    expect(config).not.toContain('message_size_limit');
  });

  it('grants the sync-request exception without cross-device readwrite', () => {
    const acl = readRootFile('infra/mosquitto/acl.example');

    expect(acl).toContain('topic write smartbox/v1/spb-001/commands/sync/request');
    expect(acl).toContain('topic read smartbox/v1/+/commands/sync/request');
    expect(acl).toContain('topic write smartbox/v1/+/commands/#');
    expect(acl).toContain('topic write smartbox/v1/spb-001/status');
    expect(acl).not.toMatch(/^topic readwrite/m);
    expect(acl).not.toContain('topic read smartbox/v1/+/commands/#');
  });

  it('documents tunnel secrets as placeholders and ignores runtime secret files', () => {
    const env = readRootFile('.env.example');
    const ignore = readRootFile('.gitignore');

    expect(env).toContain('TUNNEL_TOKEN=CHANGE_ME');
    expect(env).toContain('CLOUDFLARE_TUNNEL_HOST=mqtt.wahidaziz.space');
    expect(env).toContain('MQTT_WS_ORIGIN=http://mosquitto:9001');
    expect(ignore).toContain('infra/mosquitto/passwd');
    expect(ignore).toContain('infra/mosquitto/acl');
    expect(ignore).toContain('infra/cloudflared/config.yml');
    expect(readRootFile('infra/README.md')).toContain('ketiadaan pengiriman pesan');
    expect(readRootFile('docs/planning/phase-1-broker-tunnel.md')).toContain('Siap deploy');
  });
});
