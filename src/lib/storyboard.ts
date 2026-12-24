import {
  getAdStyleOption,
  getVideoModelOption,
  normalizeDurationForModel,
} from "./catalog";
import type {
  AdStyleId,
  AppMode,
  AspectRatio,
  ProductBrief,
  Storyboard,
  StoryboardAct,
  VideoModelId,
  VideoResolution,
} from "./types";

export const REQUIRED_ACT_COUNT = 3;

export function validateThreeActStoryboard(
  storyboard: unknown,
): { valid: boolean; error?: string } {
  if (!storyboard || typeof storyboard !== "object") {
    return { valid: false, error: "Missing valid storyboard object." };
  }
  const sb = storyboard as { acts?: unknown; scenes?: unknown };
  if (Array.isArray(sb.scenes) && sb.scenes.length !== REQUIRED_ACT_COUNT) {
    return {
      valid: false,
      error: `Storyboard must contain exactly ${REQUIRED_ACT_COUNT} scenes/acts (received ${sb.scenes.length}).`,
    };
  }
  if (!Array.isArray(sb.acts) || sb.acts.length !== REQUIRED_ACT_COUNT) {
    const count = Array.isArray(sb.acts) ? sb.acts.length : 0;
    return {
      valid: false,
      error: `Storyboard must contain exactly ${REQUIRED_ACT_COUNT} acts (Hook, Proof, CTA); received ${count}.`,
    };
  }
  for (let i = 0; i < sb.acts.length; i += 1) {
    const act = sb.acts[i] as Partial<StoryboardAct> | null;
    if (
      !act ||
      typeof act.visualPrompt !== "string" ||
      !act.visualPrompt.trim() ||
      typeof act.audioScript !== "string" ||
      !act.audioScript.trim()
    ) {
      return {
        valid: false,
        error: `Act ${i + 1} must include non-empty visualPrompt and audioScript.`,
      };
    }
    if (
      typeof act.durationSec !== "number" ||
      !Number.isSafeInteger(act.durationSec) ||
      act.durationSec < 1 ||
      act.durationSec > 30
    ) {
      return {
        valid: false,
        error: `Act ${i + 1} durationSec must be a safe positive integer between 1 and 30.`,
      };
    }
  }
  return { valid: true };
}

export function splitActDurations(
  totalDurationSec: number,
  modelId: VideoModelId = "muse-video-2",
): [number, number, number] {
  const clamped = normalizeDurationForModel(modelId, totalDurationSec);
  const act1 = Math.max(2, Math.round(clamped * 0.3));
  const act3 = Math.max(2, Math.round(clamped * 0.25));
  const act2 = Math.max(2, clamped - act1 - act3);
  const diff = act1 + act2 + act3 - clamped;
  return diff !== 0 ? [act1, Math.max(2, act2 - diff), act3] : [act1, act2, act3];
}

export function normalizeActsToModelDuration(
  acts: StoryboardAct[],
  modelId: VideoModelId,
): { acts: StoryboardAct[]; totalDurationSec: number } {
  if (!Array.isArray(acts) || acts.length !== REQUIRED_ACT_COUNT) {
    const count = Array.isArray(acts) ? acts.length : 0;
    throw new Error(
      `Storyboard must contain exactly ${REQUIRED_ACT_COUNT} acts (received ${count}).`,
    );
  }
  for (let i = 0; i < acts.length; i += 1) {
    const d = acts[i]?.durationSec;
    if (typeof d !== "number" || !Number.isSafeInteger(d) || d < 1 || d > 30) {
      throw new Error(
        `Act ${i + 1} durationSec must be a safe positive integer (received ${String(d)}).`,
      );
    }
  }
  const rawSum = acts.reduce((sum, a) => sum + a.durationSec, 0);
  const target = normalizeDurationForModel(modelId, rawSum);
  if (rawSum === target && acts.every((a) => a.durationSec >= 2)) {
    return { acts: acts.map((a) => ({ ...a })), totalDurationSec: target };
  }
  const split = splitActDurations(target, modelId);
  return {
    acts: [0, 1, 2].map((idx) => ({ ...acts[idx], durationSec: split[idx] })),
    totalDurationSec: target,
  };
}

