import { describe, expect, it } from 'vitest';
import { isRuntimeMessage, MESSAGE_PROTOCOL_VERSION } from '../src/runtime/messages';

describe('protocolo interno', () => {
  it('acepta mensajes con la versión actual', () => {
    expect(
      isRuntimeMessage({
        version: MESSAGE_PROTOCOL_VERSION,
        type: 'content/start',
        mode: 'full',
        collectionId: 'c',
      }),
    ).toBe(true);
  });

  it('rechaza versiones y estructuras desconocidas', () => {
    expect(isRuntimeMessage({ version: 1, type: 'content/start' })).toBe(false);
    expect(isRuntimeMessage(null)).toBe(false);
    expect(isRuntimeMessage({ version: 1 })).toBe(false);
  });
});
