/** Date and time in the browser's own locale, so exports match the user's settings. */
export function formatDateTime(value: string | Date): string {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
