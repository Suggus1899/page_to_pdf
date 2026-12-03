import { createElement, useCallback, useState, type ReactNode } from 'react';
import { ActionDialog, type DialogOptions, type DialogRequest } from './ActionDialog';

/** Promise-based replacement for window.confirm/prompt with an accessible modal. */
export function useActionDialog(): {
  ask: (options: DialogOptions) => Promise<string | null>;
  dialog: ReactNode;
} {
  const [request, setRequest] = useState<DialogRequest>();
  const ask = useCallback(
    (options: DialogOptions) =>
      new Promise<string | null>((resolve) => setRequest({ ...options, resolve })),
    [],
  );
  const dialog = request
    ? createElement(ActionDialog, {
        request,
        onDone: (value: string | null) => {
          request.resolve(value);
          setRequest(undefined);
        },
      })
    : null;
  return { ask, dialog };
}
