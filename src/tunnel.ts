export interface TunnelConnection {
  host: string;
  user: string;
  sshKeyPath: string;
}

const LSOF_BIN = '/usr/sbin/lsof';

export function buildSshCommand(
  tunnel: TunnelConnection,
  localPort: number
): string[] {
  return [
    'ssh',
    '-D',
    String(localPort),
    '-f',
    '-N',
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-i',
    tunnel.sshKeyPath,
    `${tunnel.user}@${tunnel.host}`,
  ];
}

export function parseSshPidsFromLsof(output: string): number[] {
  const pids: number[] = [];
  let currentPid: number | null = null;
  let currentCommand = '';

  for (const line of output.split('\n')) {
    if (!line) continue;
    const prefix = line[0];
    const value = line.slice(1);
    if (prefix === 'p') {
      currentPid = Number.parseInt(value, 10);
      currentCommand = '';
    } else if (prefix === 'c') {
      currentCommand = value;
      if (currentPid && currentCommand.toLowerCase().includes('ssh')) {
        pids.push(currentPid);
        currentPid = null;
        currentCommand = '';
      }
    }
  }

  return pids;
}

export function checkTunnel(port: number): boolean {
  const result = Bun.spawnSync([LSOF_BIN, '-i', `:${port}`, '-n']);
  return result.stdout.toString().toLowerCase().includes('ssh');
}

export async function ensureTunnel(
  tunnel: TunnelConnection | undefined,
  localPort: number
): Promise<void> {
  if (!tunnel) return;
  if (checkTunnel(localPort)) return;

  const proc = Bun.spawnSync(buildSshCommand(tunnel, localPort));
  if (proc.exitCode !== 0 && proc.exitCode !== null) {
    throw new Error(
      `Failed to open SSH tunnel to ${tunnel.host}:${localPort}: ${proc.stderr
        .toString()
        .trim()}`
    );
  }

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (checkTunnel(localPort)) return;
    await Bun.sleep(300);
  }

  throw new Error(
    `SSH tunnel started but local SOCKS port ${localPort} is not listening`
  );
}

export function killTunnel(port: number): void {
  const result = Bun.spawnSync([LSOF_BIN, '-nP', '-Fpc', '-i', `:${port}`]);
  const pids = parseSshPidsFromLsof(result.stdout.toString());

  for (const pid of pids) {
    try {
      process.kill(pid);
    } catch {
      // Ignore already-dead processes.
    }
  }
}
