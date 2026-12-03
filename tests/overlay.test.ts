import { describe, expect, it } from 'vitest';
import { confirmPreparedCapture, runSectionSelector } from '../src/capture/overlay';

function overlayRoot(): ShadowRoot {
  const root = document.getElementById('__collection_web_pdf_overlay__')?.shadowRoot;
  if (!root) throw new Error('No se montó el overlay.');
  return root;
}

function press(key: string, options: KeyboardEventInit = {}): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...options }));
}

describe('selector de secciones', () => {
  it('permite marcar bloques y guardar solo con el teclado', async () => {
    document.body.innerHTML =
      '<main><section id="a">A</section><script>x()</script><section id="b">B</section><style></style></main>';
    const result = runSectionSelector();
    const root = overlayRoot();

    press('ArrowDown'); // cursor en <main>
    press('ArrowDown'); // primer hijo
    press('ArrowRight'); // hermano siguiente
    expect(root.querySelector('.cursor')?.textContent).toContain('section#b');
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    document.body.dispatchEvent(arrow); // solo quedan nodos no visibles: no se bloquea el scroll
    expect(arrow.defaultPrevented).toBe(false);
    expect(root.querySelector('.cursor')?.textContent).toContain('section#b');
    press('Enter');
    expect(root.querySelector('.status')?.textContent).toContain('1 incluidos');

    root.querySelector<HTMLButtonElement>('.preview-button')!.click();
    expect(root.querySelector('.preview iframe')?.getAttribute('sandbox')).toBe('');
    press('Escape');
    expect(root.querySelector('.preview')).toBeNull();

    root.querySelector<HTMLButtonElement>('.preview-button')!.click();
    root.querySelector<HTMLButtonElement>('.save')!.click();
    const selection = await result;
    expect(selection?.included.map((element) => element.id)).toEqual(['b']);
    expect(document.getElementById('__collection_web_pdf_overlay__')).toBeNull();
  });

  it('mantiene el foco dentro del panel con Tab', async () => {
    document.body.innerHTML = '<main>Contenido</main>';
    const result = runSectionSelector();
    const root = overlayRoot();
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.panel button:not(:disabled)'));

    buttons.at(-1)!.focus();
    press('Tab');
    expect(root.activeElement).toBe(buttons[0]);
    press('Tab', { shiftKey: true });
    expect(root.activeElement).toBe(buttons.at(-1));

    press('Escape');
    await expect(result).resolves.toBeUndefined();
  });
});

describe('confirmación de captura completa', () => {
  it('se cancela con Escape', async () => {
    const result = confirmPreparedCapture({
      elapsedMs: 1,
      scrollSteps: 1,
      scrollableAreas: 1,
      finalDocumentHeight: 1000,
      reachedLimit: false,
    });
    press('Escape');
    await expect(result).resolves.toBe(false);
  });
});
