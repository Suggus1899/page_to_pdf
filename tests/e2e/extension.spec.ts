import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type BrowserContext } from '@playwright/test';
import { launchExtension, type LaunchedExtension } from './launch';

const extensionPath = path.resolve('.output/chrome-mv3');

test.describe('build Chromium sin empaquetar', () => {
  let launched: LaunchedExtension;
  let context: BrowserContext;

  test.beforeAll(async () => {
    launched = await launchExtension(extensionPath);
    context = launched.context;
  });

  test.afterAll(async () => {
    await launched?.close();
  });

  test('declara debugger como permiso requerido', () => {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8'),
    );
    if (!parsed || typeof parsed !== 'object') throw new Error('El manifiesto generado no es válido.');
    const manifest = parsed as Record<string, unknown>;

    expect(manifest.permissions).toContain('debugger');
    expect(manifest.optional_permissions).toBeUndefined();
    // The 127.0.0.1 grant belongs to the `--mode e2e` build only.
    expect(manifest.host_permissions).toBeUndefined();
  });

  test('incluye la identidad visual en el manifiesto', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(extensionPath, 'manifest.json'), 'utf8'),
    ) as { icons?: Record<string, string>; action?: { default_icon?: Record<string, string> } };

    for (const size of ['16', '32', '48', '128']) {
      expect(manifest.icons?.[size]).toBe(`icons/icon-${size}.png`);
      expect(manifest.action?.default_icon?.[size]).toBe(`icons/icon-${size}.png`);
      expect(existsSync(path.join(extensionPath, `icons/icon-${size}.png`))).toBe(true);
    }
  });

  test('abre popup y administrador usando el mismo paquete', async () => {
    const { extensionId } = launched;

    const popup = await context.newPage();
    const popupErrors: string[] = [];
    popup.on('pageerror', (error) => popupErrors.push(error.message));
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup.locator('img.brand-mark')).toBeVisible();
    await expect(popup.getByRole('heading', { name: 'Colección Web PDF' })).toBeVisible();
    await expect(popup.getByRole('button', { name: 'Capturar web completa' })).toBeEnabled();
    await expect(popup.getByRole('combobox', { name: 'Colección activa' })).toContainText(
      'Mi primera colección',
    );

    const manager = await context.newPage();
    const managerErrors: string[] = [];
    manager.on('pageerror', (error) => managerErrors.push(error.message));
    await manager.goto(`chrome-extension://${extensionId}/manager.html`);
    await expect(manager.locator('img.brand-mark')).toBeVisible();
    await expect(manager.getByRole('heading', { name: 'Colección Web PDF' })).toBeVisible();
    await expect(manager.getByRole('button', { name: 'Exportar PDF visual' })).toBeDisabled();
    await expect(manager.getByRole('button', { name: 'Exportar versión IA' })).toBeDisabled();
    await expect(manager.getByText('La colección está vacía')).toBeVisible();
    await manager.reload();
    await expect(manager.getByText('Mi primera colección')).toBeVisible();

    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 1024, height: 768 },
      { width: 720, height: 800 },
    ]) {
      await manager.setViewportSize(viewport);
      expect(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }

    expect(popupErrors).toEqual([]);
    expect(managerErrors).toEqual([]);
  });
});

test.describe('interfaz en inglés', () => {
  let launched: LaunchedExtension;

  test.beforeAll(async () => {
    launched = await launchExtension(extensionPath, 'en-US');
  });

  test.afterAll(async () => {
    await launched?.close();
  });

  test('sigue el idioma del navegador en popup, administrador y datos iniciales', async () => {
    const { context, extensionId } = launched;
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(popup).toHaveTitle('Web PDF Collection');
    await expect(popup.locator('html')).toHaveAttribute('lang', 'en');
    await expect(popup.getByRole('button', { name: 'Capture full page' })).toBeEnabled();
    // Created by the service worker, so it proves the worker picked English too.
    await expect(popup.getByRole('combobox', { name: 'Active collection' })).toContainText(
      'My first collection',
    );

    const manager = await context.newPage();
    await manager.goto(`chrome-extension://${extensionId}/manager.html`);
    await expect(manager).toHaveTitle('Manager · Web PDF Collection');
    await expect(manager.getByRole('button', { name: 'Export visual PDF' })).toBeDisabled();
  });
});
