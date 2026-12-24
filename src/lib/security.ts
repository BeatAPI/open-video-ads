import { lookup as nodeDnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

export interface PinnedPublicUrl {
  normalizedUrl: string;
  hostname: string;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  addresses: Array<{ address: string; family: number }>;
}

const MAX_URL_LENGTH = 2048;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "broadcasthost",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home.arpa",
  ".corp",
  ".lan",
  ".localdomain",
];

function parseNumericIpv4(hostname: string): [number, number, number, number] | null {
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    const value = Number(hostname);
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      return null;
    }
    return [
      (value >>> 24) & 255,
      (value >>> 16) & 255,
      (value >>> 8) & 255,
      value & 255,
    ];
  }

  const parts = hostname.split(".");
  if (parts.length !== 4) return null;

  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0x[0-9a-f]+|0[0-7]*|[1-9]\d*|0)$/i.test(part)) {
      return null;
    }
    let parsed: number;
    if (/^0x/i.test(part)) {
      parsed = Number.parseInt(part, 16);
    } else if (part.length > 1 && part.startsWith("0")) {
      parsed = Number.parseInt(part, 8);
    } else {
      parsed = Number.parseInt(part, 10);
    }
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 255) {
      return null;
    }
    octets.push(parsed);
  }

  return [octets[0], octets[1], octets[2], octets[3]];
}

