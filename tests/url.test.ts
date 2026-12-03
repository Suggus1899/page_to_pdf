import { describe, expect, it } from 'vitest';
import { safeLinkUrl } from '../src/utils/url';

describe('enlaces seguros', () => {
  it('acepta http, https y mailto y resuelve rutas relativas', () => {
    expect(safeLinkUrl('/docs', 'https://example.test/a')).toBe('https://example.test/docs');
    expect(safeLinkUrl('mailto:hola@example.test')).toBe('mailto:hola@example.test');
  });

  it('rechaza esquemas ejecutables o inválidos', () => {
    expect(safeLinkUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeLinkUrl(' JAVASCRIPT:alert(1)')).toBeUndefined();
    expect(safeLinkUrl('data:text/html,<b>x</b>')).toBeUndefined();
    expect(safeLinkUrl('no es url')).toBeUndefined();
    expect(safeLinkUrl(undefined)).toBeUndefined();
  });
});
