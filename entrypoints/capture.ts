import { prepareDynamicContent } from '../src/capture/auto-scroll';
import { extractSemanticDocument } from '../src/capture/extract';
import {
  confirmPreparedCapture,
  describeSelectedElement,
  runSectionSelector,
  showPageToast,
} from '../src/capture/overlay';
import { installPrintSurface, removePrintSurface } from '../src/capture/print-surface';
import type { CapturePayload } from '../src/domain/types';
import {
  isRuntimeMessage,
  MESSAGE_PROTOCOL_VERSION,
  type CaptureMode,
  type RuntimeMessage,
  type RuntimeResponse,
} from '../src/runtime/messages';

// Versioned so a stale runtime from a previous build never swallows new messages.
const INSTALL_FLAG = `__collectionWebPdfCaptureV${MESSAGE_PROTOCOL_VERSION}`;
const LIMIT_WARNING = 'La preparación alcanzó el límite de desplazamiento o tiempo.';

interface PreparedCapture {
  payload: CapturePayload;
  /** HTML printed instead of the page, for section captures. */
  printHtml?: string;
}

async function prepareCapture(mode: CaptureMode): Promise<PreparedCapture | undefined> {
  const summary = await prepareDynamicContent();
  let prepared: PreparedCapture;

  if (mode === 'full') {
    if (!(await confirmPreparedCapture(summary))) return undefined;
    prepared = {
      payload: await extractSemanticDocument([document.body], [], { kind: 'full-page' }),
    };
  } else {
    const selection = await runSectionSelector();
    if (!selection) return undefined;
    prepared = {
      payload: await extractSemanticDocument(selection.included, selection.excluded, {
        kind: 'selection',
        included: selection.included.map(describeSelectedElement),
        excluded: selection.excluded.map(describeSelectedElement),
      }),
      printHtml: selection.previewHtml,
    };
  }

  if (summary.reachedLimit) prepared.payload.warnings.push(LIMIT_WARNING);
  return prepared;
}

async function runCapture(mode: CaptureMode, collectionId: string): Promise<void> {
  try {
    const prepared = await prepareCapture(mode);
    if (!prepared) return;

    const cleanup = prepared.printHtml ? installPrintSurface(prepared.printHtml) : removePrintSurface;
    try {
      const response: RuntimeResponse = await browser.runtime.sendMessage({
        version: MESSAGE_PROTOCOL_VERSION,
        type: 'capture/ready',
        collectionId,
        payload: prepared.payload,
      } satisfies RuntimeMessage);
      showPageToast(
        response.ok ? 'Vista guardada en la colección.' : response.error || 'No se pudo guardar.',
        !response.ok,
      );
    } finally {
      cleanup();
    }
  } catch (error) {
    removePrintSurface();
    showPageToast(error instanceof Error ? error.message : 'No se pudo capturar la vista.', true);
  }
}

export default defineUnlistedScript(() => {
  const flags = window as unknown as Record<string, boolean | undefined>;
  if (flags[INSTALL_FLAG]) return;
  flags[INSTALL_FLAG] = true;

  let running = false;
  browser.runtime.onMessage.addListener((value: unknown, _sender, sendResponse) => {
    if (!isRuntimeMessage(value) || value.type !== 'content/start') return undefined;
    if (running) {
      sendResponse({ ok: false, error: 'Ya hay una captura en curso en esta página.' } satisfies RuntimeResponse);
      return undefined;
    }
    running = true;
    void runCapture(value.mode, value.collectionId).finally(() => {
      running = false;
    });
    sendResponse({ ok: true } satisfies RuntimeResponse);
    return undefined;
  });
});
