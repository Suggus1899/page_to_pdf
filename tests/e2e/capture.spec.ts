import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';

/**
 * Real capture against a local page. Uses the `--mode e2e` build, which adds a host
 * permission for 127.0.0.1 so the runtime can be injected without a toolbar click.
 * devwf: the popup → `capture/start` hop is covered by unit tests; a popup opened in a
 * tab has `sender.tab` set and is rejected by design, so this suite starts at the
 * injection step `startCapture` performs.
 */
const executablePath = process.env.BROWSER_EXECUTABLE ?? chromium.executablePath();
const extensionPath = path.resolve('.output/chrome-mv3-e2e');
const fixture = readFileSync(path.resolve('tests/fixtures/site/index.html'));

function serveFixture(): Promise<Server> {
  const server = createServer((request, response) => {
    if (request.url === '/' || request.url === '/index.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(fixture);
      return;
    }
    response.writeHead(404).end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function startCapture(worker: Worker, page: Page, mode: 'full' | 'select'): Promise<void> {
  await worker.evaluate(
    async ({ url, mode }) => {
      const [tab] = await chrome.tabs.query({ url });
      if (tab?.id === undefined) throw new Error(`No tab for ${url}`);
      const [collection] = await new Promise<Array<{ id: string }>>((resolve, reject) => {
        const request = indexedDB.open('collection-web-pdf');
        request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
        request.onsuccess = () => {
          const read = request.result.transaction('collections').objectStore('collections').getAll();
          read.onsuccess = () => resolve(read.result as Array<{ id: string }>);
          read.onerror = () => reject(read.error ?? new Error('IndexedDB'));
        };
      });
      if (!collection) throw new Error('No default collection');
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['/capture.js'] });
      const response: { ok: boolean; error?: string } = await chrome.tabs.sendMessage(tab.id, {
        version: 2,
        type: 'content/start',
        mode,
        collectionId: collection.id,
      });
      if (!response.ok) throw new Error(response.error);
    },
    { url: page.url(), mode },
  );
}

test.describe('captura real en Chromium', () => {
  let context: BrowserContext;
  let worker: Worker;
  let server: Server;
  let baseUrl: string;
  let profileDirectory: string;

  test.beforeAll(async () => {
    server = await serveFixture();
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    profileDirectory = mkdtempSync(path.join(tmpdir(), 'collection-web-pdf-capture-'));
    context = await chromium.launchPersistentContext(profileDirectory, {
      executablePath,
      headless: false,
      args: [
        '--no-first-run',
        '--disable-default-apps',
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    // onInstalled creates the default collection asynchronously.
    await expect
      .poll(() =>
        worker.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const request = indexedDB.open('collection-web-pdf');
              request.onsuccess = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains('collections')) return resolve(0);
                const count = db.transaction('collections').objectStore('collections').count();
                count.onsuccess = () => resolve(count.result);
              };
              request.onerror = () => resolve(0);
            }),
        ),
      )
      .toBe(1);
  });

  test.afterAll(async () => {
    await context?.close();
    server?.close();
    if (profileDirectory?.startsWith(tmpdir())) {
      rmSync(profileDirectory, { recursive: true, force: true });
    }
  });

  test('guarda la página completa y la muestra en el administrador', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);
    await startCapture(worker, page, 'full');

    await page.getByRole('dialog', { name: 'Confirmar captura' }).getByRole('button', { name: 'Guardar vista' }).click();
    await expect(page.getByText('Vista guardada en la colección.')).toBeVisible({ timeout: 20_000 });

    const extensionId = new URL(worker.url()).host;
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/manager.html`);
    await expect(manager.getByRole('textbox', { name: 'Título de la vista' })).toHaveValue('Laboratorio multivista');
    await expect(manager.getByRole('button', { name: 'Exportar PDF visual' })).toBeEnabled();
    await expect(manager.getByText('Página completa')).toBeVisible();
    await manager.close();
    await page.close();
  });

  test('captura una sección elegida solo con el teclado', async () => {
    const page = await context.newPage();
    await page.goto(baseUrl);
    await startCapture(worker, page, 'select');

    const selector = page.getByRole('dialog', { name: 'Selector de secciones' });
    await expect(selector).toBeVisible();
    await page.keyboard.press('ArrowRight'); // cursor on <main>
    await page.keyboard.press('ArrowDown'); // first block: <h1>
    await expect(selector.getByText('Bloque actual: h1')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(selector.getByText(/1 incluidos/)).toBeVisible();

    await selector.getByRole('button', { name: 'Vista previa' }).click();
    const preview = page.getByRole('dialog', { name: 'Vista previa de la selección' });
    await expect(preview.frameLocator('iframe').getByText('Estado de SPA')).toBeVisible();
    await preview.getByRole('button', { name: 'Guardar vista' }).click();
    await expect(page.getByText('Vista guardada en la colección.')).toBeVisible({ timeout: 20_000 });

    const extensionId = new URL(worker.url()).host;
    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/manager.html`);
    await expect(manager.getByText('Secciones', { exact: true })).toBeVisible();
    await manager.close();
    await page.close();
  });
});
