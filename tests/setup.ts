import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// The catalog follows navigator.language (jsdom reports en-US); assertions are Spanish.
Object.defineProperty(navigator, 'language', { configurable: true, value: 'es-ES' });

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.title = '';
});

if (!Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText')) {
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent ?? '';
    },
    set(this: HTMLElement, value: string) {
      this.textContent = value;
    },
  });
}
