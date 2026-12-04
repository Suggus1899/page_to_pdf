import { en } from './en';
import { es, type Catalog } from './es';

export type { Catalog } from './es';

/**
 * Mirrors how Chromium resolves `public/_locales`: English for `en-*`, otherwise the
 * manifest's `default_locale` (Spanish), so the UI and the extension name agree.
 */
export function pickCatalog(language: string | undefined): Catalog {
  return language?.toLowerCase().startsWith('en') ? en : es;
}

// Read once: pages, the service worker, the content script and the PDF worker each
// load their own copy, and the browser language does not change while they run.
export const copy: Catalog = pickCatalog(globalThis.navigator?.language);
