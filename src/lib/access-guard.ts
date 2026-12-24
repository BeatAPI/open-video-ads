import crypto from "node:crypto";

export type GuardScope = "extract" | "storyboard" | "render" | "poll";

export interface GuardResult {
  allowed: boolean;
  status?: number;
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
}

interface RateBucket {
  timestamps: number[];
}

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_LIMITS: Record<GuardScope, number> = {
  extract: 20,
  storyboard: 20,
  render: 5,
  poll: 60,
};

const rateBuckets = new Map<string, RateBucket>();

export function clearAccessGuardRateLimits(): void {
  rateBuckets.clear();
}

export function isAccessTokenConfigured(): boolean {
  return Boolean(process.env.OPEN_VIDEO_ADS_ACCESS_TOKEN?.trim());
}

export function isTrustProxyEnabled(override?: boolean): boolean {
  if (typeof override === "boolean") return override;
  return process.env.OPEN_VIDEO_ADS_TRUST_PROXY?.trim().toLowerCase() === "true";
}

function timingSafeTokenEquals(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Resolves the client rate-limit bucket key.
 * Forwarding headers (X-Forwarded-For, X-Real-IP, CF-Connecting-IP) are spoofable
 * when exposed directly, so they are ONLY trusted when OPEN_VIDEO_ADS_TRUST_PROXY=true.
 */
export function extractClientBucket(params: {
  headers: Headers;
  remoteAddress?: string | null;
  trustProxy?: boolean;
}): string {
  if (isTrustProxyEnabled(params.trustProxy)) {
    const xff = params.headers.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return `proxy:${first}`;
    }
    const realIp = params.headers.get("x-real-ip")?.trim();
    if (realIp) return `proxy:${realIp}`;
    const cfIp = params.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return `proxy:${cfIp}`;
  }

  const socketIp = params.remoteAddress?.trim();
  if (socketIp) return `socket:${socketIp}`;
  return "direct:default";
}

function extractProvidedAccessToken(headers: Headers): string | null {
  const direct = headers.get("x-access-token")?.trim();
  if (direct) return direct;
  const auth = headers.get("authorization")?.trim();
  if (auth && /^bearer\s+/i.test(auth)) {
    return auth.replace(/^bearer\s+/i, "").trim();
  }
  return null;
}

function resolveRateLimitConfig(scope: GuardScope): {
  maxRequests: number;
  windowMs: number;
} {
  const envWindow = Number(process.env.OPEN_VIDEO_ADS_RATE_LIMIT_WINDOW_MS);
  const windowMs =
    Number.isFinite(envWindow) && envWindow >= 1000 ? envWindow : DEFAULT_WINDOW_MS;

  const envMax = Number(process.env.OPEN_VIDEO_ADS_RATE_LIMIT_MAX);
  const maxRequests =
    Number.isFinite(envMax) && envMax >= 1 ? Math.floor(envMax) : DEFAULT_LIMITS[scope];

  return { maxRequests, windowMs };
}

/**
 * Protects Live Mode API endpoints from public abuse:
 * 1. If OPEN_VIDEO_ADS_ACCESS_TOKEN is configured, requires a matching X-Access-Token or Bearer token.
 * 2. Applies an in-memory per-client sliding-window rate limit per endpoint scope without trusting
 *    unverified forwarding headers unless OPEN_VIDEO_ADS_TRUST_PROXY=true.
 */
export function enforceLiveApiGuard(params: {
  headers: Headers;
  scope: GuardScope;
  remoteAddress?: string | null;
  trustProxy?: boolean;
  nowMs?: number;
  accessToken?: string;
  maxRequestsOverride?: number;
  windowMsOverride?: number;
}): GuardResult {
  const requiredToken = (
    params.accessToken ?? process.env.OPEN_VIDEO_ADS_ACCESS_TOKEN ?? ""
  ).trim();

  if (requiredToken) {
    const provided = extractProvidedAccessToken(params.headers);
    if (!provided || !timingSafeTokenEquals(requiredToken, provided)) {
      return {
        allowed: false,
        status: 401,
        code: "access_token_required",
        error:
          "Unauthorized: valid X-Access-Token (or Authorization: Bearer) is required for Live Mode.",
      };
    }
  }

  const nowMs = params.nowMs ?? Date.now();
  const { maxRequests: defaultMax, windowMs: defaultWindow } = resolveRateLimitConfig(
    params.scope,
  );
  const maxRequests = params.maxRequestsOverride ?? defaultMax;
  const windowMs = params.windowMsOverride ?? defaultWindow;

  const clientBucket = extractClientBucket({
    headers: params.headers,
    remoteAddress: params.remoteAddress,
    trustProxy: params.trustProxy,
  });
  const bucketKey = `${params.scope}:${clientBucket}`;
  const bucket = rateBuckets.get(bucketKey) ?? { timestamps: [] };

  const cutoff = nowMs - windowMs;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    rateBuckets.set(bucketKey, bucket);
    return {
      allowed: false,
      status: 429,
      code: "rate_limited",
      retryAfterSeconds,
      error: `Rate limit exceeded for live ${params.scope} endpoint. Retry in ${retryAfterSeconds}s.`,
    };
  }

  bucket.timestamps.push(nowMs);
  rateBuckets.set(bucketKey, bucket);
  return { allowed: true };
}
