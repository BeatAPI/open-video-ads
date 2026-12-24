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
  if (diff !== 0) {
    return [act1, Math.max(2, act2 - diff), act3];
  }
  return [act1, act2, act3];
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
    return {
      acts: acts.map((a) => ({ ...a })),
      totalDurationSec: target,
    };
  }
  const [d1, d2, d3] = splitActDurations(target, modelId);
  const split: [number, number, number] = [d1, d2, d3];
  const normalizedActs = [0, 1, 2].map((idx) => ({
    ...acts[idx],
    durationSec: split[idx],
  }));
  return {
    acts: normalizedActs,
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

export function syncStoryboardDuration(
  storyboard: Storyboard,
  nextTotalDurationSec: number,
  brand?: string,
): Storyboard {
  const targetTotal = normalizeDurationForModel(storyboard.model, nextTotalDurationSec);
  const currentIsValidThreeActs =
    storyboard.acts.length === REQUIRED_ACT_COUNT &&
    storyboard.acts.every(
      (act) => Number.isSafeInteger(act.durationSec) && act.durationSec >= 2,
    );
  const currentSum = currentIsValidThreeActs
    ? storyboard.acts.reduce((sum, act) => sum + act.durationSec, 0)
    : -1;

  // Preserve the user's validated 3-act split (e.g. 2/2/5 = 9s) when total duration is unchanged
  const nextActs =
    currentIsValidThreeActs && currentSum === targetTotal
      ? storyboard.acts.map((act) => ({ ...act }))
      : (() => {
          const [d1, d2, d3] = splitActDurations(targetTotal, storyboard.model);
          const durations: [number, number, number] = [d1, d2, d3];
          return storyboard.acts.map((act, idx) => ({
            ...act,
            durationSec: durations[idx] ?? act.durationSec,
          }));
        })();

  const totalDurationSec = nextActs.reduce((sum, a) => sum + a.durationSec, 0);
  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: storyboard.productTitle,
    brand: brand || storyboard.productTitle.split(" ")[0] || "Brand",
    style: storyboard.style,
    aspectRatio: storyboard.aspectRatio,
    acts: nextActs,
  });

  return {
    ...storyboard,
    totalDurationSec,
    acts: nextActs,
    combinedVideoPrompt,
    audioDirection,
  };
}

