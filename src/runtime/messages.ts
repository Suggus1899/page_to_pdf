import type { CapturePayload } from '../domain/types';

export const MESSAGE_PROTOCOL_VERSION = 1 as const;

export type RuntimeMessage =
  | {
      version: 1;
      type: 'capture/full';
      collectionId: string;
      faithful: boolean;
    }
  | {
      version: 1;
      type: 'capture/select';
      collectionId: string;
      faithful: boolean;
    }
  | {
      version: 1;
      type: 'capture/selection-ready';
      collectionId: string;
      faithful: boolean;
      payload: CapturePayload;
    }
  | {
      version: 1;
      type: 'content/full';
    }
  | {
      version: 1;
      type: 'content/select';
      collectionId: string;
      faithful: boolean;
    }
  | {
      version: 1;
      type: 'content/cleanup-print';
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