export function composeVideoPromptFromActs(params: {
  productTitle: string;
  brand: string;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  acts: StoryboardAct[];
}): { combinedVideoPrompt: string; audioDirection: string } {
  const styleOption = getAdStyleOption(params.style);
  const framing =
    params.aspectRatio === "9:16"
      ? "vertical 9:16 social video framing"
      : "widescreen 16:9 commercial framing";

  let cursor = 0;
  const timelineBlocks = params.acts.map((act) => {
    const start = cursor;
    const end = cursor + act.durationSec;
    cursor = end;
    return `[${start}s-${end}s · Act ${act.actNumber} ${act.label}] ${act.visualPrompt} Camera: ${act.cameraDirection}. Spoken line: "${act.audioScript}"`;
  });

  const combinedVideoPrompt = [
    `Commercial short video ad for ${params.productTitle} by ${params.brand}.`,
    `Style: ${styleOption.name} (${styleOption.pacingHint}), ${framing}.`,
    `Keep product geometry, finish, and branding consistent across all cuts.`,
    timelineBlocks.join(" "),
  ]
    .join(" ")
    .slice(0, 4900);

  const audioDirection = [
    `${styleOption.audioTone}.`,
    `Native synchronized speech and clean foley matching each cut:`,
    params.acts
      .map((act) => `Act ${act.actNumber} (${act.durationSec}s): "${act.audioScript}"`)
      .join(" "),
  ]
    .join(" ")
    .slice(0, 1900);

  return { combinedVideoPrompt, audioDirection };
}

function resolveBrand(storyboard: Storyboard, brand?: string): string {
  return (
    brand?.trim() ||
    storyboard.brand?.trim() ||
    storyboard.productTitle.split(" ")[0] ||
    "Brand"
  );
}

/** Shared helper to keep acts, totalDurationSec, brand, and prompts synchronized. */
function rebuildStoryboard(
  base: Storyboard,
  acts: StoryboardAct[],
  brand?: string,
): Storyboard {
  const resolvedBrand = resolveBrand(base, brand);
  const totalDurationSec = acts.reduce((sum, a) => sum + a.durationSec, 0);
  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: base.productTitle,
    brand: resolvedBrand,
    style: base.style,
    aspectRatio: base.aspectRatio,
    acts,
  });

  return {
    ...base,
    brand: resolvedBrand,
    acts,
    totalDurationSec,
    combinedVideoPrompt,
    audioDirection,
  };
}

export function syncStoryboardDuration(
  storyboard: Storyboard,
  nextTotalDurationSec: number,
  brand?: string,
): Storyboard {
  const targetTotal = normalizeDurationForModel(storyboard.model, nextTotalDurationSec);
  const validThree =
    storyboard.acts.length === REQUIRED_ACT_COUNT &&
    storyboard.acts.every(
      (act) => Number.isSafeInteger(act.durationSec) && act.durationSec >= 2,
    );
  const currentSum = validThree
    ? storyboard.acts.reduce((sum, act) => sum + act.durationSec, 0)
    : -1;

  // Preserve valid custom 3-act splits (e.g. 2/2/5 = 9s) when total duration is unchanged
  const nextActs =
    validThree && currentSum === targetTotal
      ? storyboard.acts.map((act) => ({ ...act }))
      : (() => {
          const split = splitActDurations(targetTotal, storyboard.model);
          return storyboard.acts.map((act, idx) => ({
            ...act,
            durationSec: split[idx] ?? act.durationSec,
          }));
        })();

  return rebuildStoryboard(storyboard, nextActs, brand);
}

export function syncStoryboardAspectRatio(
  storyboard: Storyboard,
  nextAspectRatio: AspectRatio,
  brand?: string,
): Storyboard {
  return rebuildStoryboard(
    { ...storyboard, aspectRatio: nextAspectRatio },
    storyboard.acts,
    brand,
  );
}

