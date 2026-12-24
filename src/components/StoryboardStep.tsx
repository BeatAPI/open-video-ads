"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  DollarSign,
  ExternalLink,
  Film,
  Loader2,
  Mic,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Volume2,
} from "lucide-react";
import { AD_STYLES, BEATAPI_LINKS, VIDEO_MODELS, getVideoModelOption } from "@/lib/catalog";
import { updateStoryboardAct } from "@/lib/storyboard";
import type {
  AdStyleId,
  AppMode,
  AspectRatio,
  CostEstimate,
  ProductBrief,
  Storyboard,
  StoryboardAct,
  VideoModelId,
  VideoResolution,
} from "@/lib/types";

interface StoryboardStepProps {
  mode: AppMode;
  product: ProductBrief;
  style: AdStyleId;
  aspectRatio: AspectRatio;
  model: VideoModelId;
  resolution: VideoResolution;
  durationSec: number;
  storyboard: Storyboard | null;
  estimate: CostEstimate | null;
  pricingStatus: "idle" | "loading" | "ready" | "error";
  pricingError: string | null;
  canSubmitRender: boolean;
  generatingScript: boolean;
  submittingRender: boolean;
  error: string | null;
  onChangeStyle: (style: AdStyleId) => void;
  onChangeAspect: (aspect: AspectRatio) => void;
  onChangeModel: (model: VideoModelId) => void;
  onChangeResolution: (res: VideoResolution) => void;
  onChangeDuration: (sec: number) => void;
  onRetryPricing: () => void;
  onRegenerateStoryboard: () => void;
  onUpdateStoryboard: (next: Storyboard) => void;
  onBack: () => void;
  onSubmitRender: () => void;
}

