import type { CapturePayload } from '../domain/types';

export const MESSAGE_PROTOCOL_VERSION = 2 as const;

export type CaptureMode = 'full' | 'select';

export type RuntimeMessage =
  | {
      version: typeof MESSAGE_PROTOCOL_VERSION;
      /** Popup → background: start a capture in the active tab. */
      type: 'capture/start';
      mode: CaptureMode;
      collectionId: string;
    }
  | {
      version: typeof MESSAGE_PROTOCOL_VERSION;
      /** Background → content script: prepare the page and let the user confirm. */
      type: 'content/start';
      mode: CaptureMode;
      collectionId: string;
    }
  | {
      version: typeof MESSAGE_PROTOCOL_VERSION;
      /** Content script → background: the page is ready to be printed and stored. */
      type: 'capture/ready';
      collectionId: string;
      payload: CapturePayload;
    };

export interface RuntimeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function isRuntimeMessage(value: unknown): value is RuntimeMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<RuntimeMessage>;
  return message.version === MESSAGE_PROTOCOL_VERSION && typeof message.type === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/** Structural check for payloads that cross from a page's content script. */
export function isCapturePayload(value: unknown): value is CapturePayload {
  if (!isRecord(value) || !isRecord(value.viewport) || !isRecord(value.scope) || !isRecord(value.document)) {
    return false;
  }
  const { viewport, scope, document } = value;
  const validScope =
    scope.kind === 'full-page' ||
    (scope.kind === 'selection' && isStringArray(scope.included) && isStringArray(scope.excluded));
  return (
    typeof value.title === 'string' &&
    typeof value.url === 'string' &&
    typeof value.capturedAt === 'string' &&
    ['width', 'height', 'devicePixelRatio'].every((key) => typeof viewport[key] === 'number') &&
    validScope &&
    isStringArray(value.warnings) &&
    document.schemaVersion === 1 &&
    typeof document.title === 'string' &&
    typeof document.url === 'string' &&
    Array.isArray(document.blocks) &&
    document.blocks.every((block) => isRecord(block) && typeof block.type === 'string')
  );
}

