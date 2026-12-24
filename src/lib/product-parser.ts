import { isSafeHttpsAssetUrl } from "./security";
import type { AppMode, ProductBrief, ProductImage } from "./types";

const PRICE_REGEX =
  /(?:USD|US\$|\$|€|£|¥)\s?\d{1,5}(?:,\d{3})*(?:\.\d{2})?/i;

const MARKDOWN_IMAGE_REGEX = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g;
const HTML_IMAGE_REGEX = /<img[^>]+src=["'](https?:\/\/[^"']+)["'][^>]*>/gi;

const BLOCKED_IMAGE_PATTERNS = [
  /\.svg(?:\?|$)/i,
  /\.ico(?:\?|$)/i,
  /favicon/i,
  /sprite/i,
  /pixel|beacon|analytics|doubleclick|facebook\.com\/tr/i,
  /logo|icon|badge|avatar|emoji|spinner|placeholder/i,
  /1x1|spacer/i,
];

function cleanLine(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function deriveBrandFromUrl(url: string): string {
  try {
    const hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    const root = hostname.split(".")[0] ?? "Brand";
    return root
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  } catch {
    return "Brand";
  }
}

export function deriveTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname
      .split("/")
      .map((s) => decodeURIComponent(s))
      .filter(
        (s) =>
          s &&
          !/^(products?|shop|store|item|dp|p|collections?|en|us)$/i.test(s),
      );
    const slug = segments[segments.length - 1] ?? deriveBrandFromUrl(url);
    const cleaned = slug
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return `${deriveBrandFromUrl(url)} Signature Product`;
    return cleaned
      .split(" ")
      .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(" ");
  } catch {
    return "Featured Product";
  }
}

export function extractProductImages(markdown: string, fallbackAlt: string): ProductImage[] {
  const seen = new Set<string>();
  const images: ProductImage[] = [];

  const tryAdd = (rawUrl: string, altText: string) => {
    const url = rawUrl.trim();
    if (seen.has(url)) return;
    if (!isSafeHttpsAssetUrl(url)) return;
    if (BLOCKED_IMAGE_PATTERNS.some((pattern) => pattern.test(url))) return;
    seen.add(url);
    images.push({
      url,
      alt: cleanLine(altText) || fallbackAlt,
    });
  };

  for (const match of markdown.matchAll(MARKDOWN_IMAGE_REGEX)) {
    tryAdd(match[2], match[1] ?? "");
  }
  for (const match of markdown.matchAll(HTML_IMAGE_REGEX)) {
    tryAdd(match[1], fallbackAlt);
  }

  return images.slice(0, 6);
}

function inferCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(headphone|headphones|earbud|earbuds|speaker|speakers|audio|anc|dac|microphone)\b/.test(lower)) {
    return "Consumer Audio";
  }
  if (/\b(coffee|espresso|grinder|kettle|matcha|brew|mug)\b/.test(lower)) {
    return "Coffee & Kitchen";
  }
  if (/\b(serum|skincare|cream|spf|moisturizer|cleanser|beauty)\b/.test(lower)) {
    return "Beauty & Skincare";
  }
  if (/\b(bottle|flask|backpack|wallet|watch|titanium|edc)\b/.test(lower)) {
    return "Everyday Carry";
  }
  if (/\b(keyboard|mouse|monitor|desk|chair|laptop|usb|charger)\b/.test(lower)) {
    return "Tech & Workspace";
  }
  if (/\b(shoe|shoes|sneaker|sneakers|jacket|hoodie|apparel|cotton)\b/.test(lower)) {
    return "Apparel & Footwear";
  }
  if (/\b(fitness|protein|massage|recovery|yoga|gym)\b/.test(lower)) {
    return "Health & Fitness";
  }
  return "Direct-to-Consumer Product";
}

