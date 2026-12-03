import { useEffect, useId, useRef, useState } from 'react';
import { copy } from '../../src/i18n/es';

export interface DialogOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
  /** When set, the dialog asks for a text value with this label. */
  inputLabel?: string;
  initialValue?: string;
}

export interface DialogRequest extends DialogOptions {
  resolve: (value: string | null) => void;
}

export function ActionDialog({ request, onDone }: { request: DialogRequest; onDone: (value: string | null) => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(request.initialValue ?? '');
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    // showModal gives a native focus trap and Escape handling; jsdom lacks it.
    if (dialog && typeof dialog.showModal === 'function') dialog.showModal();
    else dialog?.setAttribute('open', '');
    return () => returnFocus?.focus();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="action-dialog"
      aria-labelledby={titleId}
      aria-describedby={request.message ? messageId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onDone(null);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onDone(request.inputLabel ? value : '');
        }}
      >
        <h2 id={titleId}>{request.title}</h2>
        {request.message ? <p id={messageId} className="muted">{request.message}</p> : null}
        {request.inputLabel ? (
          <label className="field">
            <span>{request.inputLabel}</span>
            <input
              className="text-input"
              value={value}
              autoFocus
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        ) : null}
        <div className="action-dialog-buttons">
          <button type="button" className="button" onClick={() => onDone(null)}>
            {copy.common.cancel}
          </button>
          <button
            type="submit"
            className={'button ' + (request.danger ? 'danger' : 'primary')}
            autoFocus={!request.inputLabel}
          >
            {request.confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
