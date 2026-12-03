/// <reference lib="webworker" />

import { generateFaithfulPdf } from './faithful';
import { generateReadablePdf } from './readable';
import type { PdfWorkerRequest, PdfWorkerResponse } from './types';
import { copy } from '../i18n/es';

const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.addEventListener('message', (event: MessageEvent<PdfWorkerRequest>) => {
  const request = event.data;
  const progress = (percent: number, label: string): void => {
    worker.postMessage({ id: request.id, type: 'progress', percent, label } satisfies PdfWorkerResponse);
  };

  void (request.profile === 'readable'
    ? generateReadablePdf(request, progress)
    : generateFaithfulPdf(request, progress)
  )
    .then((pdf) => {
      worker.postMessage(
        { id: request.id, type: 'complete', pdf } satisfies PdfWorkerResponse,
        [pdf],
      );
    })
    .catch((error: unknown) => {
      worker.postMessage({
        id: request.id,
        type: 'error',
        error: error instanceof Error ? error.message : copy.pdf.failed,
      } satisfies PdfWorkerResponse);
    });
});