export function isPrivateOrReservedIpv4([a, b, c]: [number, number, number, number]): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function expandIpv6ToGroups(ip: string): number[] | null {
  const cleaned = ip.toLowerCase().split("%")[0];
  const lastColon = cleaned.lastIndexOf(":");
  let working = cleaned;
  if (lastColon !== -1 && cleaned.slice(lastColon + 1).includes(".")) {
    const ipv4 = parseNumericIpv4(cleaned.slice(lastColon + 1));
    if (!ipv4) return null;
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    working = `${cleaned.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = working.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && missing < 0) return null;

  const fullParts =
    halves.length === 2
      ? [...left, ...Array<string>(missing).fill("0"), ...right]
      : left;
  if (fullParts.length !== 8) return null;

  const groups: number[] = [];
  for (const part of fullParts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

export function isPrivateOrReservedIpv6(ip: string): boolean {
  const groups = expandIpv6ToGroups(ip);
  if (!groups) return true;

  if (groups.every((g) => g === 0)) return true; // :: unspecified
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1

  const isV4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    (groups[5] === 0xffff || groups[5] === 0);
  if (isV4Mapped) {
    const octets: [number, number, number, number] = [
      (groups[6] >>> 8) & 0xff,
      groups[6] & 0xff,
      (groups[7] >>> 8) & 0xff,
      groups[7] & 0xff,
    ];
    return isPrivateOrReservedIpv4(octets);
  }

  const first = groups[0];
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-Local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 Site-Local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // Documentation
  if (first === 0x0064 && groups[1] === 0xff9b) return true; // NAT64

  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    const octets = parseNumericIpv4(ip);
    return !octets || isPrivateOrReservedIpv4(octets);
  }
  if (family === 6) {
    return isPrivateOrReservedIpv6(ip);
  }
  return true;
}

function isIpv6Literal(hostname: string): boolean {
  return hostname.startsWith("[") || hostname.includes(":");
}

export function validatePublicHttpUrl(
  rawInput: string,
  options?: { requireHttps?: boolean },
): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter a product URL." };
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    return {
      valid: false,
      error: `URL exceeds maximum length of ${MAX_URL_LENGTH} characters.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Invalid URL format. Include https:// or http://." };
  }

  const allowedProtocols = options?.requireHttps ? ["https:"] : ["http:", "https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return {
      valid: false,
      error: options?.requireHttps
        ? "Only https:// URLs are allowed for media references."
        : "Only public http:// and https:// URLs are supported.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: "URLs containing embedded credentials are not allowed.",
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!hostname) {
    return { valid: false, error: "URL is missing a valid hostname." };
  }

  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { valid: false, error: "Local and metadata hostnames are blocked." };
  }

  if (BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { valid: false, error: "Private network domain suffixes are blocked." };
  }

  if (isIpv6Literal(hostname)) {
    return {
      valid: false,
      error: "Direct IPv6 address literals are not allowed. Use a public domain name.",
    };
  }

  const ipv4 = parseNumericIpv4(hostname);
  if (ipv4) {
    if (isPrivateOrReservedIpv4(ipv4)) {
      return {
        valid: false,
        error: "Private, loopback, and reserved IP addresses are blocked.",
      };
    }
    return {
      valid: false,
      error: "Direct IP addresses are blocked. Please provide a public domain URL.",
    };
  }

  if (!hostname.includes(".")) {
    return {
      valid: false,
      error: "Single-label hostnames are blocked. Use a public domain name.",
    };
  }

  const labels = hostname.split(".");
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$|^xn--[a-z0-9-]{2,59}$/i.test(tld)) {
    return {
      valid: false,
      error: "Hostname must end with a valid public top-level domain.",
    };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

export function assertPublicHttpUrl(
  rawInput: string,
  options?: { requireHttps?: boolean },
): string {
  const result = validatePublicHttpUrl(rawInput, options);
  if (!result.valid || !result.normalizedUrl) {
    throw new Error(result.error ?? "Invalid public URL.");
  }
  return result.normalizedUrl;
}

export function isSafeHttpsAssetUrl(rawUrl: string): boolean {
  return validatePublicHttpUrl(rawUrl, { requireHttps: true }).valid;
}

/**
 * Validates URL syntax/hostname, resolves DNS A/AAAA records, rejects any non-public IP,
 * and returns a pinned public IP so callers can connect directly without DNS rebinding TOCTOU.
 */
export async function resolvePublicUrlPinned(
  rawInput: string,
  options?: {
    requireHttps?: boolean;
    lookup?: DnsLookupFn;
  },
): Promise<PinnedPublicUrl> {
  const normalizedUrl = assertPublicHttpUrl(rawInput, {
    requireHttps: options?.requireHttps,
  });
  const hostname = new URL(normalizedUrl).hostname;
  const lookupFn: DnsLookupFn = options?.lookup ?? nodeDnsLookup;

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(hostname, { all: true });
  } catch {
    throw new Error(`DNS resolution failed for host "${hostname}".`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`Host "${hostname}" did not resolve to any IP address.`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(
        `Blocked SSRF target: host "${hostname}" resolved to non-public IP ${record.address}.`,
      );
    }
  }

  const primary = records[0];
  const family: 4 | 6 = primary.family === 6 || net.isIPv6(primary.address) ? 6 : 4;
  return {
    normalizedUrl,
    hostname,
    pinnedAddress: primary.address,
    pinnedFamily: family,
    addresses: records,
  };
}

export async function assertPublicResolvableUrl(
  rawInput: string,
  options?: {
    requireHttps?: boolean;
    lookup?: DnsLookupFn;
  },
): Promise<string> {
  const pinned = await resolvePublicUrlPinned(rawInput, options);
  return pinned.normalizedUrl;
}

export type PinnedTransportFn = (params: {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  method: string;
  headers: Record<string, string>;
  timeoutMs: number;
}) => Promise<Response>;

/**
 * Performs a single HTTP(S) request via Node native http/https with a custom lookup
 * callback pinned to the already-validated public IP and proper Host + TLS SNI servername,
 * eliminating DNS rebinding TOCTOU.
 */