export function syncStoryboardAspectRatio(
  storyboard: Storyboard,
  nextAspectRatio: AspectRatio,
  brand?: string,
): Storyboard {
  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: storyboard.productTitle,
    brand: brand || storyboard.productTitle.split(" ")[0] || "Brand",
    style: storyboard.style,
    aspectRatio: nextAspectRatio,
    acts: storyboard.acts,
  });

  return {
    ...storyboard,
    aspectRatio: nextAspectRatio,
    combinedVideoPrompt,
    audioDirection,
  };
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

  const { acts: normalizedActs, totalDurationSec } = normalizeActsToModelDuration(
    patchedActs,
    storyboard.model,
  );
  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: storyboard.productTitle,
    brand: brand || storyboard.productTitle.split(" ")[0] || "Brand",
    style: storyboard.style,
    aspectRatio: storyboard.aspectRatio,
    acts: normalizedActs,
  });

  return {
    ...storyboard,
    acts: normalizedActs,
    totalDurationSec,
    combinedVideoPrompt,
    audioDirection,
  };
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

  const point1 =
    params.product.sellingPoints[0] ?? `${params.product.title} delivers instant performance`;
  const point2 =
    params.product.sellingPoints[1] ?? `Built by ${params.product.brand} for daily reliability`;
  const priceTag =
    params.product.price && params.product.price !== "See product page"
      ? ` — ${params.product.price}`
      : "";

  let acts: StoryboardAct[];

  if (params.style === "studio") {
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Crisp tabletop macro reveal of ${params.product.title} resting on brushed warm limestone under soft studio key light, subtle rim reflections sweeping across its silhouette.`,
        audioScript: `Meet ${params.product.title}. Precision built for every hour of your day.`,
        cameraDirection: "Slow 12-degree slider arc into hero macro",
        onScreenText: `${params.product.title}`,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Tight tactile detail sequence showcasing core engineering: ${point1}. Smooth cut to real-world hands demonstrating effortless interaction and ${point2}.`,
        audioScript: `${point1}. Plus, ${point2.charAt(0).toLowerCase()}${point2.slice(1)}.`,
        cameraDirection: "Controlled macro dolly-in with shallow depth of field",
        onScreenText: point1.slice(0, 48),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Centered minimalist hero packshot of ${params.product.title} with clean soft shadows and uncluttered negative space for pricing and brand mark.`,
        audioScript: `Upgrade with ${params.product.brand}${priceTag}. Link below.`,
        cameraDirection: "Locked studio hero lock-off with subtle light bloom",
        onScreenText: `${params.product.brand}${priceTag} · Shop Now`,
      },
    ];
  } else if (params.style === "contrast") {
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Relatable high-friction moment in a busy workspace or commute: cluttered gear and frustrating compromises, cool desaturated tone before a whip-pan transition.`,
        audioScript: `Still putting up with bulky, overpriced gear that lets you down mid-day?`,
        cameraDirection: "Handheld quick zoom into crisp whip-pan cut",
        onScreenText: `Stop settling for clunky gear`,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Bright, crisp daylight reveal as ${params.product.title} snaps cleanly into frame. Clear visual demonstration of ${point1} and ${point2}.`,
        audioScript: `Switch to ${params.product.title}. ${point1}, without the usual tradeoff.`,
        cameraDirection: "Snappy match-cut reveal tracking hands in motion",
        onScreenText: point1.slice(0, 48),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Clean hero frame of ${params.product.title} ready on desk or in hand, warm natural light and confident brand finish.`,
        audioScript: `Try ${params.product.title} today${priceTag}.`,
        cameraDirection: "Gentle push-in to clean end frame",
        onScreenText: `Switch to ${params.product.brand}${priceTag}`,
      },
    ];
  } else {
    // ugc
    acts = [
      {
        id: "act-1",
        actNumber: 1,
        label: "Hook",
        durationSec: d1,
        visualPrompt: `Natural window-lit creator desk setup: person holds ${params.product.title} up toward camera with genuine excitement, crisp smartphone aesthetic and clean background.`,
        audioScript: `Okay, I actually replaced my old setup with ${params.product.title} — here is why.`,
        cameraDirection: "Eye-level handheld creator framing with subtle lean-in",
        onScreenText: `Why I switched to ${params.product.brand}`,
      },
      {
        id: "act-2",
        actNumber: 2,
        label: "Proof",
        durationSec: d2,
        visualPrompt: `Over-the-shoulder and close-up POV showing ${params.product.title} in real action: ${point1}. Quick B-roll beat highlighting ${point2}.`,
        audioScript: `First, ${point1.charAt(0).toLowerCase()}${point1.slice(1)}. And honestly, ${point2.charAt(0).toLowerCase()}${point2.slice(1)}.`,
        cameraDirection: "Dynamic POV cut to crisp close-up product demo",
        onScreenText: point1.slice(0, 48),
      },
      {
        id: "act-3",
        actNumber: 3,
        label: "CTA",
        durationSec: d3,
        visualPrompt: `Creator sets ${params.product.title} cleanly in foreground focus, smiling naturally as light catches the product finish.`,
        audioScript: `If you want an easy daily upgrade${priceTag}, check out ${params.product.brand}.`,
        cameraDirection: "Rack focus from creator to hero product in foreground",
        onScreenText: `${params.product.title}${priceTag}`,
      },
    ];
  }

  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: params.product.title,
    brand: params.product.brand,
    style: params.style,
    aspectRatio: params.aspectRatio,
    acts,
  });

  return {
    productUrl: params.product.url,
    productTitle: params.product.title,
    style: params.style,
    aspectRatio: params.aspectRatio,
    model: params.model,
    resolution,
    totalDurationSec,
    generateAudio: true,
    acts,
    combinedVideoPrompt,
    audioDirection,
    scriptModel: params.scriptModel ?? "deepseek-v4.1-flash",
    sourceMode: params.sourceMode,
  };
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

  return [
    {
      role: "system",
      content: [
        "You are a senior performance creative director writing 3-act direct-response video ad storyboards for native-audio AI video models.",
        "Return STRICT valid JSON only (no markdown fences, no commentary) with this exact shape:",
        '{"acts":[{"actNumber":1,"label":"Hook","durationSec":3,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."},{"actNumber":2,"label":"Proof","durationSec":4,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."},{"actNumber":3,"label":"CTA","durationSec":2,"visualPrompt":"...","audioScript":"...","cameraDirection":"...","onScreenText":"..."}]}',
        "Rules: Keep spoken audioScript concise so it fits naturally inside each act's seconds. Keep visualPrompt concrete, physical, and filmable without text artifacts. Never invent claims outside the provided product brief.",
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
    sourceMode: "live",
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
      Number.isFinite(candidate.durationSec) &&
      candidate.durationSec >= 2 &&
      candidate.durationSec <= 10
        ? Math.round(candidate.durationSec)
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

  // Enforce the exact model duration bounds so parsed acts, pricing, and video payload never diverge
  const { acts, totalDurationSec } = normalizeActsToModelDuration(rawActs, params.model);
  const { combinedVideoPrompt, audioDirection } = composeVideoPromptFromActs({
    productTitle: params.product.title,
    brand: params.product.brand,
    style: params.style,
    aspectRatio: params.aspectRatio,
    acts,
  });

  return {
    ...fallback,
    totalDurationSec,
    acts,
    combinedVideoPrompt,
    audioDirection,
    sourceMode: "live",
  };
}
