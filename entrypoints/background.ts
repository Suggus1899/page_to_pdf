import type { CapturePayload } from '../src/domain/types';
import { captureTabAsPdf } from '../src/pdf/chromium';
import {
  isCapturePayload,
  isRuntimeMessage,
  MESSAGE_PROTOCOL_VERSION,
  type RuntimeMessage,
  type RuntimeResponse,
} from '../src/runtime/messages';
import { addCapture, ensureDefaultCollection, getCollection } from '../src/storage/database';

type InjectableTab = Browser.tabs.Tab & { id: number; url: string };

function assertInjectable(tab: Browser.tabs.Tab): asserts tab is InjectableTab {
  if (tab.id === undefined || !tab.url || !/^(https?|file):/i.test(tab.url)) {
    throw new Error('Esta página está protegida por el navegador y no puede capturarse.');
  }
}

async function activeTab(): Promise<InjectableTab> {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error('No se encontró una pestaña activa.');
  assertInjectable(tab);
  return tab;
}

async function injectCaptureRuntime(tab: InjectableTab): Promise<void> {
  try {
    await browser.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['/capture.js'],
    });
  } catch (error) {
    if (tab.url.startsWith('file:')) {
      throw new Error(
        'Para capturar archivos locales, activa «Permitir acceso a URL de archivo» en los detalles de la extensión.',
      );
    }
    throw error;
  }
}

function withoutHash(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}

/**
 * Fails when the tab navigated after the page was prepared, so no stale view is stored.
 * The fragment is ignored: scrollspy pages rewrite it while content is prepared.
 */
async function assertTabUnchanged(tabId: number, expectedUrl: string): Promise<void> {
  const tab = await browser.tabs.get(tabId).catch(() => undefined);
  const current = withoutHash(tab?.url);
  if (!current || current !== withoutHash(expectedUrl)) {
    throw new Error('La página cambió antes de imprimirla. Vuelve a capturar la vista.');
  }
}

async function storeCapture(
  tabId: number,
  collectionId: string,
  payload: CapturePayload,
): Promise<RuntimeResponse> {
  const collection = await getCollection(collectionId);
  if (!collection) return { ok: false, error: 'La colección ya no existe.' };
  await assertTabUnchanged(tabId, payload.url);
  const faithfulPdf = await captureTabAsPdf(tabId, collection.printSettings);
  const item = await addCapture(collectionId, payload, faithfulPdf);
  await browser.action.setBadgeBackgroundColor({ color: '#16a34a', tabId });
  await browser.action.setBadgeText({ text: '✓', tabId });
  setTimeout(() => void browser.action.setBadgeText({ text: '', tabId }), 2500);
  return { ok: true, data: item };
}

async function startCapture(
  message: Extract<RuntimeMessage, { type: 'capture/start' }>,
): Promise<RuntimeResponse> {
  if (!(await getCollection(message.collectionId))) {
    return { ok: false, error: 'La colección ya no existe.' };
  }
  const tab = await activeTab();
  await injectCaptureRuntime(tab);
  // The content script answers at once and reports back with `capture/ready`, so the
  // service worker never waits on the user inside a single message.
  return browser.tabs.sendMessage(tab.id, {
    version: MESSAGE_PROTOCOL_VERSION,
    type: 'content/start',
    mode: message.mode,
    collectionId: message.collectionId,
  } satisfies RuntimeMessage);
}

/** Popup and manager pages: same extension, no tab. */
function isExtensionPage(sender: Browser.runtime.MessageSender): boolean {
  return (
    sender.id === browser.runtime.id &&
    sender.tab === undefined &&
    Boolean(sender.url?.startsWith(browser.runtime.getURL('/')))
  );
}

/** The capture runtime injected in a tab's top frame. */
function isCaptureFrame(sender: Browser.runtime.MessageSender): sender is Browser.runtime.MessageSender & {
  tab: Browser.tabs.Tab & { id: number };
} {
  return sender.id === browser.runtime.id && sender.tab?.id !== undefined && sender.frameId === 0;
}

// Same-document SPA navigations can change the path, so only the origin is compared.
function sameOrigin(a: string, b: string | undefined): boolean {
  try {
    return b !== undefined && new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

const REJECTED: RuntimeResponse = { ok: false, error: 'Mensaje no autorizado.' };

async function handleMessage(
  message: RuntimeMessage,
  sender: Browser.runtime.MessageSender,
): Promise<RuntimeResponse> {
  if (message.type === 'capture/start') {
    return isExtensionPage(sender) ? startCapture(message) : REJECTED;
  }
  if (message.type === 'capture/ready') {
    if (!isCaptureFrame(sender)) return REJECTED;
    if (!isCapturePayload(message.payload) || !sameOrigin(message.payload.url, sender.url)) {
      return { ok: false, error: 'La captura recibida no es válida.' };
    }
    return storeCapture(sender.tab.id, message.collectionId, message.payload);
  }
  return { ok: false, error: 'Mensaje no reconocido por el coordinador.' };
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void ensureDefaultCollection();
  });

  browser.runtime.onMessage.addListener((value: unknown, sender, sendResponse) => {
    if (!isRuntimeMessage(value)) return undefined;
    void handleMessage(value, sender)
      .catch((error: unknown): RuntimeResponse => ({
        ok: false,
        error: error instanceof Error ? error.message : 'Ocurrió un error inesperado.',
      }))
      .then(sendResponse);
    return true;
  });
});
