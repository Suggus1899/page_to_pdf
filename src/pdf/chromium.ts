import type { PrintSettings } from '../domain/types';

const PROTOCOL_VERSION = '1.3';

interface PrintToPdfResult {
  data?: string;
}

interface LayoutMetricsResult {
  cssLayoutViewport?: {
    clientWidth?: number;
  };
}

const CSS_PIXELS_PER_INCH = 96;
const MIN_PRINT_SCALE = 0.1;
const MAX_PRINT_SCALE = 2;

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function paperDimensions(paper: PrintSettings['paper']): { width: number; height: number } {
  return paper === 'a4'
    ? { width: 8.2677, height: 11.6929 }
    : { width: 8.5, height: 11 };
}

function fittedScale(
  settings: PrintSettings,
  dimensions: { width: number; height: number },
  viewportWidth?: number,
): number {
  if (!viewportWidth || viewportWidth <= 0) return settings.scale;
  const paperWidth = settings.orientation === 'landscape' ? dimensions.height : dimensions.width;
  const printableWidth = Math.max(0, paperWidth - settings.marginInches * 2);
  // printToPDF uses the paper width for responsive layout; scale down so its effective
  // CSS width remains the same as the captured browser tab.
  const fitToViewport = Math.min(1, printableWidth * CSS_PIXELS_PER_INCH / viewportWidth);
  return Math.min(MAX_PRINT_SCALE, Math.max(MIN_PRINT_SCALE, settings.scale * fitToViewport));
}

export async function hasDebuggerPermission(): Promise<boolean> {
  return chrome.permissions.contains({ permissions: ['debugger'] });
}

export async function captureTabAsPdf(
  tabId: number,
  settings: PrintSettings,
): Promise<ArrayBuffer> {
  if (!(await hasDebuggerPermission())) {
    throw new Error('El PDF visual necesita el permiso de captura avanzada.');
  }

  const target: chrome.debugger.Debuggee = { tabId };
  let attached = false;
  let interruption: string | undefined;
  // Any main-frame navigation or forced detach while printing invalidates the PDF.
  const onEvent = (source: chrome.debugger.Debuggee, method: string, params?: object): void => {
    if (source.tabId !== tabId) return;
    const frame = (params as { frame?: { parentId?: string } } | undefined)?.frame;
    if (method === 'Page.frameNavigated' && frame && !frame.parentId) {
      interruption = 'La página navegó durante la captura; no se guardó la vista.';
    }
  };
  const onDetach = (source: chrome.debugger.Debuggee): void => {
    if (source.tabId === tabId) interruption ??= 'La captura se interrumpió porque se cerró la depuración.';
  };
  chrome.debugger.onEvent.addListener(onEvent);
  chrome.debugger.onDetach.addListener(onDetach);
  try {
    await chrome.debugger.attach(target, PROTOCOL_VERSION);
    attached = true;
    await chrome.debugger.sendCommand(target, 'Page.enable');
    await chrome.debugger.sendCommand(target, 'Emulation.setEmulatedMedia', {
      media: 'screen',
    });
    const dimensions = paperDimensions(settings.paper);
    const metrics = (await chrome.debugger.sendCommand(
      target,
      'Page.getLayoutMetrics',
    )) as LayoutMetricsResult;
    const result = (await chrome.debugger.sendCommand(target, 'Page.printToPDF', {
      landscape: settings.orientation === 'landscape',
      displayHeaderFooter: false,
      printBackground: settings.printBackground,
      scale: fittedScale(settings, dimensions, metrics.cssLayoutViewport?.clientWidth),
      paperWidth: dimensions.width,
      paperHeight: dimensions.height,
      marginTop: settings.marginInches,
      marginBottom: settings.marginInches,
      marginLeft: settings.marginInches,
      marginRight: settings.marginInches,
      preferCSSPageSize: false,
      transferMode: 'ReturnAsBase64',
    })) as PrintToPdfResult;
    if (interruption) throw new Error(interruption);
    if (!result.data) throw new Error('El navegador no devolvió datos PDF.');
    return decodeBase64(result.data);
  } catch (error) {
    if (interruption) throw new Error(interruption);
    const message = error instanceof Error ? error.message : String(error);
    if (/another debugger|already attached|debugger is already/i.test(message)) {
      throw new Error('Cierra DevTools en esta pestaña y vuelve a intentar el PDF visual.');
    }
    throw new Error(`No se pudo crear el PDF visual: ${message}`);
  } finally {
    chrome.debugger.onEvent.removeListener(onEvent);
    chrome.debugger.onDetach.removeListener(onDetach);
    if (attached) {
      try {
        await chrome.debugger.sendCommand(target, 'Emulation.setEmulatedMedia', { media: '' });
      } catch {
        // The tab may have navigated or closed; detaching still runs below.
      }
      try {
        await chrome.debugger.detach(target);
      } catch {
        // The browser already detached if the target disappeared.
      }
    }
  }
}
