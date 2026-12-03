import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PRINT_SETTINGS,
  type CapturePayload,
  type CollectionDraft,
} from '../src/domain/types';
import type { RuntimeMessage, RuntimeResponse } from '../src/runtime/messages';

const mocks = vi.hoisted(() => ({
  addCapture: vi.fn(),
  captureTabAsPdf: vi.fn(),
  ensureDefaultCollection: vi.fn(),
  getCollection: vi.fn(),
  getTab: vi.fn(),
  query: vi.fn(),
  sendTabMessage: vi.fn(),
  executeScript: vi.fn(),
}));

vi.mock('../src/pdf/chromium', () => ({
  captureTabAsPdf: mocks.captureTabAsPdf,
}));

vi.mock('../src/storage/database', () => ({
  addCapture: mocks.addCapture,
  ensureDefaultCollection: mocks.ensureDefaultCollection,
  getCollection: mocks.getCollection,
}));

const collection: CollectionDraft = {
  id: 'collection-1',
  name: 'Visual',
  createdAt: '2026-09-09T12:00:00.000Z',
  updatedAt: '2026-09-09T12:00:00.000Z',
  itemCount: 0,
  bytesUsed: 0,
  status: 'ready',
  printSettings: DEFAULT_PRINT_SETTINGS,
};

const payload: CapturePayload = {
  title: 'Estado SPA',
  url: 'https://example.test/app',
  capturedAt: '2026-09-09T12:00:00.000Z',
  viewport: { width: 1280, height: 720, devicePixelRatio: 1 },
  scope: { kind: 'selection', included: ['main'], excluded: [] },
  warnings: [],
  document: {
    schemaVersion: 1,
    title: 'Estado SPA',
    url: 'https://example.test/app',
    capturedAt: '2026-09-09T12:00:00.000Z',
    language: 'es',
    blocks: [{ type: 'paragraph', text: 'Contenido', links: [] }],
  },
};

type RuntimeListener = (
  message: unknown,
  sender: Browser.runtime.MessageSender,
  sendResponse: (response: RuntimeResponse) => void,
) => boolean | undefined;

