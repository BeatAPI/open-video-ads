export const MAX_TRANSIENT_POLL_ERRORS = 6;
export const MAX_POLL_BACKOFF_MS = 30_000;

export function isRetryablePollStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function computePollBackoffMs(params: {
  baseSeconds: number;
  consecutiveErrors: number;
}): number {
  const safeBaseMs = Math.max(1000, Math.round((params.baseSeconds || 2) * 1000));
  if (params.consecutiveErrors <= 0) {
    return safeBaseMs;
  }
  const factor = Math.pow(2, Math.min(params.consecutiveErrors - 1, 5));
  return Math.min(MAX_POLL_BACKOFF_MS, safeBaseMs * factor);
}
