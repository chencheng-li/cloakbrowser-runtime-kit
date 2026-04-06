import { describe, expect, test } from 'bun:test';
import { buildSshCommand, checkTunnel, parseSshPidsFromLsof } from '../src/tunnel';

describe('tunnel', () => {
  test('builds ssh-key-only command', () => {
    expect(
      buildSshCommand(
        {
          host: 'ssh.runtime.example',
          user: 'runtime',
          sshKeyPath: '/Users/me/.config/cloakbrowser-runtime/keys/demo_runtime_ed25519',
        },
        1088
      )
    ).toEqual([
      'ssh',
      '-D',
      '1088',
      '-f',
      '-N',
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=10',
      '-i',
      '/Users/me/.config/cloakbrowser-runtime/keys/demo_runtime_ed25519',
      'runtime@ssh.runtime.example',
    ]);
  });

  test('reports false for an unused port', () => {
    expect(checkTunnel(19999)).toBe(false);
  });

  test('extracts only ssh-owned pids from lsof field output', () => {
    expect(
      parseSshPidsFromLsof(['p123', 'cssh', 'p456', 'cnode'].join('\n'))
    ).toEqual([123]);
  });
});