export function StoryboardStep({
  mode,
  product,
  style,
  aspectRatio,
  model,
  resolution,
  durationSec,
  storyboard,
  estimate,
  pricingStatus,
  pricingError,
  canSubmitRender,
  generatingScript,
  submittingRender,
  error,
  onChangeStyle,
  onChangeAspect,
  onChangeModel,
  onChangeResolution,
  onChangeDuration,
  onRetryPricing,
  onRegenerateStoryboard,
  onUpdateStoryboard,
  onBack,
  onSubmitRender,
}: StoryboardStepProps) {
  const selectedModelOption = getVideoModelOption(model);

  const handleActEdit = (
    actIndex: number,
    patch: Partial<StoryboardAct>,
  ) => {
    if (!storyboard) return;
    const next = updateStoryboardAct(storyboard, actIndex, patch, product.brand);
    onUpdateStoryboard(next);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Controls + 3-Act Editable Storyboard */}
      <div className="space-y-6 lg:col-span-8">
        {/* Creative & Model Configuration */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-[#111827]">
                Creative Direction & Model
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Pick a template, frame ratio, and native-audio video model. Costs update live.
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#FAFAFA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Edit Product
            </button>
          </div>

          {/* Template Picker */}
          <div className="mt-5">
            <label className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
              Ad Template
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {AD_STYLES.map((item) => {
                const active = style === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeStyle(item.id)}
                    className={[
                      "rounded-xl border p-3.5 text-left transition",
                      active
                        ? "border-[#111827] bg-[#FAFAFA] shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
                        : "border-[#E5E7EB] bg-white hover:border-[#D1D5DB]",
                    ].join(" ")}
                  >
                    <div className="text-sm font-semibold text-[#111827]">
                      {item.name}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#6B7280]">
                      {item.subtitle}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Aspect Ratio, Resolution & Duration */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
                Aspect Ratio
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(["9:16", "16:9"] as AspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onChangeAspect(ratio)}
                    className={[
                      "rounded-xl border px-3 py-2 text-center text-xs font-semibold tabular-nums transition",
                      aspectRatio === ratio
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#374151] hover:border-[#D1D5DB]",
                    ].join(" ")}
                  >
                    {ratio}
                    <span className="block text-[10px] font-normal opacity-80">
                      {ratio === "9:16" ? "Reels / TikTok" : "YouTube / Web"}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
                Resolution
              </label>
              <div className="mt-2 flex gap-2">
                {selectedModelOption.supportedResolutions.map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => onChangeResolution(res)}
                    className={[
                      "flex-1 rounded-xl border px-3 py-2.5 text-center font-mono text-xs font-semibold uppercase transition",
                      resolution === res
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#374151] hover:border-[#D1D5DB]",
                    ].join(" ")}
                  >
                    {res}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
                  Duration
                </label>
                <span className="font-mono text-xs font-semibold text-[#111827] tabular-nums">
                  {durationSec}s
                </span>
              </div>
              <input
                type="range"
                min={6}
                max={15}
                step={1}
                value={durationSec}
                onChange={(e) => onChangeDuration(Number(e.target.value))}
                className="mt-4 w-full accent-[#111827]"
              />
              <div className="mt-1 flex justify-between font-mono text-[10px] text-[#9CA3AF] tabular-nums">
                <span>6s</span>
                <span>9s</span>
                <span>15s</span>
              </div>
            </div>
          </div>

          {/* Native-Audio Model Selector */}
          <div className="mt-5">
            <label className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
              Native-Audio Video Model (BeatAPI /v1/videos/tasks)
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {VIDEO_MODELS.map((item) => {
                const active = model === item.id;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onChangeModel(item.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onChangeModel(item.id);
                      }
                    }}
                    className={[
                      "cursor-pointer rounded-xl border p-3.5 transition",
                      active
                        ? "border-[#111827] bg-[#FAFAFA] shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
                        : "border-[#E5E7EB] bg-white hover:border-[#D1D5DB]",
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#111827]">
                        {item.name}
                      </span>
                      <span
                        className={[
                          "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                          item.id === "muse-video-2"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-[#F3F4F6] text-[#4B5563]",
                        ].join(" ")}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
                      {item.tagline}
                    </p>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#6B7280]">
                      <span className="inline-flex items-center gap-1">
                        <Volume2 className="h-3 w-3 text-emerald-600" />
                        Native Audio
                      </span>
                      <a
                        href={item.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-0.5 font-medium text-[#374151] hover:text-[#111827]"
                      >
                        Spec
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Editable 3-Act Storyboard */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold tracking-tight text-[#111827]">
                3-Act Storyboard & Native Voiceover
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                Every field is editable before rendering. Changes update the final video & audio prompts immediately.
              </p>
            </div>
            <button
              type="button"
              disabled={generatingScript}
              onClick={onRegenerateStoryboard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition hover:bg-[#FAFAFA] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${generatingScript ? "animate-spin" : ""}`}
              />
              Regenerate Script
            </button>
          </div>

          {generatingScript && !storyboard ? (
            <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#E5E7EB] py-12 text-sm text-[#6B7280]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Drafting 3-act direct-response storyboard...
            </div>
          ) : storyboard ? (
            <div className="mt-5 space-y-4">
              {storyboard.acts.map((act, index) => (
                <div
                  key={act.id}
                  className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-[#111827] px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                        ACT 0{act.actNumber}
                      </span>
                      <span className="text-sm font-semibold text-[#111827]">
                        {act.label}
                      </span>
                    </div>
                    <span className="rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 font-mono text-xs text-[#4B5563] tabular-nums">
                      {act.durationSec}s
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label className="flex items-center gap-1 text-[11px] font-medium text-[#6B7280]">
                        <Film className="h-3 w-3" />
                        Visual Direction
                      </label>
                      <textarea
                        rows={3}
                        value={act.visualPrompt}
                        onChange={(e) =>
                          handleActEdit(index, { visualPrompt: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white p-2.5 text-xs leading-relaxed text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-[11px] font-medium text-[#6B7280]">
                        <Mic className="h-3 w-3" />
                        Native Spoken Audio / Voiceover
                      </label>
                      <textarea
                        rows={3}
                        value={act.audioScript}
                        onChange={(e) =>
                          handleActEdit(index, { audioScript: e.target.value })
                        }
                        className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white p-2.5 text-xs leading-relaxed text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="flex items-center gap-1 text-[11px] font-medium text-[#6B7280]">
                        <Camera className="h-3 w-3" />
                        Camera Movement
                      </label>
                      <input
                        type="text"
                        value={act.cameraDirection}
                        onChange={(e) =>
                          handleActEdit(index, { cameraDirection: e.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#374151] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-medium text-[#6B7280]">
                        On-Screen Caption Beat
                      </label>
                      <input
                        type="text"
                        value={act.onScreenText}
                        onChange={(e) =>
                          handleActEdit(index, { onScreenText: e.target.value })
                        }
                        className="mt-1 h-8 w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#374151] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>

      {/* Right Column: Live Transparent Cost Panel + Submit Render */}
      <aside className="lg:col-span-4">
        <div className="sticky top-6 space-y-4">
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[#111827]">
                <DollarSign className="h-4 w-4 text-emerald-600" />
                Pre-Render Cost Estimate
              </div>
              <span
                className={[
                  "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                  estimate?.source === "live"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-[#F3F4F6] text-[#4B5563]",
                ].join(" ")}
              >
                {estimate?.source === "live" ? "Live Pricing" : "Pricing Snapshot"}
              </span>
            </div>

            <div className="mt-4 flex items-baseline justify-between border-b border-[#F3F4F6] pb-4">
              <span className="text-xs text-[#6B7280]">Estimated run total</span>
              <span className="font-mono text-2xl font-semibold tracking-tight text-[#111827] tabular-nums">
                {pricingStatus === "loading"
                  ? "Updating..."
                  : pricingStatus === "error"
                    ? "Unavailable"
                    : estimate
                      ? `$${estimate.totalUsd.toFixed(4)}`
                      : "—"}
              </span>
            </div>

            {pricingStatus === "error" && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <div className="space-y-2">
                    <p className="leading-relaxed">
                      {pricingError ||
                        "Cost estimate is stale or failed to refresh. Retry pricing before submitting."}
                    </p>
                    <button
                      type="button"
                      onClick={onRetryPricing}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1F2937]"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry Pricing
                    </button>
                  </div>
                </div>
              </div>
            )}

            {pricingStatus !== "error" && (
              <div className="mt-4 space-y-3">
                {estimate?.breakdown.map((line) => (
                  <div key={line.step} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#111827]">
                        {line.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#6B7280]">
                        {line.unitDetail}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-medium text-[#111827] tabular-nums">
                      ${line.estimatedUsd.toFixed(4)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 rounded-xl border border-[#F3F4F6] bg-[#FAFAFA] p-3 text-[11px] leading-relaxed text-[#6B7280]">
              <div className="flex items-center justify-between font-medium text-[#374151]">
                <span>Checked: {estimate?.checkedAt ?? "—"}</span>
                <a
                  href={BEATAPI_LINKS.pricing}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-[#111827]"
                >
                  beatapi.io/pricing
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
              <p className="mt-1">
                {estimate?.disclaimer ??
                  "Fetched directly from https://api.beatapi.io/v1/pricing. Failed tasks are automatically refunded."}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={
                !storyboard ||
                submittingRender ||
                generatingScript ||
                pricingStatus !== "ready" ||
                !estimate ||
                !canSubmitRender
              }
              onClick={onSubmitRender}
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#111827] px-4 text-sm font-medium text-white transition hover:bg-[#1F2937] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submittingRender ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting Render Task...
                </>
              ) : pricingStatus === "loading" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Syncing Live Pricing...
                </>
              ) : pricingStatus === "error" ? (
                <>Retry Pricing Before Rendering</>
              ) : mode === "live" ? (
                <>
                  <Sparkles className="h-4 w-4" />
                  Render Video Ad
                  {estimate ? ` (~$${estimate.totalUsd.toFixed(3)})` : ""}
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Run Interactive Demo Render ($0.00)
                </>
              )}
            </button>

            <div className="mt-2.5 flex items-center justify-center gap-1.5 text-[11px] text-[#6B7280]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Idempotency-Key protected against accidental double charges
            </div>
          </section>

          {/* 3-in-1 Advantage Card */}
          <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
            <div className="text-xs font-semibold tracking-wide text-[#111827] uppercase">
              Why 1 BeatAPI Key
            </div>
            <ul className="mt-3 space-y-2 text-xs text-[#4B5563]">
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                <span>
                  <strong className="text-[#111827]">Web Read</strong> — replaces separate scraping API subscriptions.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                <span>
                  <strong className="text-[#111827]">OpenAI-compatible LLM</strong> — generates structured 3-act direct-response scripts.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                <span>
                  <strong className="text-[#111827]">Native-Audio Video</strong> — renders visuals + voiceover in one call via Muse Video 2 or Seedance 2.6.
                </span>
              </li>
            </ul>
          </section>
        </div>
      </aside>
    </div>
  );
}
