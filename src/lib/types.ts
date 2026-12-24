export type AppMode = "live" | "demo";

export type AdStyleId = "ugc" | "studio" | "contrast";

export type AspectRatio = "9:16" | "16:9";

export type VideoModelId = "muse-video-2" | "seedance-2.6-flash" | "seedance-2.6";

export type VideoResolution = "720p" | "1080p";

export interface ProductImage {
  url: string;
  alt: string;
  isLocalSample?: boolean;
}

export interface ProductBrief {
  url: string;
  title: string;
  brand: string;
  price: string;
  category: string;
  summary: string;
  sellingPoints: string[];
  targetAudience: string;
  images: ProductImage[];
  selectedImage: string | null;
  sourceMode: AppMode;
  fetchedAt: string;
  sampleId?: string;
}

export interface StoryboardAct {
  id: string;
  actNumber: 1 | 2 | 3;
  label: "Hook" | "Proof" | "CTA";
  durationSec: number;
  visualPrompt: string;
  audioScript: string;
  cameraDirection: string;
  onScreenText: string;
}

export interface Storyboard {
  productUrl: string;
  productTitle: string;
  brand?: string;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  model: VideoModelId;
  resolution: VideoResolution;
  totalDurationSec: number;
  generateAudio: boolean;
  acts: StoryboardAct[];
  combinedVideoPrompt: string;
  audioDirection: string;
  scriptModel: string;
  sourceMode: AppMode;
}

export interface CostLineItem {
  step: "extract" | "storyboard" | "render";
  label: string;
  unitDetail: string;
  estimatedUsd: number;
  source: "live_pricing" | "docs_reference" | "fallback_snapshot";
}

export interface CostEstimate {
  totalUsd: number;
  currency: "USD";
  checkedAt: string;
  source: "live" | "fallback";
  pricingUrl: string;
  breakdown: CostLineItem[];
  disclaimer: string;
}

export type RenderTaskStatus =
  | "queued"
  | "processing"
  | "succeeded"
  | "failed";

export interface RenderTaskState {
  taskId: string;
  status: RenderTaskStatus;
  mode: AppMode;
  model: VideoModelId;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  durationSec: number;
  progressPct: number;
  pollAfterSeconds: number;
  typicalSeconds?: {
    p50: number;
    p90: number;
  };
  videoUrl: string | null;
  actualChargedUsd: number | null;
  reservedUsd: number | null;
  refundedUsd: number | null;
  requestId: string | null;
  idempotencyKey: string;
  replayed: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  storyboardSnapshot?: Storyboard;
  productSnapshot?: ProductBrief;
}

export interface VideoModelOption {
  id: VideoModelId;
  name: string;
  tagline: string;
  badge: string;
  docsUrl: string;
  defaultResolution: VideoResolution;
  supportedResolutions: VideoResolution[];
  supportsAudioPrompt: boolean;
  minDurationSec: number;
  maxDurationSec: number;
  pricingSpecByResolution: Partial<Record<VideoResolution, string>>;
}

export interface AdStyleOption {
  id: AdStyleId;
  name: string;
  subtitle: string;
  pacingHint: string;
  audioTone: string;
}
