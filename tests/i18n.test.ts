import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copy, pickCatalog } from '../src/i18n';
import { en } from '../src/i18n/en';
import { es } from '../src/i18n/es';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('catálogo de textos', () => {
  it('elige el idioma como Chromium elige public/_locales', () => {
    expect(pickCatalog('en-GB')).toBe(en);
    expect(pickCatalog('EN')).toBe(en);
    expect(pickCatalog('es-419')).toBe(es);
    // Anything else falls back to the manifest default_locale.
    expect(pickCatalog('pt-PT')).toBe(es);
    expect(pickCatalog(undefined)).toBe(es);
    expect(copy).toBe(es);
  });

  it('concuerda en singular y plural en inglés', () => {
    expect(en.common.views(1)).toBe('1 view');
    expect(en.common.views(2)).toBe('2 views');
    expect(en.pdf.webViews(1)).toBe('1 web view');
    expect(en.manager.textOnly(2)).toMatch(/^2 views were saved/);
  });

  it('concuerda en singular y plural', () => {
    expect(copy.common.views(1)).toBe('1 vista');
    expect(copy.common.views(3)).toBe('3 vistas');
    expect(copy.pdf.webViews(1)).toBe('1 vista web');
    expect(copy.manager.textOnly(1)).toMatch(/^1 vista fue guardada/);
    expect(copy.manager.textOnly(2)).toMatch(/^2 vistas fueron guardadas/);
  });

  it('no deja textos en español fuera del catálogo', () => {
    const offenders = [...sourceFiles('src'), ...sourceFiles('entrypoints')]
      .filter((file) => !file.endsWith(join('i18n', 'es.ts')))
      .flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .map((line, index) => ({ line: line.trim(), where: `${file}:${index + 1}` }))
          // Accented letters or ¿¡ inside a string or JSX text, ignoring comments.
          .filter(({ line }) => !/^(\/\/|\*|\/\*)/.test(line) && /['"`>][^'"`<]*[áéíóúñÁÉÍÓÚÑ¿¡]/.test(line))
          .map(({ where, line }) => `${where} ${line}`),
      );
    expect(offenders).toEqual([]);
  });

  it('no deja textos visibles literales en JSX', () => {
    const offenders = [...sourceFiles('src'), ...sourceFiles('entrypoints')]
      .filter((file) => file.endsWith('.tsx'))
      .flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .map((line, index) => ({ line: line.trim(), where: `${file}:${index + 1}` }))
          // devwf: one-line checks; JSX text alone on its own line is not detected.
          // Decorative glyphs hidden from assistive tech are not copy.
          .filter(({ line }) => !line.includes('aria-hidden="true"'))
          .filter(
            ({ line }) =>
              /\b(aria-label|title|placeholder|alt)="[^"]*[A-Za-z]{2,}/.test(line) ||
              />[^<>{}=]*[A-Za-z]{2,}[^<>{}]*<\//.test(line),
          )
          .map(({ where, line }) => `${where} ${line}`),
      );
    expect(offenders).toEqual([]);
  });
});
