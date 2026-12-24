import { lookup as nodeDnsLookup } from "node:dns/promises";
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
  // Block single-integer or hex/octal IPv4 obfuscations such as 2130706433 or 0x7f000001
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
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4, 240.0.0.0/4)
  return false;
}

function expandIpv6ToGroups(ip: string): number[] | null {
  const cleaned = ip.toLowerCase().split("%")[0];
  // Handle IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1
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
  if (!groups) return true; // fail closed on unparseable IPv6

  const allZero = groups.every((g) => g === 0);
  if (allZero) return true; // :: unspecified

  const isLoopback =
    groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
  if (isLoopback) return true; // ::1 loopback

  // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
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
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 Deprecated Site-Local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
  if (first === 0x2001 && groups[1] === 0x0db8) return true; // 2001:db8::/32 Documentation
  if (first === 0x0064 && groups[1] === 0xff9b) return true; // 64:ff9b::/96 NAT64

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

  // Block raw IPv6 literals (covers ::1, fe80::, fc00::, ::ffff:127.0.0.1, etc.)
  if (isIpv6Literal(hostname)) {
    return {
      valid: false,
      error: "Direct IPv6 address literals are not allowed. Use a public domain name.",
    };
  }

  // Check IPv4 and obfuscated numeric IPv4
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

  // Must be a public multi-label domain name with valid TLD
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
 * Deep SSRF check: validates URL syntax/hostname AND resolves DNS A/AAAA records
 * to verify every resolved IP belongs to public routable space.
 */
export async function assertPublicResolvableUrl(
  rawInput: string,
  options?: {
    requireHttps?: boolean;
    lookup?: DnsLookupFn;
  },
): Promise<string> {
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

  return normalizedUrl;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs a fetch with redirect: "manual", verifying every hop (initial URL and
 * each Location target) through full URL + DNS public-IP SSRF checks.
 */
export async function safeFetchWithRedirectGuard(
  rawUrl: string,
  options?: {
    requireHttps?: boolean;
    maxRedirects?: number;
    fetchImpl?: typeof fetch;
    lookup?: DnsLookupFn;
    init?: RequestInit;
  },
): Promise<Response> {
  const maxRedirects = options?.maxRedirects ?? 5;
  const fetchImpl = options?.fetchImpl ?? fetch;

  let currentUrl = await assertPublicResolvableUrl(rawUrl, {
    requireHttps: options?.requireHttps,
    lookup: options?.lookup,
  });

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetchImpl(currentUrl, {
      ...options?.init,
      redirect: "manual",
    });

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

    const resolvedTarget = new URL(location, currentUrl).toString();
    currentUrl = await assertPublicResolvableUrl(resolvedTarget, {
      requireHttps: options?.requireHttps,
      lookup: options?.lookup,
    });
  }

  throw new Error("Redirect guard exhausted.");
}
