import { describe, expect, it } from "vitest";
import {
  computePollBackoffMs,
  isRetryablePollStatus,
  MAX_POLL_BACKOFF_MS,
  MAX_TRANSIENT_POLL_ERRORS,
} from "@/lib/polling";

describe("Resilient polling backoff & retry classification", () => {
  it("classifies 5xx, 429, and 408 as retryable transient statuses and 4xx client errors as terminal", () => {
    expect(isRetryablePollStatus(503)).toBe(true);
    expect(isRetryablePollStatus(502)).toBe(true);
    expect(isRetryablePollStatus(500)).toBe(true);
    expect(isRetryablePollStatus(429)).toBe(true);
    expect(isRetryablePollStatus(408)).toBe(true);

    expect(isRetryablePollStatus(400)).toBe(false);
    expect(isRetryablePollStatus(401)).toBe(false);
    expect(isRetryablePollStatus(404)).toBe(false);
  });

  it("grows retry backoff exponentially and caps at MAX_POLL_BACKOFF_MS", () => {
    expect(computePollBackoffMs({ baseSeconds: 5, consecutiveErrors: 0 })).toBe(5000);
    expect(computePollBackoffMs({ baseSeconds: 5, consecutiveErrors: 1 })).toBe(5000);
    expect(computePollBackoffMs({ baseSeconds: 5, consecutiveErrors: 2 })).toBe(10000);
    expect(computePollBackoffMs({ baseSeconds: 5, consecutiveErrors: 3 })).toBe(20000);
    expect(computePollBackoffMs({ baseSeconds: 5, consecutiveErrors: 4 })).toBe(
      MAX_POLL_BACKOFF_MS,
    );
    expect(MAX_TRANSIENT_POLL_ERRORS).toBeGreaterThanOrEqual(3);
  });
});
