import { useCallback, useEffect, useState } from 'react';
import type { CollectionDraft } from '../../src/domain/types';
import { MAX_COLLECTION_BYTES } from '../../src/domain/limits';
import { copy } from '../../src/i18n/es';
import {
  MESSAGE_PROTOCOL_VERSION,
  type CaptureMode,
  type RuntimeMessage,
  type RuntimeResponse,
} from '../../src/runtime/messages';
import {
  createCollection,
  ensureDefaultCollection,
  listCollections,
  updateCollection,
} from '../../src/storage/database';
import { PrintSettingsFields } from '../../src/ui/PrintSettingsFields';
import { formatBytes } from '../../src/utils/filename';
import { BrandMark } from '../../src/ui/BrandMark';

const ACTIVE_COLLECTION_KEY = 'activeCollectionId';

export function PopupApp() {
  const [collections, setCollections] = useState<CollectionDraft[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean }>();

  const reportError = useCallback((error: unknown): void => {
    setMessage({
      text: error instanceof Error ? error.message : copy.common.actionFailed,
      error: true,
    });
  }, []);

  const runAction = useCallback((action: () => Promise<void>): void => {
    void action().catch(reportError);
  }, [reportError]);

  const refresh = useCallback(async () => {
    const [saved, stored] = await Promise.all([
      listCollections(),
      browser.storage.local.get(ACTIVE_COLLECTION_KEY),
    ]);
    let next = saved;
    if (next.length === 0) next = [await ensureDefaultCollection()];
    const storedId =
      typeof stored[ACTIVE_COLLECTION_KEY] === 'string'
        ? stored[ACTIVE_COLLECTION_KEY]
        : '';
    const active = next.some((collection) => collection.id === storedId)
      ? storedId
      : next[0]!.id;
    setCollections(next);
    setSelectedId(active);
  }, []);

  useEffect(() => {
    runAction(refresh);
  }, [refresh, runAction]);

  const selected = collections.find((collection) => collection.id === selectedId);

  const selectCollection = async (id: string): Promise<void> => {
    setSelectedId(id);
    await browser.storage.local.set({ [ACTIVE_COLLECTION_KEY]: id });
  };

  const addCollection = async (): Promise<void> => {
    const collection = await createCollection(newName);
    setNewName('');
    await selectCollection(collection.id);
    await refresh();
  };

  const updatePrintSettings = async (
    printSettings: Partial<CollectionDraft['printSettings']>,
  ): Promise<void> => {
    if (!selected) return;
    await updateCollection(selected.id, { printSettings });
    await refresh();
  };

  const capture = async (mode: CaptureMode): Promise<void> => {
    if (!selected) return;
    setBusy(true);
    try {
      const runtimeMessage: RuntimeMessage = {
        version: MESSAGE_PROTOCOL_VERSION,
        type: 'capture/start',
        mode,
        collectionId: selected.id,
      };
      const response: RuntimeResponse = await browser.runtime.sendMessage(runtimeMessage);
      if (!response.ok) {
        throw new Error(response.error || copy.errors.startFailed);
      }
      setMessage({
        text: mode === 'full' ? copy.popup.captureStarted : copy.popup.selectionStarted,
        error: false,
      });
    } catch (error) {
      setMessage({
        text:
          error instanceof Error
            ? error.message
            : copy.errors.captureFailed,
        error: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const openManager = async (): Promise<void> => {
    await browser.tabs.create({ url: browser.runtime.getURL('/manager.html') });
    window.close();
  };

  return (
    <main className="popup">
      <header className="popup-header">
        <BrandMark />
        <div>
          <h1>{copy.appName}</h1>
          <p>{copy.popup.tagline}</p>
        </div>
      </header>

      <section className="card popup-card" aria-label={copy.popup.currentCapture}>
        <div className="collection-block">
          <label className="field">
            <span>{copy.popup.activeCollection}</span>
            <select
              value={selectedId}
              onChange={(event) => runAction(() => selectCollection(event.target.value))}
            >
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name} · {copy.common.views(collection.itemCount)}
                </option>
              ))}
            </select>
          </label>

          {selected ? (
            <div className="collection-usage muted" aria-live="polite">
              <span>{copy.common.views(selected.itemCount)}</span>
              <span>{copy.common.usage(formatBytes(selected.bytesUsed))}</span>
              <span className="usage-track" aria-hidden="true">
                <span style={{ width: `${Math.min(100, selected.bytesUsed / MAX_COLLECTION_BYTES * 100)}%` }} />
              </span>
            </div>
          ) : null}
        </div>

        <div className="capture-grid">
          <button
            className="button primary"
            aria-label={copy.popup.captureFull}
            disabled={!selected || busy}
            onClick={() => void capture('full')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 3h7l4 4v14H7zM14 3v5h4M4 7v10" />
            </svg>
            <span><strong>{copy.popup.fullTitle}</strong><small>{copy.popup.fullHint}</small></span>
          </button>
          <button
            className="button"
            aria-label={copy.popup.captureSections}
            disabled={!selected || busy}
            onClick={() => void capture('select')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 8h8v8H8z" />
            </svg>
            <span><strong>{copy.popup.sectionsTitle}</strong><small>{copy.popup.sectionsHint}</small></span>
          </button>
        </div>

        {selected ? (
          <details className="quick-settings">
            <summary>
              <span className="summary-icon" aria-hidden="true">Aa</span>
              <span>
                <strong>{copy.popup.pdfOptions}</strong>
                <small>
                  {selected.printSettings.paper === 'letter' ? copy.settings.letter : copy.settings.a4} ·{' '}
                  {selected.printSettings.orientation === 'portrait' ? copy.settings.portrait : copy.settings.landscape} ·{' '}
                  {Math.round(selected.printSettings.scale * 100)}%
                </small>
              </span>
              <span className="chevron" aria-hidden="true">⌄</span>
            </summary>
            <div className="quick-settings-grid">
              <PrintSettingsFields
                settings={selected.printSettings}
                toggleClassName="background-option"
                onChange={(printSettings) => runAction(() => updatePrintSettings(printSettings))}
              />
            </div>
          </details>
        ) : null}

        <p className="privacy-note">
          <span aria-hidden="true">◆</span>
          {copy.popup.privacy}
        </p>

        {message ? (
          <div
            className={message.error ? 'error' : 'success'}
            role={message.error ? 'alert' : 'status'}
          >
            {message.text}
          </div>
        ) : null}
      </section>

      <div className="popup-footer manager-link">
        <button className="button ghost" onClick={() => runAction(openManager)}>
          {copy.popup.openManager} <span aria-hidden="true">↗</span>
        </button>
      </div>

      <details className="new-collection-panel">
        <summary>{copy.popup.newCollection}</summary>
        <form
          className="new-collection"
          onSubmit={(event) => {
            event.preventDefault();
            runAction(addCollection);
          }}
        >
          <label className="sr-only" htmlFor="new-collection-name">
            {copy.common.collectionName}
          </label>
          <input
            id="new-collection-name"
            className="text-input"
            value={newName}
            placeholder={copy.common.collectionName}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button className="button" type="submit">
            {copy.common.create}
          </button>
        </form>
      </details>
    </main>
  );
}
