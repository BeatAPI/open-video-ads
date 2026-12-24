import type { AdStyleOption, ProductBrief, VideoModelOption } from "./types";

export const BEATAPI_LINKS = {
  home: "https://beatapi.io",
  docs: "https://beatapi.io/docs",
  apiKeys: "https://beatapi.io/dashboard/apikeys",
  skillMd: "https://beatapi.io/SKILL.md",
  pricing: "https://beatapi.io/pricing",
  pricingApi: "https://api.beatapi.io/v1/pricing",
  museVideo2: "https://beatapi.io/muse-video-2-api",
  seedance26: "https://beatapi.io/seedance-2.6-api",
  nanoBanana3: "https://beatapi.io/nano-banana-3-api",
} as const;

export const VIDEO_MODELS: VideoModelOption[] = [
  {
    id: "muse-video-2",
    name: "Muse Video 2",
    tagline: "Ultra-low-cost native audio + dialogue video ads at 720p.",
    badge: "Best Value",
    docsUrl: BEATAPI_LINKS.museVideo2,
    defaultResolution: "720p",
    supportedResolutions: ["720p"],
    supportsAudioPrompt: true,
    minDurationSec: 6,
    maxDurationSec: 15,
    pricingSpecByResolution: {
      "720p": "muse-video-2-720p",
    },
  },
  {
    id: "seedance-2.6-flash",
    name: "Seedance 2.6 Flash",
    tagline: "Fast commercial motion with native sound & product consistency.",
    badge: "Fast Cinema",
    docsUrl: BEATAPI_LINKS.seedance26,
    defaultResolution: "720p",
    supportedResolutions: ["720p", "1080p"],
    supportsAudioPrompt: false,
    minDurationSec: 6,
    maxDurationSec: 15,
    pricingSpecByResolution: {
      "720p": "seedance-2.6-flash-720p",
      "1080p": "seedance-2.6-flash-1080p",
    },
  },
  {
    id: "seedance-2.6",
    name: "Seedance 2.6",
    tagline: "Flagship commercial cinematography, studio lighting & native audio.",
    badge: "Flagship",
    docsUrl: BEATAPI_LINKS.seedance26,
    defaultResolution: "720p",
    supportedResolutions: ["720p", "1080p"],
    supportsAudioPrompt: false,
    minDurationSec: 6,
    maxDurationSec: 15,
    pricingSpecByResolution: {
      "720p": "seedance-2.6-720p",
      "1080p": "seedance-2.6-1080p",
    },
  },
];

export const AD_STYLES: AdStyleOption[] = [
  {
    id: "ugc",
    name: "UGC Creator Pitch",
    subtitle: "Handheld creator framing, conversational hook, social-native pacing.",
    pacingHint: "Snappy 3-beat creator cut with direct eye-line delivery",
    audioTone: "Warm, natural creator voiceover with crisp room presence",
  },
  {
    id: "studio",
    name: "Studio Product Macro",
    subtitle: "Clean tabletop lighting, tactile close-ups, luxury hardware feel.",
    pacingHint: "Controlled dolly push-ins and sharp specular highlights",
    audioTone: "Minimalist foley clicks, tactile ambient swell, calm narrator",
  },
  {
    id: "contrast",
    name: "Pain-to-Relief Contrast",
    subtitle: "Opens with an everyday friction moment, then snaps to the fix.",
    pacingHint: "High-retention before/after reveal with rhythmic transition",
    audioTone: "Sharp contrast sound-design cue into confident product voiceover",
  },
];

