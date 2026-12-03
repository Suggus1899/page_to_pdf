import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { formatDateTime } from '../utils/format';
import type { PrintSettings } from '../domain/types';
import type { PdfWorkerRequest } from './types';
import { copy } from '../i18n/es';

function pageSize(settings: PrintSettings): [number, number] {
  const base: [number, number] = settings.paper === 'a4' ? [595.28, 841.89] : [612, 792];
  return settings.orientation === 'landscape' ? [base[1], base[0]] : base;
}

// Roboto is already bundled for the readable export (pdfmake's vfs), so the visual export
// reuses it instead of shipping another font.
const ROBOTO = pdfFonts as unknown as Record<string, string>;

function fontBytes(name: 'Roboto-Regular.ttf' | 'Roboto-Medium.ttf'): Uint8Array {
  const base64 = ROBOTO[name];
  if (!base64) throw new Error(copy.pdf.missingFont(name));
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

/** Embeds subsetted Roboto so titles keep Latin, Greek and Cyrillic text. */
export async function embedUnicodeFonts(output: PDFDocument): Promise<{ font: PDFFont; bold: PDFFont }> {
  output.registerFontkit(fontkit);
  const [font, bold] = await Promise.all([
    output.embedFont(fontBytes('Roboto-Regular.ttf'), { subset: true }),
    output.embedFont(fontBytes('Roboto-Medium.ttf'), { subset: true }),
  ]);
  return { font, bold };
}

// devwf: Roboto covers Latin, Greek and Cyrillic; glyphs it lacks (emoji, CJK…) become "?"
// instead of aborting the export. Covering them would mean bundling a multi-megabyte font.
const characterSets = new WeakMap<PDFFont, Set<number>>();

export function toFontText(text: string, font: PDFFont): string {
  let supported = characterSets.get(font);
  if (!supported) {
    supported = new Set(font.getCharacterSet());
    characterSets.set(font, supported);
  }
  return Array.from(text.normalize('NFC'), (character) => {
    if (character === '\n') return character;
    const codePoint = character.codePointAt(0)!;
    if (supported.has(codePoint)) return character;
    if (/[\p{M}\p{Cf}]/u.test(character)) return '';
    return /\s/.test(character) ? ' ' : '?';
  }).join('');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of toFontText(text, font).split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) line = candidate;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Adds an invisible clickable area on `page` that jumps to the top of `target`. */
function linkToPage(
  output: PDFDocument,
  page: PDFPage,
  target: PDFPage,
  rect: [number, number, number, number],
): void {
  const annotation = output.context.register(
    output.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      Dest: [target.ref, 'XYZ', null, target.getHeight(), null],
    }),
  );
  page.node.addAnnot(annotation);
}

function drawLines(
  page: PDFPage,
  lines: string[],
  options: { x: number; y: number; size: number; font: PDFFont; color?: ReturnType<typeof rgb>; lineHeight?: number },
): number {
  const lineHeight = options.lineHeight ?? options.size * 1.35;
  let y = options.y;
  for (const line of lines) {
    page.drawText(line, {
      x: options.x,
      y,
      size: options.size,
      font: options.font,
      color: options.color ?? rgb(0.09, 0.13, 0.2),
    });
    y -= lineHeight;
  }
  return y;
}

