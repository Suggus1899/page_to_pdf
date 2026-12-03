/**
 * Saves a blob through the downloads API and releases its object URL only once the
 * browser finished or abandoned the download, so a slow "Save as" dialog never fails.
 */
export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  let downloadId: number | undefined;
  let released = false;

  const release = (): void => {
    if (released) return;
    released = true;
    browser.downloads.onChanged.removeListener(onChanged);
    URL.revokeObjectURL(url);
  };
  function onChanged(delta: Browser.downloads.DownloadDelta): void {
    if (delta.id !== downloadId) return;
    const state = delta.state?.current;
    if (state === 'complete' || state === 'interrupted') release();
  }

  browser.downloads.onChanged.addListener(onChanged);
  try {
    downloadId = await browser.downloads.download({ url, filename, saveAs: true });
  } catch (error) {
    release();
    throw error;
  }

  // The download may have settled before its id was known.
  const [item] = await browser.downloads.search({ id: downloadId });
  if (!item || item.state !== 'in_progress') release();
}
