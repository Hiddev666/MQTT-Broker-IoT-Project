import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function readRootFile(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../../../${name}`, import.meta.url)), 'utf8');
}

describe('Phase 0 repository configuration', () => {
  it('uses a private ESM workspace named smart-package-box', () => {
    const packageJson = JSON.parse(readRootFile('package.json')) as {
      name: unknown;
      private: unknown;
      type: unknown;
      scripts: Record<string, string>;
    };

    expect(packageJson.name).toBe('smart-package-box');
    expect(packageJson.private).toBe(true);
    expect(packageJson.type).toBe('module');
    expect(packageJson.scripts.test).toBe('pnpm -r test');

    const workspace = readRootFile('pnpm-workspace.yaml');
    expect(workspace).toContain("apps/*");
    expect(workspace).toContain("packages/*");
  });

  it('keeps the environment example free of real secrets and records owner defaults', () => {
    const env = readRootFile('.env.example');

    expect(env).toContain('Q15_RISK_ACCEPTED=true');
    expect(env).toContain('MQTT_WS_PATH=/');
    expect(env).toContain('HX711_CALIBRATION_FACTOR=101.785');
    expect(env).toContain('MQTT_TLS_VERIFY=true');
    expect(env).toContain('MQTT_PASSWORD=CHANGE_ME');
    expect(env).not.toContain('setInsecure');
    expect(env).not.toMatch(/OTP_CODE=\d{6}/);
  });

  it('ignores sensitive files and build output', () => {
    const ignore = readRootFile('.gitignore');
    for (const pattern of [
      'node_modules/',
      'dist/',
      '.env',
      '*.pem',
      '*.key',
      'baileys-auth/',
      'mosquitto/passwd',
      'firmware/esp32/build/',
    ]) {
      expect(ignore).toContain(pattern);
    }
  });

  it('documents fail-secure behavior and the signed Q15=C decision', () => {
    const readme = readRootFile('README.md');
    expect(readme.toLowerCase()).toContain('fail-secure');
    expect(readme).toContain('Q15=C');
    expect(readme).toContain('diperkirakan tertutup dari status solenoid (tanpa sensor)');
  });
});