export async function generateFaithfulPdf(
  request: Extract<PdfWorkerRequest, { profile: 'faithful' }>,
  onProgress: (percent: number, label: string) => void,
): Promise<ArrayBuffer> {
  onProgress(5, copy.pdf.readingVisual);
  const sourceDocuments = [];
  for (let index = 0; index < request.items.length; index += 1) {
    const source = await PDFDocument.load(request.items[index]!.pdf);
    sourceDocuments.push(source);
    onProgress(5 + Math.round(((index + 1) / request.items.length) * 15), copy.pdf.readingView(index + 1));
  }

  const output = await PDFDocument.create();
  const { font, bold } = await embedUnicodeFonts(output);
  const size = pageSize(request.collection.printSettings);
  const margin = request.collection.printSettings.marginInches * 72;

  const cover = output.addPage(size);
  const coverTitle = wrapText(request.collection.name, bold, 28, size[0] - margin * 2);
  drawLines(cover, coverTitle, {
    x: margin,
    y: size[1] * 0.64,
    size: 28,
    font: bold,
    color: rgb(0.07, 0.14, 0.25),
    lineHeight: 34,
  });
  drawLines(cover, wrapText(copy.pdf.webViews(request.items.length), font, 13, size[0] - margin * 2), {
    x: margin,
    y: size[1] * 0.5,
    size: 13,
    font,
    color: rgb(0.32, 0.38, 0.47),
  });

  const rowsPerTocPage = 26;
  const tocPageCount = Math.max(1, Math.ceil(request.items.length / rowsPerTocPage));
  const starts: number[] = [];
  let nextStart = 2 + tocPageCount;
  sourceDocuments.forEach((source) => {
    starts.push(nextStart);
    nextStart += 1 + source.getPageCount();
  });

  const tocRows: Array<{ page: PDFPage; y: number }> = [];
  for (let pageIndex = 0; pageIndex < tocPageCount; pageIndex += 1) {
    const page = output.addPage(size);
    page.drawText(toFontText(copy.pdf.toc, bold), { x: margin, y: size[1] - margin - 8, size: 24, font: bold });
    let y = size[1] - margin - 44;
    const slice = request.items.slice(pageIndex * rowsPerTocPage, (pageIndex + 1) * rowsPerTocPage);
    slice.forEach(({ item }, rowIndex) => {
      const absoluteIndex = pageIndex * rowsPerTocPage + rowIndex;
      const title = wrapText(item.title, font, 10, size[0] - margin * 2 - 48)[0] || copy.pdf.view;
      page.drawText(title.slice(0, 100), { x: margin, y, size: 10, font });
      page.drawText(String(starts[absoluteIndex]), {
        x: size[0] - margin - 24,
        y,
        size: 10,
        font: bold,
      });
      tocRows.push({ page, y });
      y -= 24;
    });
  }

  for (let index = 0; index < request.items.length; index += 1) {
    const { item } = request.items[index]!;
    const separator = output.addPage(size);
    const row = tocRows[index];
    if (row) linkToPage(output, row.page, separator, [margin, row.y - 6, size[0] - margin, row.y + 14]);
    const titleLines = wrapText(item.title, bold, 22, size[0] - margin * 2);
    let y = drawLines(separator, titleLines, {
      x: margin,
      y: size[1] - margin - 24,
      size: 22,
      font: bold,
      lineHeight: 28,
    });
    y -= 22;
    y = drawLines(separator, wrapText(item.url, font, 9, size[0] - margin * 2), {
      x: margin,
      y,
      size: 9,
      font,
      color: rgb(0.15, 0.39, 0.72),
      lineHeight: 13,
    });
    drawLines(separator, wrapText(copy.pdf.capturedAt(formatDateTime(item.capturedAt)), font, 9, size[0] - margin * 2), {
      x: margin,
      y: y - 16,
      size: 9,
      font,
      color: rgb(0.32, 0.38, 0.47),
    });

    const source = sourceDocuments[index]!;
    const copied = await output.copyPages(source, source.getPageIndices());
    copied.forEach((page) => output.addPage(page));
    onProgress(25 + Math.round(((index + 1) / request.items.length) * 65), copy.pdf.mergingView(index + 1));
  }

  output.setTitle(request.collection.name);
  output.setSubject(copy.pdf.visualSubject);
  output.setCreator(copy.appName);
  output.setProducer('pdf-lib');
  output.setCreationDate(new Date());
  const bytes = await output.save({ useObjectStreams: true, objectsPerTick: 50 });
  onProgress(100, copy.pdf.visualReady);
  return new Uint8Array(bytes).slice().buffer;
}
