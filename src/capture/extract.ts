import type {
  CapturePayload,
  CaptureScope,
  SemanticBlock,
  SemanticDocument,
  SemanticLink,
} from '../domain/types';
import { safeLinkUrl } from '../utils/url';
import { copy } from '../i18n/es';

const IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
// Page chrome is skipped during traversal, but kept when the user selects it explicitly.
const CHROME_TAGS = new Set(['NAV', 'ASIDE']);
const INLINE_TAGS = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'I',
  'INS', 'KBD', 'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME',
  'U', 'VAR', 'WBR',
]);
function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function isExcluded(element: Element, excluded: ReadonlySet<Element>): boolean {
  for (const excludedElement of excluded) {
    if (excludedElement === element || excludedElement.contains(element)) return true;
  }
  return false;
}

function isVisible(element: Element): boolean {
  if (element.hasAttribute('hidden') || element.getAttribute('aria-hidden') === 'true') {
    return false;
  }
  const style = getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function linksFrom(element: Element): SemanticLink[] {
  const links: SemanticLink[] = [];
  const anchors = Array.from(element.querySelectorAll<HTMLAnchorElement>('a[href]'));
  if (element instanceof HTMLAnchorElement && element.hasAttribute('href')) anchors.unshift(element);
  for (const anchor of anchors) {
    const label = normalizeText(anchor.innerText || anchor.textContent);
    const url = safeLinkUrl(anchor.href, location.href);
    // Unsafe or malformed links are dropped without losing the surrounding text.
    if (label && url) links.push({ label, url });
  }
  return links;
}

function fieldText(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  if (element instanceof HTMLInputElement && element.type === 'password') return '';
  const label =
    element.labels?.[0]?.innerText ||
    element.getAttribute('aria-label') ||
    element.getAttribute('placeholder') ||
    element.name;
  const value =
    element instanceof HTMLSelectElement
      ? Array.from(element.selectedOptions)
          .map((option) => option.text)
          .join(', ')
      : element.value;
  return [normalizeText(label), normalizeText(value)].filter(Boolean).join(': ');
}

function childNodesOf(element: Element): Node[] {
  const children = Array.from(element.childNodes);
  if (element.shadowRoot) children.push(...Array.from(element.shadowRoot.childNodes));
  return children;
}

function isInlineTag(element: Element): boolean {
  if (!INLINE_TAGS.has(element.tagName)) return false;
  return !/^(block|flex|grid|table|list-item|flow-root)/.test(getComputedStyle(element).display);
}



function tableBlock(table: HTMLTableElement): SemanticBlock | undefined {
  const rows = Array.from(table.rows)
    .map((row) => Array.from(row.cells).map((cell) => normalizeText(cell.innerText)))
    .filter((row) => row.some(Boolean));
  if (rows.length === 0) return undefined;
  const firstRow = table.rows[0];
  const headerRows = firstRow && Array.from(firstRow.cells).every((cell) => cell.tagName === 'TH') ? 1 : 0;
  return { type: 'table', rows, headerRows };
}

function blockForElement(element: Element): SemanticBlock | undefined {
  const tag = element.tagName;
  const text = normalizeText((element as HTMLElement).innerText || element.textContent);

  if (/^H[1-6]$/.test(tag) && text) {
    return {
      type: 'heading',
      level: Number(tag.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6,
      text,
      links: linksFrom(element),
    };
  }
  if (tag === 'P' && text) return { type: 'paragraph', text, links: linksFrom(element) };
  if ((tag === 'UL' || tag === 'OL') && text) {
    const items = Array.from(element.children)
      .filter((child) => child.tagName === 'LI')
      .map((item) => normalizeText((item as HTMLElement).innerText))
      .filter(Boolean);
    return items.length > 0 ? { type: 'list', ordered: tag === 'OL', items } : undefined;
  }
  if (tag === 'TABLE') return tableBlock(element as HTMLTableElement);
  if (tag === 'PRE' && text) return { type: 'code', text };
  if (tag === 'BLOCKQUOTE' && text) return { type: 'quote', text };
  if (tag === 'IMG') {
    const image = element as HTMLImageElement;
    const sourceUrl = image.currentSrc || image.src;
    return {
      type: 'figure',
      alt: normalizeText(image.alt) || copy.extraction.imageWithoutAlt,
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }
  if (tag === 'FIGURE') {
    const image = element.querySelector<HTMLImageElement>('img');
    const caption = normalizeText(element.querySelector('figcaption')?.textContent);
    const sourceUrl = image?.currentSrc || image?.src;
    return {
      type: 'figure',
      alt: normalizeText(image?.alt) || caption || copy.extraction.figure,
      ...(caption ? { caption } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
    };
  }
  if (tag === 'IFRAME') {
    const iframe = element as HTMLIFrameElement;
    const url = safeLinkUrl(iframe.src);
    return {
      type: 'paragraph',
      text: copy.extraction.embeddedNotCaptured(iframe.title || iframe.src || 'iframe'),
      links: url ? [{ label: iframe.title || copy.extraction.embedded, url }] : [],
    };
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    const value = fieldText(element);
    return value ? { type: 'paragraph', text: value, links: [] } : undefined;
  }
  if (tag === 'A' && text) {
    const url = safeLinkUrl((element as HTMLAnchorElement).href, location.href);
    return url ? { type: 'link', label: text, url } : { type: 'paragraph', text, links: [] };
  }
  return undefined;
}

async function imageToDataUrl(sourceUrl: string): Promise<string | undefined> {
  if (sourceUrl.startsWith('data:image/')) return sourceUrl;
  try {
    const url = new URL(sourceUrl, location.href);
    if (url.origin !== location.origin) return undefined;
    const response = await fetch(url.href, { credentials: 'include' });
    if (!response.ok) return undefined;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size > 2 * 1024 * 1024) return undefined;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error(copy.errors.imageUnreadable));
      }, { once: true });
      reader.addEventListener('error', () => reject(reader.error ?? new Error(copy.errors.imageReadFailed)), { once: true });
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

async function hydrateFigures(blocks: SemanticBlock[]): Promise<void> {
  let hydrated = 0;
  for (const block of blocks) {
    if (block.type !== 'figure' || !block.sourceUrl || hydrated >= 10) continue;
    const dataUrl = await imageToDataUrl(block.sourceUrl);
    if (dataUrl) {
      block.dataUrl = dataUrl;
      hydrated += 1;
    }
  }
}

export async function extractSemanticDocument(
  roots: Element[],
  excludedElements: Element[],
  scope: CaptureScope,
): Promise<CapturePayload> {
  const excluded = new Set(excludedElements);
  const blocks: SemanticBlock[] = [];
  const seen = new Set<Element>();

  const rootSet = new Set(roots);
  const inlineRuns = new WeakMap<Element, boolean>();

  /** Inline run members: inline elements whose whole subtree is inline as well (memoized). */
  const isInlineRun = (element: Element): boolean => {
    const cached = inlineRuns.get(element);
    if (cached !== undefined) return cached;
    const result =
      isInlineTag(element) &&
      !element.shadowRoot &&
      Array.from(element.children).every((child) => !excluded.has(child) && isInlineRun(child));
    inlineRuns.set(element, result);
    return result;
  };

  const visit = (element: Element): void => {
    if (seen.has(element) || isExcluded(element, excluded) || IGNORED_TAGS.has(element.tagName)) return;
    if (CHROME_TAGS.has(element.tagName) && !rootSet.has(element)) return;
    seen.add(element);
    if (!isVisible(element)) return;

    const block = blockForElement(element);
    if (block) {
      blocks.push(block);
      return;
    }
    visitChildren(element);
  };

  const visitChildren = (element: Element): void => {
    // Labels wrap form controls whose block already carries the label text.
    const skipText =
      element.tagName === 'LABEL' && element.querySelector('input, select, textarea') !== null;
    let parts: string[] = [];
    let links: SemanticLink[] = [];
    const flush = (): void => {
      const text = normalizeText(parts.join(''));
      if (text) blocks.push({ type: 'paragraph', text, links });
      parts = [];
      links = [];
    };

    for (const node of childNodesOf(element)) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!skipText) parts.push(node.textContent ?? '');
        continue;
      }
      if (!(node instanceof Element)) continue;
      if (isInlineRun(node)) {
        if (seen.has(node) || excluded.has(node) || !isVisible(node)) continue;
        seen.add(node);
        if (node.tagName === 'BR') parts.push(' ');
        else if (!skipText) {
          parts.push((node as HTMLElement).innerText || node.textContent || '');
          links.push(...linksFrom(node));
        }
        continue;
      }
      flush();
      visit(node);
    }
    flush();
  };

  roots.forEach(visit);
  await hydrateFigures(blocks);

  const capturedAt = new Date().toISOString();
  const semanticDocument: SemanticDocument = {
    schemaVersion: 1,
    title: document.title || location.hostname,
    url: location.href,
    capturedAt,
    language: document.documentElement.lang || navigator.language || 'es',
    blocks,
  };

  return {
    title: semanticDocument.title,
    url: semanticDocument.url,
    capturedAt,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    },
    scope,
    document: semanticDocument,
    warnings: blocks.length === 0 ? [copy.extraction.noReadableContent] : [],
  };
}
