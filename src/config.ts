import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';

export interface ProfileBrowserConfig {
  profileDir: string;
  fingerprintSeed?: number;
  timezone: string;
  locale: string;
  executablePath?: string;
  extensionPaths?: string[];
}

export interface ProfileProxyConfig {
  kind: 'socks5';
  host: string;
  port: number;
}

export interface ProfileTunnelConfig {
  mode: 'ssh-key';
  host: string;
  user: string;
  sshKeyPath: string;
}

export interface ProfileMacOsConfig {
  bundleId?: string;
}

export interface ProfileConfig {
  profileId: string;
  displayName: string;
  browser: ProfileBrowserConfig;
  network: {
    proxy?: ProfileProxyConfig;
    tunnel?: ProfileTunnelConfig;
  };
  macos?: ProfileMacOsConfig;
}

export interface RuntimeDefaults {
  stateRoot: string;
  logRoot: string;
  extensionsRoot: string;
  downloadsRoot: string;
}

export interface ProfilesConfig {
  version: number;
  defaults?: Partial<RuntimeDefaults>;
  profiles: Record<string, ProfileConfig>;
}

export interface RuntimeInstanceState {
  profileId: string;
  runtimeInstanceId: string;
  pid: number;
  controlPort: number;
  cdpPort: number;
  authToken: string;
  stateFile: string;
  startedAt: string;
  status: 'starting' | 'healthy' | 'stopping' | 'stopped';
}

export function expandHome(input: string): string {
  if (input === '~') return homedir();
  if (input.startsWith('~/')) return join(homedir(), input.slice(2));
  return input;
}

export function ensureDir(pathname: string): string {
  mkdirSync(pathname, { recursive: true });
  return pathname;
}

export function ensureParentDir(pathname: string): string {
  mkdirSync(dirname(pathname), { recursive: true });
  return pathname;
}

export function getProfilesConfigPath(): string {
  return resolve(
    expandHome(
      process.env.CBR_PROFILES_CONFIG ||
        '~/.config/cloakbrowser-runtime/profiles.json'
    )
  );
}

export function getDefaultRoots(
  config?: ProfilesConfig
): RuntimeDefaults {
  const defaults = config?.defaults ?? {};
  return {
    stateRoot: resolve(
      expandHome(
        defaults.stateRoot || '~/.local/state/cloakbrowser-runtime'
      )
    ),
    logRoot: resolve(
      expandHome(
        defaults.logRoot || '~/.local/state/cloakbrowser-runtime/logs'
      )
    ),
    extensionsRoot: resolve(
      expandHome(
        defaults.extensionsRoot ||
          '~/.local/share/cloakbrowser-runtime/extensions'
      )
    ),
    downloadsRoot: resolve(
      expandHome(
        defaults.downloadsRoot || '~/Downloads/cloakbrowser-runtime'
      )
    ),
  };
}

export function validateProfileId(profileId: string): void {
  if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(profileId)) {
    throw new Error(
      `Invalid profileId "${profileId}". Expected /^[a-z0-9][a-z0-9-]{1,31}$/`
    );
  }
}

export function normalizeProfile(
  profile: ProfileConfig,
  defaults: RuntimeDefaults
): ProfileConfig {
  validateProfileId(profile.profileId);
  return {
    ...profile,
    browser: {
      ...profile.browser,
      profileDir: resolve(expandHome(profile.browser.profileDir)),
      executablePath: profile.browser.executablePath
        ? resolve(expandHome(profile.browser.executablePath))
        : undefined,
      extensionPaths: profile.browser.extensionPaths?.map((value) =>
        resolve(expandHome(value))
      ),
    },
    network: {
      proxy: profile.network.proxy,
      tunnel: profile.network.tunnel
        ? {
            ...profile.network.tunnel,
            sshKeyPath: resolve(expandHome(profile.network.tunnel.sshKeyPath)),
          }
        : undefined,
    },
    macos: profile.macos
      ? {
          ...profile.macos,
        }
      : undefined,
  };
}

export function loadProfilesConfig(configPath = getProfilesConfigPath()): {
  config: ProfilesConfig;
  defaults: RuntimeDefaults;
} {
  if (!existsSync(configPath)) {
    throw new Error(`Profiles config not found at ${configPath}`);
  }

  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as ProfilesConfig;
  if (parsed.version !== 1) {
    throw new Error(`Unsupported config version "${parsed.version}". Expected 1.`);
  }

  const defaults = getDefaultRoots(parsed);
  const normalizedProfiles: Record<string, ProfileConfig> = {};
  for (const [profileId, profile] of Object.entries(parsed.profiles || {})) {
    if (profileId !== profile.profileId) {
      throw new Error(
        `Profile key "${profileId}" does not match profileId "${profile.profileId}".`
      );
    }
    normalizedProfiles[profileId] = normalizeProfile(profile, defaults);
  }

  return {
    config: {
      ...parsed,
      profiles: normalizedProfiles,
    },
    defaults,
  };
}

export function listProfiles(configPath = getProfilesConfigPath()): ProfileConfig[] {
  const { config } = loadProfilesConfig(configPath);
  return Object.values(config.profiles);
}

export function getProfileConfig(
  profileId: string,
  configPath = getProfilesConfigPath()
): { profile: ProfileConfig; defaults: RuntimeDefaults; configPath: string } {
  const loaded = loadProfilesConfig(configPath);
  const profile = loaded.config.profiles[profileId];
  if (!profile) {
    throw new Error(
      `Profile "${profileId}" not found in ${configPath}. Available: ${Object.keys(
        loaded.config.profiles
      ).join(', ')}`
    );
  }

  return {
    profile,
    defaults: loaded.defaults,
    configPath,
  };
}

export function makeRuntimeInstanceId(profileId: string, now = new Date()): string {
  const iso = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const shortHex = Bun.randomUUIDv7().slice(-6).replace(/-/g, '');
  return `${profileId}-${iso}-${shortHex}`;
}

export function getInstancesRoot(defaults: RuntimeDefaults): string {
  return join(defaults.stateRoot, 'instances');
}

export function getProfilesStateRoot(defaults: RuntimeDefaults): string {
  return join(defaults.stateRoot, 'profiles');
}

export function getCurrentPointerPath(
  profileId: string,
  defaults: RuntimeDefaults
): string {
  return join(getProfilesStateRoot(defaults), profileId, 'current.json');
}

export function getStateFileForInstance(
  runtimeInstanceId: string,
  defaults: RuntimeDefaults
): string {
  return join(getInstancesRoot(defaults), `${runtimeInstanceId}.json`);
}

export function getDownloadsDir(
  profileId: string,
  defaults: RuntimeDefaults
): string {
  return join(defaults.downloadsRoot, profileId);
}

export function readJsonFile<T>(pathname: string): T | null {
  try {
    return JSON.parse(readFileSync(pathname, 'utf8')) as T;
  } catch {
    return null;
  }
}

export function writeJsonFile(pathname: string, value: unknown): void {
  ensureParentDir(pathname);
  writeFileSync(pathname, JSON.stringify(value, null, 2), { mode: 0o600 });
}
