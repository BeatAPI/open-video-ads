import type {
  CostEstimate,
  Storyboard,
  VideoModelId,
  VideoResolution,
} from "./types";

export interface QuoteBinding {
  revision: number;
  model: VideoModelId;
  resolution: VideoResolution;
  durationSec: number;
  isSample: boolean;
  estimate: CostEstimate;
}

export interface SelectionSnapshot {
  revision: number;
  model: VideoModelId;
  resolution: VideoResolution;
  durationSec: number;
  isSample: boolean;
  storyboard: Storyboard | null;
}

/**
 * Hard pre-submit consistency lock: verifies that the latest accepted quote
 * matches the exact current workflow revision, model, resolution, duration,
 * sample flag, and storyboard act sum before allowing render submission.
 */
export function isQuoteConsistentWithSelection(
  quote: QuoteBinding | null,
  current: SelectionSnapshot,
): boolean {
  if (!quote || !current.storyboard) return false;
  if (quote.revision !== current.revision) return false;
  if (quote.model !== current.model) return false;
  if (quote.resolution !== current.resolution) return false;
  if (quote.durationSec !== current.durationSec) return false;
  if (quote.isSample !== current.isSample) return false;

  const sb = current.storyboard;
  if (sb.model !== current.model) return false;
  if (sb.resolution !== current.resolution) return false;
  if (sb.totalDurationSec !== current.durationSec) return false;
  if (!Array.isArray(sb.acts) || sb.acts.length !== 3) return false;

  const actSum = sb.acts.reduce((sum, act) => sum + act.durationSec, 0);
  if (actSum !== current.durationSec) return false;

  return true;
}

export interface RevisionGuard {
  current(): number;
  bump(): { revision: number; signal: AbortSignal };
  isCurrent(revision: number): boolean;
  abortAll(): void;
}

/**
 * Monotonic workflow revision guard with automatic AbortController cancellation.
 * Any previous in-flight storyboard or pricing request is aborted on bump, and
 * stale responses carrying an older revision number are unconditionally dropped.
 */
export function createRevisionGuard(): RevisionGuard {
  let revision = 0;
  let activeController: AbortController | null = null;

  return {
    current() {
      return revision;
    },
    bump() {
      if (activeController) {
        activeController.abort();
      }
      revision += 1;
      activeController = new AbortController();
      return { revision, signal: activeController.signal };
    },
    isCurrent(targetRevision: number) {
      return targetRevision === revision;
    },
    abortAll() {
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
    },
  };
}
