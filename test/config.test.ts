import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  getCurrentPointerPath,
  getProfileConfig,
  getStateFileForInstance,
  loadProfilesConfig,
  makeRuntimeInstanceId,
  validateProfileId,
} from '../src/config';

function writeTempConfig(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbr-config-'));
  const configPath = path.join(dir, 'profiles.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify(
      {
        version: 1,
        profiles: {
          'demo-us': {
            profileId: 'demo-us',
            displayName: 'Demo US',
            browser: {
              profileDir: '~/.cloakbrowser/profiles/demo-us',
              fingerprintSeed: 1001,
              timezone: 'America/Los_Angeles',
              locale: 'en-US',
            },
            network: {
              proxy: {
                kind: 'socks5',
                host: '127.0.0.1',
                port: 1088,
              },
              tunnel: {
                mode: 'ssh-key',
                host: 'ssh.runtime.example',
                user: 'runtime',
                sshKeyPath:
                  '~/.config/cloakbrowser-runtime/keys/demo_runtime_ed25519',
              },
            },
          },
        },
      },
      null,
      2
    )
  );
  return configPath;
}

describe('config', () => {
  test('loads profile config and expands paths', () => {
    const configPath = writeTempConfig();
    const { profile, defaults } = getProfileConfig('demo-us', configPath);
    expect(profile.browser.profileDir).toContain('/.cloakbrowser/profiles/demo-us');
    expect(profile.network.tunnel?.sshKeyPath).toContain(
      '/.config/cloakbrowser-runtime/keys/demo_runtime_ed25519'
    );
    expect(defaults.stateRoot).toContain('/.local/state/cloakbrowser-runtime');
  });

  test('rejects invalid profile ids', () => {
    expect(() => validateProfileId('Demo-US')).toThrow();
  });

  test('builds runtime state paths', () => {
    const configPath = writeTempConfig();
    const { defaults } = loadProfilesConfig(configPath);
    const runtimeInstanceId = makeRuntimeInstanceId('demo-us', new Date('2026-04-06T07:00:00Z'));
    expect(getStateFileForInstance(runtimeInstanceId, defaults)).toContain(
      `${runtimeInstanceId}.json`
    );
    expect(getCurrentPointerPath('demo-us', defaults)).toContain(
      '/profiles/demo-us/current.json'
    );
  });
});

