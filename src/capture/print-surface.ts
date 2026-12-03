const PRINT_SURFACE_ID = '__collection_web_pdf_print_surface__';
import { copy } from '../i18n/es';
const PRINT_STYLE_ID = '__collection_web_pdf_print_style__';

const STYLE_PROPERTIES = [
  'display',
  'box-sizing',
  'position',
  'width',
  'max-width',
  'min-width',
  'height',
  'max-height',
  'min-height',
  'margin',
  'padding',
  'font',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration',
  'white-space',
  'color',
  'background',
  'background-color',
  'border',
  'border-radius',
  'border-collapse',
  'box-shadow',
  'list-style',
  'grid-template-columns',
  'grid-template-rows',
  'gap',
  'flex',
  'flex-direction',
  'align-items',
  'justify-content',
  'object-fit',
  'overflow-wrap',
] as const;

// SVG and MathML report lowercase tag names, so comparisons use upper case.
const DROPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OBJECT', 'EMBED']);
const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'action', 'formaction', 'poster']);

function isScriptUrl(value: string): boolean {
  // Browsers ignore whitespace and control characters before the scheme.
  // eslint-disable-next-line no-control-regex
  return /^(javascript|vbscript|data:text\/html)/i.test(value.replace(/[\u0000-\u0020]/g, ''));
}

function sanitizeAttributes(clone: Element): void {
  for (const attribute of Array.from(clone.attributes)) {
    const name = attribute.name.toLowerCase();
    if (name.startsWith('on') || name === 'srcdoc') clone.removeAttribute(attribute.name);
    else if (URL_ATTRIBUTES.has(name) && isScriptUrl(attribute.value)) {
      clone.removeAttribute(attribute.name);
    }
  }
}

function cloneNodeWithStyles(node: Node, excluded: ReadonlySet<Element>): Node | undefined {
  if (node.nodeType === Node.TEXT_NODE) return node.cloneNode();
  if (!(node instanceof Element) || excluded.has(node)) return undefined;
  if (DROPPED_TAGS.has(node.tagName.toUpperCase())) return undefined;

  if (node instanceof HTMLCanvasElement) {
    try {
      const image = document.createElement('img');
      image.src = node.toDataURL('image/png');
      image.alt = node.getAttribute('aria-label') || copy.extraction.canvas;
      return image;
    } catch {
      const placeholder = document.createElement('p');
      placeholder.textContent = copy.extraction.canvasUnavailable;
      return placeholder;
    }
  }

  if (node instanceof HTMLIFrameElement) {
    const placeholder = document.createElement('p');
    placeholder.textContent = copy.extraction.embeddedNotCaptured(node.title || node.src || 'iframe');
    return placeholder;
  }

  const clone = node.cloneNode(false) as HTMLElement;
  clone.removeAttribute('id');
  sanitizeAttributes(clone);

  const computed = getComputedStyle(node);
  for (const property of STYLE_PROPERTIES) {
    const value = computed.getPropertyValue(property);
    if (value) clone.style.setProperty(property, value, computed.getPropertyPriority(property));
  }
  clone.style.setProperty('animation', 'none', 'important');
  clone.style.setProperty('transition', 'none', 'important');

  if (node instanceof HTMLImageElement) {
    clone.setAttribute('src', node.currentSrc || node.src);
    clone.removeAttribute('srcset');
  }
  if (node instanceof HTMLInputElement) clone.setAttribute('value', node.type === 'password' ? '' : node.value);
  if (node instanceof HTMLTextAreaElement) clone.textContent = node.value;
  if (node instanceof HTMLSelectElement) {
    const selected = Array.from(node.selectedOptions).map((option) => option.text).join(', ');
    clone.textContent = selected;
  }

  for (const child of Array.from(node.childNodes)) {
    const childClone = cloneNodeWithStyles(child, excluded);
    if (childClone) clone.append(childClone);
  }
  if (node.shadowRoot) {
    for (const child of Array.from(node.shadowRoot.childNodes)) {
      const childClone = cloneNodeWithStyles(child, excluded);
      if (childClone) clone.append(childClone);
    }
  }
  return clone;
}

export function buildStyledSelectionHtml(included: Element[], excluded: Element[]): string {
  const wrapper = document.createElement('main');
  wrapper.style.cssText =
    'display:block;box-sizing:border-box;width:100%;max-width:100%;padding:24px;background:#fff;color:#111;';
  const excludedSet = new Set(excluded);
  for (const element of included) {
    const clone = cloneNodeWithStyles(element, excludedSet);
    if (clone) {
      const section = document.createElement('section');
      section.style.cssText = 'display:block;max-width:100%;break-after:auto;margin:0 0 24px;';
      section.append(clone);
      wrapper.append(section);
    }
  }
  return wrapper.outerHTML;
}

export function installPrintSurface(html: string): () => void {
  removePrintSurface();
  const surface = document.createElement('div');
  surface.id = PRINT_SURFACE_ID;
  surface.setAttribute('aria-label', copy.extraction.printSurface);
  surface.innerHTML = html;
  surface.style.cssText =
    'display:block!important;position:absolute!important;inset:0 auto auto 0!important;width:100%!important;min-height:100%!important;z-index:2147483646!important;background:white!important;overflow:visible!important;';

  const style = document.createElement('style');
  style.id = PRINT_STYLE_ID;
  style.textContent = `
    body > :not(#${PRINT_SURFACE_ID}) { display: none !important; }
    #${PRINT_SURFACE_ID} {
      display: block !important;
      position: static !important;
      width: auto !important;
      height: auto !important;
      overflow: visible !important;
      background: white !important;
    }
  `;
  document.documentElement.append(style);
  document.body.append(surface);
  return removePrintSurface;
}

export function removePrintSurface(): void {
  document.getElementById(PRINT_SURFACE_ID)?.remove();
  document.getElementById(PRINT_STYLE_ID)?.remove();
}