export function updateStoryboardAct(
  storyboard: Storyboard,
  actIndex: number,
  patch: Partial<StoryboardAct>,
  brand?: string,
): Storyboard {
  const patchedActs = storyboard.acts.map((act, idx) => {
    if (idx !== actIndex) return act;
    const nextDuration =
      typeof patch.durationSec === "number" && Number.isFinite(patch.durationSec)
        ? Math.max(2, Math.min(10, Math.round(patch.durationSec)))
        : act.durationSec;
    return { ...act, ...patch, durationSec: nextDuration };
  });

  const { acts: normalizedActs } = normalizeActsToModelDuration(
    patchedActs,
    storyboard.model,
  );
  return rebuildStoryboard(storyboard, normalizedActs, brand);
}

const TRAILING_DANGLING_WORDS = new Set([
  "a", "an", "the", "of", "in", "on", "to", "for", "with", "at", "by", "from", "out",
  "and", "or", "that", "as", "than", "comparable", "your", "its", "their", "our", "any",
  "all", "very", "more", "less", "most", "into", "over", "under", "through", "without",
  "built", "designed", "tunes", "delivers", "leaves", "holds", "opens", "works", "keeps",
]);

function isPlaceholderSellingPoint(text: string): boolean {
  return /^template placeholder:/i.test(text.trim());
}

function compactPhrase(text: string, maxWords: number): string {
  const clean = text
    .split(
      /\s+[—–]\s+|,\s+|\s+(?:with|for|than|that|to|from|delivers|tunes|leaves)\s+/i,
    )[0]
    .replace(/\s+/g, " ")
    .trim();
  const words = clean.split(" ").filter(Boolean);
  let slice = words.length <= maxWords ? words : words.slice(0, maxWords);
  while (slice.length > 2 && TRAILING_DANGLING_WORDS.has(slice[slice.length - 1].toLowerCase())) {
    slice = slice.slice(0, -1);
  }
  return slice.join(" ").replace(/[.,;:\-]+$/, "");
}