export function pinnedNodeRequest(params: {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  method: string;
  headers: Record<string, string>;
  timeoutMs: number;
}): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const isHttps = params.url.protocol === "https:";
    const transport = isHttps ? https : http;

    const pinnedLookup: http.AgentOptions["lookup"] = (
      _hostname,
      lookupOptions,
      callback,
    ) => {
      if (lookupOptions && "all" in lookupOptions && lookupOptions.all) {
        (
          callback as unknown as (
            err: null,
            addrs: Array<{ address: string; family: number }>,
          ) => void
        )(null, [{ address: params.pinnedAddress, family: params.pinnedFamily }]);
        return;
      }
      callback(null, params.pinnedAddress, params.pinnedFamily);
    };

    const reqOptions: https.RequestOptions = {
      protocol: params.url.protocol,
      hostname: params.url.hostname,
      port: params.url.port ? Number(params.url.port) : isHttps ? 443 : 80,
      path: `${params.url.pathname}${params.url.search}`,
      method: params.method,
      headers: {
        Host: params.url.host,
        ...params.headers,
      },
      lookup: pinnedLookup,
      timeout: params.timeoutMs,
      ...(isHttps ? { servername: params.url.hostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      res.on("end", () => {
        const resHeaders = new Headers();
        for (const [key, val] of Object.entries(res.headers)) {
          if (Array.isArray(val)) {
            for (const item of val) resHeaders.append(key, item);
          } else if (typeof val === "string") {
            resHeaders.set(key, val);
          }
        }
        const status = res.statusCode ?? 502;
        const body =
          status === 204 || status === 304 || (status >= 300 && status < 400)
            ? null
            : new Uint8Array(Buffer.concat(chunks));
        resolve(new Response(body, { status, headers: resHeaders }));
      });
      res.on("error", reject);
    });

    req.on("timeout", () => {
      req.destroy(new Error(`Pinned request timed out after ${params.timeoutMs}ms.`));
    });
    req.on("error", reject);
    req.end();
  });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Fetches a public URL with manual redirect handling and DNS-pinned sockets:
 * every hop resolves DNS once, rejects private/reserved IPs, and connects directly
 * to the validated pinned public IP with Host & TLS SNI preserved (no TOCTOU).
 */
export async function safeFetchWithRedirectGuard(
  rawUrl: string,
  options?: {
    requireHttps?: boolean;
    maxRedirects?: number;
    timeoutMs?: number;
    lookup?: DnsLookupFn;
    pinnedTransport?: PinnedTransportFn;
    fetchImpl?: typeof fetch;
    init?: RequestInit;
  },
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 5;
  const timeoutMs = options?.timeoutMs ?? 30_000;
  const method = (options?.init?.method ?? "GET").toUpperCase();
  const baseHeaders: Record<string, string> = {};
  if (options?.init?.headers) {
    new Headers(options.init.headers).forEach((val, key) => {
      baseHeaders[key] = val;
    });
  }

  let current = await resolvePublicUrlPinned(rawUrl, {
    requireHttps: options?.requireHttps,
    lookup: options?.lookup,
  });

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let response: Response;
    if (options?.fetchImpl) {
      response = await options.fetchImpl(current.normalizedUrl, {
        ...options.init,
        redirect: "manual",
      });
    } else {
      const transport = options?.pinnedTransport ?? pinnedNodeRequest;
      response = await transport({
        url: new URL(current.normalizedUrl),
        pinnedAddress: current.pinnedAddress,
        pinnedFamily: current.pinnedFamily,
        method,
        headers: baseHeaders,
        timeoutMs,
      });
    }

    if (!REDIRECT_STATUSES.has(response.status)) {
      return response;
    }

    if (hop === maxRedirects) {
      throw new Error(`Too many redirects (exceeded ${maxRedirects} hops).`);
    }

    const location = response.headers.get("location");
    if (!location) {
      throw new Error("Redirect response is missing a Location header.");
    }

    const resolvedTarget = new URL(location, current.normalizedUrl).toString();
    current = await resolvePublicUrlPinned(resolvedTarget, {
      requireHttps: options?.requireHttps,
      lookup: options?.lookup,
    });
  }

  throw new Error("Redirect guard exhausted.");
}
