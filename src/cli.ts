import { existsSync, unlinkSync } from 'fs';
import path from 'path';
import {
  getCurrentPointerPath,
  getProfileConfig,
  getProfilesConfigPath,
  getStateFileForInstance,
  listProfiles,
  makeRuntimeInstanceId,
  readJsonFile,
  type RuntimeInstanceState,
  writeJsonFile,
} from './config';
import { checkTunnel, ensureTunnel, killTunnel } from './tunnel';

interface CurrentPointer {
  profileId: string;
  runtimeInstanceId: string;
  stateFile: string;
}

function printUsage(): void {
  console.log(`cbr — CloakBrowser Runtime Kit

Usage:
  cbr profile list
  cbr runtime start <profile-id> [--control-port PORT] [--cdp-port PORT]
  cbr runtime stop <profile-id|runtime-instance-id>
  cbr runtime status [profile-id]
  cbr runtime attach <profile-id>
  cbr page open <profile-id> <url>
  cbr capture full-page <profile-id> [--page-url URL]
  cbr daemon health <profile-id>
  cbr macos build-app <profile-id> <output-app-path>`);
}

function resolveBunExecutable(): string {
  const candidates = [
    process.env.BUN_BIN,
    path.join(process.env.HOME || '', '.bun', 'bin', 'bun'),
    '/opt/homebrew/bin/bun',
    '/usr/local/bin/bun',
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'bun';
}

function resolveServerScript(metaDir: string = import.meta.dir): string {
  const direct = path.resolve(metaDir, 'server.ts');
  if (existsSync(direct)) return direct;
  const distDir = path.dirname(path.resolve(process.execPath));
  const candidate = path.resolve(distDir, '..', 'src', 'server.ts');
  if (existsSync(candidate)) return candidate;
  throw new Error('Cannot find src/server.ts');
}

function resolveBuildScript(metaDir: string = import.meta.dir): string {
  return path.resolve(metaDir, '..', 'scripts', 'build-macos-app.sh');
}

function parseFlag(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

function readPointer(profileId: string, configPath?: string): CurrentPointer | null {
  const { defaults } = getProfileConfig(profileId, configPath);
  return readJsonFile<CurrentPointer>(getCurrentPointerPath(profileId, defaults));
}

function clearPointer(profileId: string, configPath?: string): void {
  const { defaults } = getProfileConfig(profileId, configPath);
  try {
    unlinkSync(getCurrentPointerPath(profileId, defaults));
  } catch {
    // Ignore missing pointers.
  }
}

function readStateFromPointer(
  profileId: string,
  configPath?: string
): RuntimeInstanceState | null {
  const pointer = readPointer(profileId, configPath);
  if (!pointer) return null;
  return readJsonFile<RuntimeInstanceState>(pointer.stateFile);
}

async function fetchHealth(controlPort: number): Promise<{
  status: string;
  uptimeSeconds: number;
}> {
  const response = await fetch(`http://127.0.0.1:${controlPort}/health`, {
    signal: AbortSignal.timeout(2_000),
  });
  if (!response.ok) {
    throw new Error(`Health probe failed with ${response.status}`);
  }
  return (await response.json()) as { status: string; uptimeSeconds: number };
}

async function fetchProtected<T>(
  state: RuntimeInstanceState,
  pathname: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(`http://127.0.0.1:${state.controlPort}${pathname}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${state.authToken}`,
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return (await response.json()) as T;
}

function writePointerForState(profileId: string, state: RuntimeInstanceState, configPath?: string) {
  const { defaults } = getProfileConfig(profileId, configPath);
  writeJsonFile(getCurrentPointerPath(profileId, defaults), {
    profileId,
    runtimeInstanceId: state.runtimeInstanceId,
    stateFile: state.stateFile,
  });
}

async function waitForStateFile(pathname: string): Promise<RuntimeInstanceState> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const state = readJsonFile<RuntimeInstanceState>(pathname);
    if (state) return state;
    await Bun.sleep(200);
  }
  throw new Error(`Timed out waiting for state file ${pathname}`);
}

async function isHealthy(state: RuntimeInstanceState): Promise<boolean> {
  try {
    const health = await fetchHealth(state.controlPort);
    return health.status === 'healthy';
  } catch {
    return false;
  }
}

async function startRuntime(profileId: string, args: string[]): Promise<void> {
  const configPath = getProfilesConfigPath();
  const { profile, defaults } = getProfileConfig(profileId, configPath);
  const pointer = readPointer(profileId, configPath);
  const existing = readStateFromPointer(profileId, configPath);
  if (existing && (await isHealthy(existing))) {
    console.log(
      `${profileId} already running. control=${existing.controlPort} cdp=${existing.cdpPort}`
    );
    return;
  }
  if (pointer) {
    throw new Error(
      `Found stale runtime state for "${profileId}". Run 'cbr runtime stop ${profileId}' before starting a new instance.`
    );
  }

  const runtimeInstanceId = makeRuntimeInstanceId(profileId);
  const stateFile = getStateFileForInstance(runtimeInstanceId, defaults);
  const authToken = Bun.randomUUIDv7().replace(/-/g, '');

  if (profile.network.proxy?.kind === 'socks5' && profile.network.tunnel) {
    await ensureTunnel(profile.network.tunnel, profile.network.proxy.port);
  }

  const requestedControlPort = parseFlag(args, '--control-port');
  const requestedCdpPort = parseFlag(args, '--cdp-port');
  const bun = resolveBunExecutable();
  const proc = Bun.spawn(
    [
      bun,
      'run',
      resolveServerScript(),
      `--profile-id=${profileId}`,
      `--config-path=${configPath}`,
      `--runtime-instance-id=${runtimeInstanceId}`,
      `--state-file=${stateFile}`,
      `--auth-token=${authToken}`,
      ...(requestedControlPort ? [`--control-port=${requestedControlPort}`] : []),
      ...(requestedCdpPort ? [`--cdp-port=${requestedCdpPort}`] : []),
    ],
    {
      stdout: 'ignore',
      stderr: 'inherit',
      detached: true,
      env: { ...process.env },
    }
  );
  proc.unref();

  const state = await waitForStateFile(stateFile);
  writePointerForState(profileId, state, configPath);
  console.log(
    `${profileId} runtime ready. instance=${state.runtimeInstanceId} control=${state.controlPort} cdp=${state.cdpPort}`
  );
}

async function stopRuntime(target: string): Promise<void> {
  const configPath = getProfilesConfigPath();
  const profiles = listProfiles(configPath);
  const profileIds = new Set(profiles.map((value) => value.profileId));

  let state: RuntimeInstanceState | null = null;
  let profileId = target;
  if (profileIds.has(target)) {
    const pointer = readPointer(target, configPath);
    state = readStateFromPointer(target, configPath);
    if (!state && pointer) {
      clearPointer(target, configPath);
      const { profile } = getProfileConfig(target, configPath);
      if (profile.network.proxy?.kind === 'socks5') {
        killTunnel(profile.network.proxy.port);
      }
      console.log(`Cleared stale runtime pointer for ${target}.`);
      return;
    }
  } else {
    for (const candidate of profiles) {
      const maybe = readStateFromPointer(candidate.profileId, configPath);
      if (maybe?.runtimeInstanceId === target) {
        state = maybe;
        profileId = candidate.profileId;
        break;
      }
    }
  }

  if (!state) {
    throw new Error(`No runtime found for "${target}"`);
  }

  try {
    await fetchProtected(state, '/v1/stop', { method: 'POST' });
  } catch {
    // Fall back to local process kill handled by stale state cleanup.
  }

  const { profile } = getProfileConfig(profileId, configPath);
  if (profile.network.proxy?.kind === 'socks5') {
    killTunnel(profile.network.proxy.port);
  }

  try {
    unlinkSync(state.stateFile);
  } catch {}
  clearPointer(profileId, configPath);

  console.log(`Stopped ${profileId}.`);
}

async function runtimeStatus(profileId?: string): Promise<void> {
  const profiles = profileId ? [getProfileConfig(profileId).profile] : listProfiles();
  for (const profile of profiles) {
    const state = readStateFromPointer(profile.profileId);
    if (!state) {
      console.log(`${profile.profileId}: stopped`);
      continue;
    }
    const healthy = await isHealthy(state);
    const tunnelHealthy = profile.network.proxy?.kind === 'socks5'
      ? checkTunnel(profile.network.proxy.port)
      : true;
    console.log(
      `${profile.profileId}: ${healthy ? 'healthy' : 'unhealthy'} control=${state.controlPort} cdp=${state.cdpPort} tunnel=${tunnelHealthy ? 'up' : 'down'}`
    );
  }
}

async function runtimeAttach(profileId: string): Promise<void> {
  const state = readStateFromPointer(profileId);
  if (!state || !(await isHealthy(state))) {
    throw new Error(`No healthy runtime found for "${profileId}"`);
  }
  console.log(`http://127.0.0.1:${state.cdpPort}`);
}

async function pageOpen(profileId: string, url: string): Promise<void> {
  const state = readStateFromPointer(profileId);
  if (!state || !(await isHealthy(state))) {
    throw new Error(`No healthy runtime found for "${profileId}"`);
  }
  const result = await fetchProtected<{ url: string; title: string }>(
    state,
    '/v1/page/open',
    { method: 'POST', body: JSON.stringify({ url }) }
  );
  console.log(JSON.stringify(result, null, 2));
}

async function captureFullPage(profileId: string, pageUrl?: string): Promise<void> {
  const state = readStateFromPointer(profileId);
  if (!state || !(await isHealthy(state))) {
    throw new Error(`No healthy runtime found for "${profileId}"`);
  }
  const result = await fetchProtected<{ outPath: string; filename: string }>(
    state,
    '/v1/capture/full-page',
    { method: 'POST', body: JSON.stringify({ pageUrl }) }
  );
  console.log(JSON.stringify(result, null, 2));
}

async function daemonHealth(profileId: string): Promise<void> {
  const state = readStateFromPointer(profileId);
  if (!state) {
    throw new Error(`No runtime found for "${profileId}"`);
  }
  console.log(JSON.stringify(await fetchHealth(state.controlPort), null, 2));
}

async function buildMacOsApp(profileId: string, outputAppPath: string): Promise<void> {
  const script = resolveBuildScript();
  const proc = Bun.spawnSync(['zsh', script, profileId, outputAppPath], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, CBR_CLI_PATH: path.resolve('dist', 'cbr') },
  });
  if (proc.exitCode !== 0) {
    throw new Error(`build-macos-app failed with exit code ${proc.exitCode}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printUsage();
    return;
  }

  const [noun, verb, ...rest] = args;

  if (noun === 'profile' && verb === 'list') {
    console.log(JSON.stringify(listProfiles(), null, 2));
    return;
  }

  if (noun === 'runtime' && verb === 'start') {
    const profileId = rest[0];
    if (!profileId) throw new Error('Usage: cbr runtime start <profile-id>');
    await startRuntime(profileId, rest.slice(1));
    return;
  }

  if (noun === 'runtime' && verb === 'stop') {
    const target = rest[0];
    if (!target) throw new Error('Usage: cbr runtime stop <profile-id|runtime-instance-id>');
    await stopRuntime(target);
    return;
  }

  if (noun === 'runtime' && verb === 'status') {
    await runtimeStatus(rest[0]);
    return;
  }

  if (noun === 'runtime' && verb === 'attach') {
    const profileId = rest[0];
    if (!profileId) throw new Error('Usage: cbr runtime attach <profile-id>');
    await runtimeAttach(profileId);
    return;
  }

  if (noun === 'page' && verb === 'open') {
    const [profileId, url] = rest;
    if (!profileId || !url) throw new Error('Usage: cbr page open <profile-id> <url>');
    await pageOpen(profileId, url);
    return;
  }

  if (noun === 'capture' && verb === 'full-page') {
    const profileId = rest[0];
    if (!profileId) throw new Error('Usage: cbr capture full-page <profile-id> [--page-url URL]');
    await captureFullPage(profileId, parseFlag(rest, '--page-url'));
    return;
  }

  if (noun === 'daemon' && verb === 'health') {
    const profileId = rest[0];
    if (!profileId) throw new Error('Usage: cbr daemon health <profile-id>');
    await daemonHealth(profileId);
    return;
  }

  if (noun === 'macos' && verb === 'build-app') {
    const [profileId, outputAppPath] = rest;
    if (!profileId || !outputAppPath) {
      throw new Error('Usage: cbr macos build-app <profile-id> <output-app-path>');
    }
    await buildMacOsApp(profileId, outputAppPath);
    return;
  }

  throw new Error(`Unknown command: ${args.join(' ')}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
