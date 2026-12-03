import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRINT_SETTINGS, type CaptureItem, type CollectionDraft } from '../src/domain/types';
import { embedUnicodeFonts, generateFaithfulPdf, toFontText } from '../src/export/faithful';
import { generateReadablePdf } from '../src/export/readable';

function collection(): CollectionDraft {
  return {
    id: 'collection-1',
    name: 'Investigación multivista',
    createdAt: '2026-09-09T12:00:00.000Z',
    updatedAt: '2026-09-09T12:00:00.000Z',
    itemCount: 2,
    bytesUsed: 0,
    status: 'ready',
    printSettings: { ...DEFAULT_PRINT_SETTINGS },
  };
}

function item(id: string, title: string, position: number): CaptureItem {
  return {
    id,
    collectionId: 'collection-1',
    position,
    title,
    url: 'https://example.test/app',
    capturedAt: '2026-09-09T12:00:00.000Z',
    viewport: { width: 1280, height: 720, devicePixelRatio: 1 },
    scope: { kind: 'full-page' },
    status: 'ready',
    readableAvailable: true,
    faithfulAvailable: true,
    bytesUsed: 0,
    warnings: [],
  };
}

async function onePagePdf(label: string): Promise<ArrayBuffer> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  page.drawText(label);
  return new Uint8Array(await pdf.save()).slice().buffer;
}

describe('generadores PDF', () => {
  it('crea portada, índice y vistas legibles en el orden recibido', async () => {
    const progress = vi.fn();
    const bytes = await generateReadablePdf(
      {
        id: 'readable-1',
        profile: 'readable',
        collection: collection(),
        items: [
          {
            item: item('a', 'Estado A', 0),
            document: {
              schemaVersion: 1,
              title: 'Estado A',
              url: 'https://example.test/app',
              capturedAt: '2026-09-09T12:00:00.000Z',
              language: 'es',
              blocks: [{ type: 'paragraph', text: 'Texto seleccionable A', links: [] }],
            },
          },
          {
            item: item('b', 'Estado B', 1),
            document: {
              schemaVersion: 1,
              title: 'Estado B',
              url: 'https://example.test/app',
              capturedAt: '2026-09-09T12:00:00.000Z',
              language: 'es',
              blocks: [{ type: 'table', rows: [['Clave', 'Valor'], ['B', '2']], headerRows: 1 }],
            },
          },
        ],
      },
      progress,
    );

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(4);
    expect(pdf.getTitle()).toBe('Investigación multivista');
    expect(progress).toHaveBeenLastCalledWith(100, 'PDF legible listo');
  }, 20_000);

  it('combina fragmentos fieles con portada, índice y separador por vista', async () => {
    const progress = vi.fn();
    const bytes = await generateFaithfulPdf(
      {
        id: 'faithful-1',
        profile: 'faithful',
        collection: collection(),
        items: [
          { item: item('a', 'Estado A', 0), pdf: await onePagePdf('A') },
          { item: item('b', 'Estado B', 1), pdf: await onePagePdf('B') },
        ],
      },
      progress,
    );

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(6);
    const tocLinks = pdf.getPage(1).node.Annots()?.asArray() ?? [];
    expect(tocLinks).toHaveLength(2);
    const separators = [pdf.getPage(2).ref, pdf.getPage(4).ref];
    tocLinks.forEach((reference, index) => {
      const annotation = pdf.context.lookup(reference, PDFDict);
      const destination = annotation.lookup(PDFName.of('Dest'), PDFArray);
      expect(destination.get(0)).toBe(separators[index]);
    });
    expect(pdf.getTitle()).toBe('Investigación multivista');
    expect(progress).toHaveBeenLastCalledWith(100, 'PDF fiel listo');
  });

  it('exporta títulos con emoji y caracteres fuera de WinAnsi', async () => {
    const bytes = await generateFaithfulPdf(
      {
        id: 'faithful-unicode',
        profile: 'faithful',
        collection: { ...collection(), name: 'Colección 🚀' },
        items: [{ item: item('a', 'Docs ✨️ → 日本 Привет', 0), pdf: await onePagePdf('A') }],
      },
      vi.fn(),
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
  });

  it('conserva griego y cirílico y sustituye solo lo que la fuente no tiene', async () => {
    const { font } = await embedUnicodeFonts(await PDFDocument.create());
    expect(toFontText('Índice — Ωμέγα Привет ✨️\u202fA', font)).toBe('Índice — Ωμέγα Привет ? A');
  });

  it('exporta 50 vistas sin bloquear el generador ni perder separadores', async () => {
    const largeCollection = collection();
    largeCollection.itemCount = 50;
    const items = Array.from({ length: 50 }, (_, index) => {
      const title = 'Vista ' + (index + 1);
      return {
        item: item(String(index), title, index),
        document: {
          schemaVersion: 1 as const,
          title,
          url: 'https://example.test/app',
          capturedAt: '2026-09-09T12:00:00.000Z',
          language: 'es',
          blocks: [{ type: 'paragraph' as const, text: 'Contenido ' + title, links: [] }],
        },
      };
    });

    const bytes = await generateReadablePdf(
      { id: 'readable-50', profile: 'readable', collection: largeCollection, items },
      vi.fn(),
    );
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(52);
  }, 30_000);
});
