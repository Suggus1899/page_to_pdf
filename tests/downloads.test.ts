import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob } from '../src/runtime/downloads';

type Listener = (delta: { id: number; state?: { current?: string } }) => void;

describe('descargas', () => {
  const listeners = new Set<Listener>();
  const download = vi.fn();
  const search = vi.fn();
  const revoke = vi.fn();

  beforeEach(() => {
    listeners.clear();
    download.mockReset().mockResolvedValue(7);
    search.mockReset().mockResolvedValue([{ id: 7, state: 'in_progress' }]);
    revoke.mockReset();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:x' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
    vi.stubGlobal('browser', {
      downloads: {
        download,
        search,
        onChanged: {
          addListener: (listener: Listener) => listeners.add(listener),
          removeListener: (listener: Listener) => listeners.delete(listener),
        },
      },
    });
  });

  it('mantiene la URL viva mientras el diálogo de guardado sigue abierto', async () => {
    await downloadBlob(new Blob(['pdf']), 'a.pdf');
    expect(download).toHaveBeenCalledWith({ url: 'blob:x', filename: 'a.pdf', saveAs: true });
    expect(revoke).not.toHaveBeenCalled();

    listeners.forEach((listener) => listener({ id: 99, state: { current: 'complete' } }));
    expect(revoke).not.toHaveBeenCalled();
    listeners.forEach((listener) => listener({ id: 7, state: { current: 'complete' } }));
    expect(revoke).toHaveBeenCalledWith('blob:x');
    expect(listeners.size).toBe(0);
  });

  it('libera la URL si la descarga ya terminó o falló al iniciar', async () => {
    search.mockResolvedValue([{ id: 7, state: 'interrupted' }]);
    await downloadBlob(new Blob(['pdf']), 'a.pdf');
    expect(revoke).toHaveBeenCalledTimes(1);

    download.mockRejectedValue(new Error('bloqueada'));
    await expect(downloadBlob(new Blob(['pdf']), 'b.pdf')).rejects.toThrow('bloqueada');
    expect(revoke).toHaveBeenCalledTimes(2);
    expect(listeners.size).toBe(0);
  });
});
