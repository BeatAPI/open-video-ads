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
  if (!sb.acts.every((act) => Number.isSafeInteger(act.durationSec) && act.durationSec >= 2)) {
    return false;
  }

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

export interface WorkflowSyncController {
  currentRevision(): number;
  isGeneratingScript(): boolean;
  isCurrent(revision: number): boolean;
  /** Starts a storyboard regeneration request: bumps revision, aborts prior work, marks generatingScript=true. */
  beginScriptGeneration(): { revision: number; signal: AbortSignal };
  /** Finishes a storyboard regeneration request: clears generatingScript ONLY if this revision is still the active script revision. */
  finishScriptGeneration(revision: number): boolean;
  /** Bumps revision for manual edits/model/aspect/duration changes: aborts prior work and immediately resets generatingScript=false. */
  bumpForUserChange(): { revision: number; signal: AbortSignal };
  abortAll(): void;
}

/**
 * Shared production state controller used by StudioShell to coordinate
 * monotonic revisions, AbortController cancellation, and generatingScript lifecycle.
 */
export function createWorkflowSyncController(): WorkflowSyncController {
  const guard = createRevisionGuard();
  let activeScriptRevision: number | null = null;

  return {
    currentRevision() {
      return guard.current();
    },
    isGeneratingScript() {
      return activeScriptRevision !== null;
    },
    isCurrent(revision: number) {
      return guard.isCurrent(revision);
    },
    beginScriptGeneration() {
      const next = guard.bump();
      activeScriptRevision = next.revision;
      return next;
    },
    finishScriptGeneration(revision: number) {
      if (activeScriptRevision === revision) {
        activeScriptRevision = null;
      }
      return activeScriptRevision !== null;
    },
    bumpForUserChange() {
      const next = guard.bump();
      activeScriptRevision = null;
      return next;
    },
    abortAll() {
      guard.abortAll();
      activeScriptRevision = null;
    },
  };
}
