export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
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

function isPrivateOrReservedIpv4([a, b, c]: [number, number, number, number]): boolean {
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
