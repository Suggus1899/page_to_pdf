const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Returns an absolute URL only when it is safe to open from a PDF or extension page. */
export function safeLinkUrl(value: string | null | undefined, base?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value, base);
    return SAFE_LINK_PROTOCOLS.has(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
