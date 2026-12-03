import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { copy } from '../src/i18n/es';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('catálogo de textos', () => {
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
});