function inferAudience(category: string): string {
  switch (category) {
    case "Consumer Audio":
      return "Remote builders, commuters, and listeners who value crisp sound";
    case "Coffee & Kitchen":
      return "Home baristas, travelers, and busy mornings that demand better coffee";
    case "Beauty & Skincare":
      return "Ingredient-conscious shoppers looking for a simpler daily routine";
    case "Everyday Carry":
      return "Minimalist commuters and travelers who buy durable daily essentials";
    case "Tech & Workspace":
      return "Creators, engineers, and desk-setup enthusiasts upgrading productivity";
    case "Apparel & Footwear":
      return "Style-focused everyday buyers prioritizing comfort and build quality";
    case "Health & Fitness":
      return "Active routines looking for measurable daily recovery and performance";
    default:
      return "Online shoppers comparing practical, high-value upgrades on social feeds";
  }
}

export function parseProductFromMarkdown(params: {
  url: string;
  pageTitle?: string;
  markdown: string;
  sourceMode: AppMode;
}): ProductBrief {
  const { url, pageTitle, markdown, sourceMode } = params;
  const brand = deriveBrandFromUrl(url);

  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Pick title from first H1 or pageTitle or URL slug
  const h1Line = lines.find((line) => /^#\s+/.test(line));
  const rawTitle = h1Line
    ? cleanLine(h1Line)
    : pageTitle
      ? cleanLine(pageTitle.split(/\s+[|\-–—]\s+/)[0] ?? pageTitle)
      : deriveTitleFromUrl(url);

  const title = rawTitle.length >= 3 ? rawTitle.slice(0, 110) : deriveTitleFromUrl(url);

  // Extract first credible price
  const priceMatch = markdown.match(PRICE_REGEX);
  const price = priceMatch ? priceMatch[0].replace(/\s+/g, "") : "See product page";

  // Extract bullet selling points
  const bulletCandidates: string[] = [];
  for (const line of lines) {
    if (/^[-*•]\s+/.test(line)) {
      const cleaned = cleanLine(line.replace(/^[-*•]\s+/, ""));
      if (
        cleaned.length >= 16 &&
        cleaned.length <= 160 &&
        !/^(home|shop|cart|login|sign in|privacy|terms|menu|search|cookie)/i.test(cleaned)
      ) {
        bulletCandidates.push(cleaned);
      }
    }
  }

  // Extract summary from informative prose lines
  const proseLines = lines
    .filter((line) => !/^#{1,6}\s|^[-*•]\s|^!\[|^\|/.test(line))
    .map(cleanLine)
    .filter((line) => line.length >= 45 && line.length <= 360);

  const summary =
    proseLines[0] ??
    `Generic draft summary for ${title} (${brand}) — edit with verified product copy before rendering.`;

  const sellingPoints = Array.from(new Set(bulletCandidates)).slice(0, 4);
  if (sellingPoints.length < 3) {
    for (const prose of proseLines.slice(1, 5)) {
      const sentence = prose.split(/(?<=[.!?])\s+/)[0]?.trim();
      if (sentence && sentence.length >= 18 && !sellingPoints.includes(sentence)) {
        sellingPoints.push(sentence.slice(0, 140));
      }
      if (sellingPoints.length >= 4) break;
    }
  }
  while (sellingPoints.length < 3) {
    const fallbacks = [
      `Template placeholder: add ${title}'s primary verified feature`,
      `Template placeholder: add ${brand}'s standout proof point or spec`,
      `Template placeholder: add clear offer, pricing, or call to action`,
    ];
    sellingPoints.push(fallbacks[sellingPoints.length]);
  }

  const combinedText = `${title} ${summary} ${sellingPoints.join(" ")}`;
  const category = inferCategory(combinedText);
  const targetAudience = inferAudience(category);
  const images = extractProductImages(markdown, title);

  return {
    url,
    title,
    brand,
    price,
    category,
    summary,
    sellingPoints: sellingPoints.slice(0, 4),
    targetAudience,
    images,
    selectedImage: images[0]?.url ?? null,
    sourceMode,
    fetchedAt: new Date().toISOString(),
  };
}