export const SAMPLE_PRODUCTS: ProductBrief[] = [
  {
    sampleId: "aether-anc",
    url: "https://aether-audio.example.com/products/studio-pro-anc",
    title: "Aether Studio Pro ANC Headphones",
    brand: "Aether Audio",
    price: "$249",
    category: "Consumer Audio",
    summary:
      "48dB adaptive hybrid noise-cancelling over-ear headphones with 60-hour battery life, machined aluminum hinges, and multi-device Bluetooth 5.4.",
    sellingPoints: [
      "48dB adaptive hybrid ANC tunes out cabin and cafe chatter in 0.2s",
      "60-hour battery with 5-minute USB-C fast charge for 4 hours of playback",
      "238g featherweight memory-foam cups built for 10-hour deep work",
      "Lossless USB-C DAC mode for studio editing and calls",
    ],
    targetAudience: "Remote builders, frequent flyers, and focus-driven creatives",
    images: [
      {
        url: "/samples/aether-anc-headphones.svg",
        alt: "Aether Studio Pro ANC Headphones studio front angle",
        isLocalSample: true,
      },
    ],
    selectedImage: "/samples/aether-anc-headphones.svg",
    sourceMode: "demo",
    fetchedAt: "2026-12-24T00:00:00.000Z",
  },
  {
    sampleId: "nomad-espresso",
    url: "https://nomad-barista.example.com/products/pocket-espresso-20bar",
    title: "Nomad Barista 20-Bar Portable Espresso",
    brand: "Nomad Barista",
    price: "$129",
    category: "Travel & Coffee Gear",
    summary:
      "Self-heating 20-bar travel espresso maker that brews rich crema from cold water in 3 minutes via USB-C rechargeable battery.",
    sellingPoints: [
      "True 20-bar extraction delivers golden cafe-grade crema anywhere",
      "Self-heats cold water to 92°C in 180 seconds — no kettle needed",
      "Works with both ground coffee and standard Nespresso pods",
      "Weighs 620g and fits inside any backpack bottle pocket",
    ],
    targetAudience: "Road-trippers, founders on the move, and specialty coffee fans",
    images: [
      {
        url: "/samples/nomad-espresso.svg",
        alt: "Nomad Barista 20-Bar Portable Espresso pulling a shot",
        isLocalSample: true,
      },
    ],
    selectedImage: "/samples/nomad-espresso.svg",
    sourceMode: "demo",
    fetchedAt: "2026-12-24T00:00:00.000Z",
  },
  {
    sampleId: "kuro-flask",
    url: "https://kuro-craft.example.com/products/ti-01-titanium-flask",
    title: "Kuro Ti-01 Ultralight Titanium Flask",
    brand: "Kuro Craft",
    price: "$78",
    category: "Everyday Carry",
    summary:
      "Double-wall Grade-1 Japanese titanium thermal bottle that keeps coffee hot for 12 hours with zero metallic aftertaste.",
    sellingPoints: [
      "100% Grade-1 titanium interior leaves zero metallic taste in coffee or tea",
      "45% lighter than comparable stainless steel insulated flasks",
      "Double-wall vacuum seal holds heat 12h and ice 24h",
      "Precision knurled leakproof cap opens smoothly with one hand",
    ],
    targetAudience: "Minimalist commuters, outdoor hikers, and design-minded drinkers",
    images: [
      {
        url: "/samples/kuro-titanium-flask.svg",
        alt: "Kuro Ti-01 Ultralight Titanium Flask brushed finish",
        isLocalSample: true,
      },
    ],
    selectedImage: "/samples/kuro-titanium-flask.svg",
    sourceMode: "demo",
    fetchedAt: "2026-12-24T00:00:00.000Z",
  },
];

export function getVideoModelOption(modelId: string): VideoModelOption {
  return (
    VIDEO_MODELS.find((m) => m.id === modelId) ?? VIDEO_MODELS[0]
  );
}

/**
 * Single source of truth for clamping video duration across storyboard parsing,
 * act editing, pricing estimation, and BeatAPI task submission.
 */
export function normalizeDurationForModel(
  modelId: string,
  rawSeconds: number,
): number {
  const opt = getVideoModelOption(modelId);
  const rounded = Number.isFinite(rawSeconds) ? Math.round(rawSeconds) : 9;
  return Math.max(opt.minDurationSec, Math.min(opt.maxDurationSec, rounded));
}

export function getAdStyleOption(styleId: string): AdStyleOption {
  return AD_STYLES.find((s) => s.id === styleId) ?? AD_STYLES[0];
}

export function findSampleByUrl(url: string): ProductBrief | undefined {
  const normalized = url.trim().replace(/\/+$/, "").toLowerCase();
  return SAMPLE_PRODUCTS.find(
    (item) => item.url.replace(/\/+$/, "").toLowerCase() === normalized,
  );
}
