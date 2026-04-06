import { ensureBinary, launchPersistentContext } from 'cloakbrowser';
import type { BrowserContext } from 'playwright-core';
import { mkdirSync } from 'fs';
import { getDownloadsDir, type ProfileConfig, type RuntimeDefaults } from './config';

export interface BrowserLaunchInput {
  profile: ProfileConfig;
  defaults: RuntimeDefaults;
  cdpPort: number;
}

export class BrowserManager {
  private context: BrowserContext | null = null;
  public cdpPort = 0;

  async launch(input: BrowserLaunchInput): Promise<void> {
    const { profile, defaults, cdpPort } = input;
    await ensureBinary();

    const downloadsDir = getDownloadsDir(profile.profileId, defaults);
    mkdirSync(downloadsDir, { recursive: true });

    const args = [`--remote-debugging-port=${cdpPort}`];
    if (typeof profile.browser.fingerprintSeed === 'number') {
      args.push(`--fingerprint=${profile.browser.fingerprintSeed}`);
    }
    if (profile.browser.extensionPaths?.length) {
      const joined = profile.browser.extensionPaths.join(',');
      args.push(`--disable-extensions-except=${joined}`);
      args.push(`--load-extension=${joined}`);
    }

    this.context = await launchPersistentContext({
      userDataDir: profile.browser.profileDir,
      headless: false,
      proxy: profile.network.proxy
        ? {
            server: `${profile.network.proxy.kind}://${profile.network.proxy.host}:${profile.network.proxy.port}`,
          }
        : undefined,
      humanize: true,
      geoip: true,
      args,
      timezone: profile.browser.timezone,
      locale: profile.browser.locale,
      launchOptions: {
        executablePath: profile.browser.executablePath,
        downloadsPath: downloadsDir,
      },
    });

    this.cdpPort = cdpPort;
    this.context.on('close', () => {
      if (this.context) {
        console.error('[cbr] Browser context closed unexpectedly.');
      }
    });
  }

  async close(): Promise<void> {
    if (!this.context) return;
    const active = this.context;
    this.context = null;
    active.removeAllListeners('close');
    await Promise.race([
      active.close(),
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]).catch(() => {});
  }

  async isHealthy(): Promise<boolean> {
    if (!this.context) return false;
    try {
      const page = this.context.pages()[0];
      if (!page) return true;
      await Promise.race([
        page.evaluate('1'),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('timeout')), 2_000)
        ),
      ]);
      return true;
    } catch {
      return false;
    }
  }
}
