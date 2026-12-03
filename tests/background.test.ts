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
  hasDebuggerPermission: vi.fn(),
}));

vi.mock('../src/pdf/chromium', () => ({
  captureTabAsPdf: mocks.captureTabAsPdf,
  hasDebuggerPermission: mocks.hasDebuggerPermission,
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
  captureFaithful: false,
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
    mocks.hasDebuggerPermission.mockResolvedValue(true);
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
      tabs: {},
      scripting: {},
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

  it('no crea artefactos parciales cuando el permiso se pierde', async () => {
    mocks.hasDebuggerPermission.mockResolvedValue(false);

    const response = await dispatch({
      version: 1,
      type: 'capture/selection-ready',
      collectionId: collection.id,
      faithful: true,
      payload,
    });

    expect(response.ok).toBe(false);
    expect(response.error).toContain('Se perdió el permiso');
    expect(mocks.captureTabAsPdf).not.toHaveBeenCalled();
    expect(mocks.addCapture).not.toHaveBeenCalled();
  });

  it('exige el PDF visual aunque reciba un mensaje interno antiguo', async () => {
    const visualPdf = new ArrayBuffer(12);
    mocks.captureTabAsPdf.mockResolvedValue(visualPdf);

    const response = await dispatch({
      version: 1,
      type: 'capture/selection-ready',
      collectionId: collection.id,
      faithful: false,
      payload,
    });

    expect(response.ok).toBe(true);
    expect(mocks.captureTabAsPdf).toHaveBeenCalledWith(21, DEFAULT_PRINT_SETTINGS);
    expect(mocks.addCapture).toHaveBeenCalledWith(collection.id, payload, visualPdf);
  });

  it('rechaza órdenes de captura que no vienen de páginas de la extensión', async () => {
    const response = await dispatch(
      { version: 1, type: 'capture/full', collectionId: collection.id, faithful: true },
      tabSender,
    );
    expect(response).toEqual({ ok: false, error: 'Mensaje no autorizado.' });
  });

  it('rechaza capturas de otras extensiones, subframes o con datos inválidos', async () => {
    const message: RuntimeMessage = {
      version: 1,
      type: 'capture/selection-ready',
      collectionId: collection.id,
      faithful: true,
      payload,
    };
    expect((await dispatch(message, { ...tabSender, id: 'otra' })).ok).toBe(false);
    expect((await dispatch(message, { ...tabSender, frameId: 3 })).ok).toBe(false);
    expect((await dispatch(message, { ...tabSender, url: 'https://otra.test/' })).ok).toBe(false);
    expect(
      (await dispatch({ ...message, payload: { ...payload, document: null } as unknown as typeof payload })).ok,
    ).toBe(false);
    expect(mocks.captureTabAsPdf).not.toHaveBeenCalled();
    expect(mocks.addCapture).not.toHaveBeenCalled();
  });
});