describe('coordinador de captura visual', () => {
  let runtimeListener: RuntimeListener | undefined;

  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
    runtimeListener = undefined;
    mocks.getCollection.mockResolvedValue(collection);
    mocks.getTab.mockResolvedValue({ id: 21, url: payload.url });
    mocks.query.mockResolvedValue([{ id: 21, url: payload.url }]);
    mocks.sendTabMessage.mockResolvedValue({ ok: true });
    mocks.executeScript.mockResolvedValue([]);
    mocks.captureTabAsPdf.mockResolvedValue(new ArrayBuffer(12));
    mocks.addCapture.mockResolvedValue({ id: 'item-1' });

    vi.stubGlobal('defineBackground', (setup: () => void) => setup());
    vi.stubGlobal('browser', {
      runtime: {
        id: 'extension-id',
        getURL: (path: string) => 'chrome-extension://extension-id' + path,
        onInstalled: { addListener: vi.fn() },
        onMessage: {
          addListener: vi.fn((listener: RuntimeListener) => {
            runtimeListener = listener;
          }),
        },
      },
      action: {
        setBadgeBackgroundColor: vi.fn().mockResolvedValue(undefined),
        setBadgeText: vi.fn().mockResolvedValue(undefined),
      },
      tabs: { get: mocks.getTab, query: mocks.query, sendMessage: mocks.sendTabMessage },
      scripting: { executeScript: mocks.executeScript },
    });

    await import('../entrypoints/background');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const tabSender = {
    id: 'extension-id',
    tab: { id: 21 } as Browser.tabs.Tab,
    frameId: 0,
    url: payload.url,
  } as Browser.runtime.MessageSender;

  async function dispatch(
    message: RuntimeMessage,
    sender: Browser.runtime.MessageSender = tabSender,
  ): Promise<RuntimeResponse> {
    if (!runtimeListener) throw new Error('El listener de fondo no fue registrado.');
    return new Promise((resolve) => {
      expect(runtimeListener?.(message, sender, resolve)).toBe(true);
    });
  }

  const ready: RuntimeMessage = {
    version: 2,
    type: 'capture/ready',
    collectionId: collection.id,
    payload,
  };
  const popupSender = {
    id: 'extension-id',
    url: 'chrome-extension://extension-id/popup.html',
  } as Browser.runtime.MessageSender;

  it('inicia la captura en la pestaña activa sin esperar al usuario', async () => {
    const response = await dispatch(
      { version: 2, type: 'capture/start', mode: 'select', collectionId: collection.id },
      popupSender,
    );

    expect(response.ok).toBe(true);
    expect(mocks.executeScript).toHaveBeenCalledWith({ target: { tabId: 21 }, files: ['/capture.js'] });
    expect(mocks.sendTabMessage).toHaveBeenCalledWith(21, {
      version: 2,
      type: 'content/start',
      mode: 'select',
      collectionId: collection.id,
    });
  });

  it('imprime y guarda la vista cuando la página está lista', async () => {
    const visualPdf = new ArrayBuffer(12);
    mocks.captureTabAsPdf.mockResolvedValue(visualPdf);

    const response = await dispatch(ready);

    expect(response.ok).toBe(true);
    expect(mocks.captureTabAsPdf).toHaveBeenCalledWith(21, DEFAULT_PRINT_SETTINGS);
    expect(mocks.addCapture).toHaveBeenCalledWith(collection.id, payload, visualPdf);
  });

  it('no guarda nada si la pestaña navegó antes de imprimir', async () => {
    mocks.getTab.mockResolvedValue({ id: 21, url: 'https://example.test/otra' });

    const response = await dispatch(ready);

    expect(response.ok).toBe(false);
    expect(response.error).toContain('La página cambió');
    expect(mocks.captureTabAsPdf).not.toHaveBeenCalled();
    expect(mocks.addCapture).not.toHaveBeenCalled();
  });

  it('no crea artefactos parciales si falla el PDF visual', async () => {
    mocks.captureTabAsPdf.mockRejectedValue(new Error('El PDF visual necesita el permiso de captura avanzada.'));

    const response = await dispatch(ready);

    expect(response).toEqual({ ok: false, error: 'El PDF visual necesita el permiso de captura avanzada.' });
    expect(mocks.addCapture).not.toHaveBeenCalled();
  });

  it('rechaza órdenes de captura que no vienen de páginas de la extensión', async () => {
    const response = await dispatch(
      { version: 2, type: 'capture/start', mode: 'full', collectionId: collection.id },
      tabSender,
    );
    expect(response).toEqual({ ok: false, error: 'Mensaje no autorizado.' });
    expect(mocks.executeScript).not.toHaveBeenCalled();
  });

  it('rechaza capturas de otras extensiones, subframes o con datos inválidos', async () => {
    expect((await dispatch(ready, { ...tabSender, id: 'otra' })).ok).toBe(false);
    expect((await dispatch(ready, { ...tabSender, frameId: 3 })).ok).toBe(false);
    expect((await dispatch(ready, { ...tabSender, url: 'https://otra.test/' })).ok).toBe(false);
    expect(
      (await dispatch({ ...ready, payload: { ...payload, document: null } as unknown as CapturePayload })).ok,
    ).toBe(false);
    expect(mocks.captureTabAsPdf).not.toHaveBeenCalled();
    expect(mocks.addCapture).not.toHaveBeenCalled();
  });

  it('acepta la captura si solo cambió el fragmento de la URL', async () => {
    mocks.getTab.mockResolvedValue({ id: 21, url: payload.url + '#seccion-2' });
    expect((await dispatch(ready)).ok).toBe(true);
    expect(mocks.addCapture).toHaveBeenCalled();
  });
});
