import { NextRequest, NextResponse } from "next/server";
import { enforceLiveApiGuard, type GuardScope } from "./access-guard";
import {
  BeatApiError,
  sanitizeErrorCode,
  sanitizeSensitiveText,
} from "./beatapi-client";

export function guardLiveRequest(
  request: NextRequest,
  scope: GuardScope,
): NextResponse | null {
  const guard = enforceLiveApiGuard({ headers: request.headers, scope });
  if (guard.allowed) return null;
  return NextResponse.json(
    { error: guard.error, code: guard.code },
    {
      status: guard.status ?? 429,
      headers: guard.retryAfterSeconds
        ? { "Retry-After": String(guard.retryAfterSeconds) }
        : undefined,
    },
  );
}

export function toSanitizedErrorResponse(
  err: unknown,
  options: {
    apiKey?: string;
    fallbackMessage: string;
    classifySsrfAs400?: boolean;
  },
): NextResponse {
  if (err instanceof BeatApiError) {
    return NextResponse.json(
      {
        error: sanitizeSensitiveText(err.message, options.apiKey),
        code: sanitizeErrorCode(err.code, options.apiKey),
        retryable: err.retryable,
      },
      { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
    );
  }
  const safeMsg = sanitizeSensitiveText(
    err instanceof Error ? err.message : options.fallbackMessage,
    options.apiKey,
  );
  if (
    options.classifySsrfAs400 &&
    /Blocked SSRF|DNS resolution|Invalid|blocked/i.test(safeMsg)
  ) {
    return NextResponse.json({ error: safeMsg }, { status: 400 });
  }
  return NextResponse.json({ error: options.fallbackMessage }, { status: 500 });
}