function lowerFirstIfSafe(text: string): string {
  // Preserve acronyms like USB-C / ANC / Grade-1 / numbers
  if (/^[A-Z0-9]{2,}|^\d/.test(text)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function buildHeuristicStoryboard(params: {
  product: ProductBrief;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  model: VideoModelId;
  resolution?: VideoResolution;
  totalDurationSec: number;
  sourceMode: AppMode;
  scriptModel?: string;
}): Storyboard {
  const modelOption = getVideoModelOption(params.model);
  const resolution: VideoResolution =
    params.resolution && modelOption.supportedResolutions.includes(params.resolution)
      ? params.resolution
      : modelOption.defaultResolution;

  const [d1, d2, d3] = splitActDurations(params.totalDurationSec, params.model);
  const totalDurationSec = d1 + d2 + d3;

  const shortTitle = compactPhrase(params.product.title, 4);
  const verifiedPoints = params.product.sellingPoints.filter(
    (p) => p.trim().length > 0 && !isPlaceholderSellingPoint(p),
  );
  const point1Full =
    verifiedPoints[0] ?? `${params.product.title} clean everyday build`;
  const point2Full =
    verifiedPoints[1] ?? `compact design by ${params.product.brand}`;
  const shortPoint1 = compactPhrase(point1Full, 5);
  const shortPoint2 = compactPhrase(point2Full, 4);
  const priceTag =
    params.product.price && params.product.price !== "See product page"
      ? ` at ${params.product.price}`
      : "";
  const overlayPrice =
    params.product.price && params.product.price !== "See product page"
      ? ` · ${params.product.price}`
      : "";

  // Natural speaking pace (~18-24 spoken words for a 9s ad, zero fabricated personal testimonials)
  let acts: StoryboardAct[];
  if (params.style === "studio") {
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Tabletop macro reveal of ${params.product.title} on brushed limestone under soft studio key light, subtle rim reflections across its silhouette.`,
        audioScript: `Meet ${shortTitle} by ${params.product.brand}.`,
        cameraDirection: "Slow 12-degree slider arc into hero macro",
        onScreenText: shortTitle,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Tight tactile product sequence highlighting ${point1Full}, cutting smoothly to hands demonstrating ${point2Full}.`,
        audioScript: `${shortPoint1}, paired with ${lowerFirstIfSafe(shortPoint2)}.`,
        cameraDirection: "Controlled macro dolly-in with shallow depth of field",
        onScreenText: compactPhrase(point1Full, 7),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Centered minimalist hero packshot of ${params.product.title} with clean shadows and negative space for brand mark.`,
        audioScript: `Explore ${params.product.brand}${priceTag}.`,
        cameraDirection: "Locked studio hero lock-off with subtle light bloom",
        onScreenText: `${params.product.brand}${overlayPrice}`,
      },
    ];
  } else if (params.style === "contrast") {
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Busy desk or commute friction moment in cool desaturated light before a snappy whip-pan reveal.`,
        audioScript: `Tired of cluttered, bulky everyday gear?`,
        cameraDirection: "Handheld quick zoom into crisp whip-pan cut",
        onScreenText: `Skip the bulky gear`,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Bright daylight cut as ${params.product.title} snaps cleanly into frame, demonstrating ${point1Full} and ${point2Full}.`,
        audioScript: `${shortTitle} brings ${lowerFirstIfSafe(shortPoint1)} and ${lowerFirstIfSafe(shortPoint2)}.`,
        cameraDirection: "Snappy match-cut reveal tracking hands in motion",
        onScreenText: compactPhrase(point1Full, 7),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Clean hero frame of ${params.product.title} in warm natural light with uncluttered composition.`,
        audioScript: `Shop ${params.product.brand}${priceTag}.`,
        cameraDirection: "Gentle push-in to clean end frame",
        onScreenText: `${params.product.brand}${overlayPrice}`,
      },
    ];
  } else {
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Window-lit desk setup: presenter holds ${params.product.title} up toward camera with clean natural smartphone framing.`,
        audioScript: `Quick look at ${shortTitle} from ${params.product.brand}.`,
        cameraDirection: "Eye-level handheld framing with subtle lean-in",
        onScreenText: `${params.product.brand} · ${shortTitle}`,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Over-the-shoulder and close-up POV showing ${params.product.title} in action: ${point1Full}. Quick beat highlighting ${point2Full}.`,
        audioScript: `${shortPoint1}, plus ${lowerFirstIfSafe(shortPoint2)}.`,
        cameraDirection: "Dynamic POV cut to crisp close-up product demo",
        onScreenText: compactPhrase(point1Full, 7),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Presenter sets ${params.product.title} in crisp foreground focus as soft daylight catches the finish.`,
        audioScript: `See details${priceTag} below.`,
        cameraDirection: "Rack focus to hero product in foreground",
        onScreenText: `${shortTitle}${overlayPrice}`,
      },
    ];
  }

  return rebuildStoryboard(
    {
      productUrl: params.product.url,
      productTitle: params.product.title,
      brand: params.product.brand,
      style: params.style,
      aspectRatio: params.aspectRatio,
      model: params.model,
      resolution,
      totalDurationSec,
      generateAudio: true,
      acts,
      combinedVideoPrompt: "",
      audioDirection: "",
      scriptModel: params.scriptModel ?? "deepseek-v4.1-flash",
      sourceMode: params.sourceMode,
    },
    acts,
    params.product.brand,
  );
}

export function buildStoryboardLlmMessages(params: {
  product: ProductBrief;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  totalDurationSec: number;
  model?: VideoModelId;
}): Array<{ role: "system" | "user"; content: string }> {
  const styleOption = getAdStyleOption(params.style);
  const [d1, d2, d3] = splitActDurations(params.totalDurationSec, params.model);
  const totalWordsBudget = Math.round((d1 + d2 + d3) * 2.4);

  return [
    {
      role: "system",
      content: [
        "You are a senior performance creative director writing 3-act direct-response video ad storyboards for native-audio AI video models.",
        "Return STRICT valid JSON only (no markdown fences, no commentary) with this exact shape:",
        '{"acts":[{"actNumber":1,"label":"Hook","durationSec":3,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."},{"actNumber":2,"label":"Proof","durationSec":4,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."},{"actNumber":3,"label":"CTA","durationSec":2,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."}]}',
        `Rules: Keep total spoken words across all 3 acts around ${totalWordsBudget} words (~2.2-2.5 words/sec) so dialogue sounds natural. Never fabricate personal testimonials or claims outside the product brief.`,
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify(
        {
          product: {
            title: params.product.title,
            brand: params.product.brand,
            price: params.product.price,
            category: params.product.category,
            summary: params.product.summary,
            sellingPoints: params.product.sellingPoints,
            targetAudience: params.product.targetAudience,
          },
          creativeSpec: {
            style: styleOption.name,
            styleGuidance: styleOption.subtitle,
            audioTone: styleOption.audioTone,
            aspectRatio: params.aspectRatio,
            targetActDurationsSec: [d1, d2, d3],
          },
        },
        null,
        2,
      ),
    },
  ];
}

export function parseLlmStoryboardResponse(params: {
  rawText: string;
  product: ProductBrief;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  model: VideoModelId;
  resolution?: VideoResolution;
  totalDurationSec: number;
  scriptModel: string;
}): Storyboard {
  const fallback = buildHeuristicStoryboard({
    product: params.product,
    style: params.style,
    aspectRatio: params.aspectRatio,
    model: params.model,
    resolution: params.resolution,
    totalDurationSec: params.totalDurationSec,
    sourceMode: "demo",
    scriptModel: params.scriptModel,
  });

  const stripped = params.rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: { acts?: Array<Partial<StoryboardAct>> } | null = null;
  try {
    parsed = JSON.parse(stripped) as { acts?: Array<Partial<StoryboardAct>> };
  } catch {
    const jsonMatch = stripped.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      try {
        parsed = JSON.parse(jsonMatch[0]) as { acts?: Array<Partial<StoryboardAct>> };
      } catch {
        return fallback;
      }
    }
  }

  if (!parsed?.acts || !Array.isArray(parsed.acts) || parsed.acts.length < 3) {
    return fallback;
  }

  const labels: Array<"Hook" | "Proof" | "CTA"> = ["Hook", "Proof", "CTA"];
  const rawActs: StoryboardAct[] = [0, 1, 2].map((index) => {
    const candidate = parsed?.acts?.[index];
    const base = fallback.acts[index];
    const duration =
      typeof candidate?.durationSec === "number" &&
      Number.isSafeInteger(candidate.durationSec) &&
      candidate.durationSec >= 2 &&
      candidate.durationSec <= 10
        ? candidate.durationSec
        : base.durationSec;

    return {
      id: `act-${index + 1}`,
      actNumber: (index + 1) as 1 | 2 | 3,
      label: labels[index],
      durationSec: duration,
      visualPrompt:
        typeof candidate?.visualPrompt === "string" && candidate.visualPrompt.trim().length > 8
          ? candidate.visualPrompt.trim()
          : base.visualPrompt,
      audioScript:
        typeof candidate?.audioScript === "string" && candidate.audioScript.trim().length > 4
          ? candidate.audioScript.trim()
          : base.audioScript,
      cameraDirection:
        typeof candidate?.cameraDirection === "string" &&
        candidate.cameraDirection.trim().length > 4
          ? candidate.cameraDirection.trim()
          : base.cameraDirection,
      onScreenText:
        typeof candidate?.onScreenText === "string" && candidate.onScreenText.trim().length > 2
          ? candidate.onScreenText.trim()
          : base.onScreenText,
    };
  });

  const { acts } = normalizeActsToModelDuration(rawActs, params.model);
  return rebuildStoryboard({ ...fallback, sourceMode: "live" }, acts, params.product.brand);
}
