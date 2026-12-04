import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type BrowserContext, type Worker } from '@playwright/test';

export interface LaunchedExtension {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  close: () => Promise<void>;
}

/**
 * Loads an unpacked build in a fresh profile. `language` drives both the browser UI
 * locale (service worker, `_locales`) and page emulation, so every context agrees.
 */
export async function launchExtension(
  extensionPath: string,
  language: 'es-ES' | 'en-US' = 'es-ES',
): Promise<LaunchedExtension> {
  const profileDirectory = mkdtempSync(path.join(tmpdir(), 'collection-web-pdf-e2e-'));
  const context = await chromium.launchPersistentContext(profileDirectory, {
    executablePath: process.env.BROWSER_EXECUTABLE ?? chromium.executablePath(),
    headless: false,
    locale: language,
    // Linux Chromium takes its UI locale from LANGUAGE, not from --lang.
    env: { ...process.env, LANGUAGE: language.replace('-', '_') },
    args: [
      '--no-first-run',
      '--disable-default-apps',
      `--lang=${language}`,
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return {
    context,
    worker,
    extensionId: new URL(worker.url()).host,
    close: async () => {
      await context.close();
      if (profileDirectory.startsWith(tmpdir())) {
        rmSync(profileDirectory, { recursive: true, force: true });
      }
    },
  };
}
