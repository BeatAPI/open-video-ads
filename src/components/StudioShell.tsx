"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clapperboard, ExternalLink, KeyRound, Sparkles } from "lucide-react";
import { BEATAPI_LINKS, getVideoModelOption } from "@/lib/catalog";
import {
  computePollBackoffMs,
  isRetryablePollStatus,
  MAX_TRANSIENT_POLL_ERRORS,
} from "@/lib/polling";
import { syncStoryboardDuration } from "@/lib/storyboard";
import type {
  AdStyleId,
  AppMode,
  AspectRatio,
  CostEstimate,
  ProductBrief,
  RenderTaskState,
  Storyboard,
  VideoModelId,
  VideoResolution,
} from "@/lib/types";
import { ProductStep } from "./ProductStep";
import { RenderStep } from "./RenderStep";
import { StepIndicator } from "./StepIndicator";
import { StoryboardStep } from "./StoryboardStep";

interface StudioShellProps {
  initialMode: AppMode;
}

export function StudioShell({ initialMode }: StudioShellProps) {
  const [mode, setMode] = useState<AppMode>(initialMode);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<1 | 2 | 3>(1);

  // Step 1 state
  const [urlInput, setUrlInput] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductBrief | null>(null);

  // Step 2 state
  const [style, setStyle] = useState<AdStyleId>("ugc");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("9:16");
  const [model, setModel] = useState<VideoModelId>("muse-video-2");
  const [resolution, setResolution] = useState<VideoResolution>("720p");
  const [durationSec, setDurationSec] = useState<number>(9);
  const [storyboard, setStoryboard] = useState<Storyboard | null>(null);
  const [estimate, setEstimate] = useState<CostEstimate | null>(null);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [storyboardError, setStoryboardError] = useState<string | null>(null);

  // Step 3 state + resilient polling state
  const [submittingRender, setSubmittingRender] = useState(false);
  const [renderTask, setRenderTask] = useState<RenderTaskState | null>(null);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [pollErrorCount, setPollErrorCount] = useState(0);
  const [pollWarning, setPollWarning] = useState<string | null>(null);
  const [pollExhausted, setPollExhausted] = useState(false);

  // Idempotency token per storyboard revision to guard against double-click / double charge
  const renderKeyRef = useRef<string>("");

  const rotateRenderKey = () => {
    renderKeyRef.current = `ova_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  };

  const refreshPricing = useCallback(
    async (
      nextModel: VideoModelId,
      nextResolution: VideoResolution,
      nextDuration: number,
      isSample: boolean,
    ) => {
      try {
        const qs = new URLSearchParams({
          model: nextModel,
          resolution: nextResolution,
          duration: String(nextDuration),
          sample: String(isSample),
        });
        const res = await fetch(`/api/pricing?${qs.toString()}`);
        if (!res.ok) return;
        const data = (await res.json()) as { estimate?: CostEstimate };
        if (data.estimate) setEstimate(data.estimate);
      } catch {
        // Keep previous estimate if transient network error occurs
      }
    },
    [],
  );

  const generateStoryboard = useCallback(
    async (params: {
      product: ProductBrief;
      style: AdStyleId;
      aspectRatio: AspectRatio;
      model: VideoModelId;
      resolution: VideoResolution;
      durationSec: number;
    }) => {
      setGeneratingScript(true);
      setStoryboardError(null);
      try {
        const res = await fetch("/api/storyboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          storyboard?: Storyboard;
          estimate?: CostEstimate;
          mode?: AppMode;
          error?: string;
        };
        if (!res.ok || !data.storyboard) {
          throw new Error(data.error || "Failed to generate storyboard.");
        }
        setStoryboard(data.storyboard);
        setDurationSec(data.storyboard.totalDurationSec);
        setResolution(data.storyboard.resolution);
        if (data.estimate) setEstimate(data.estimate);
        if (data.mode) setMode(data.mode);
        rotateRenderKey();
      } catch (err) {
        setStoryboardError(
          err instanceof Error ? err.message : "Failed to generate storyboard.",
        );
      } finally {
        setGeneratingScript(false);
      }
    },
    [],
  );

  // Step 1 handler
  const handleExtract = async (targetUrl: string) => {
    setExtracting(true);
    setExtractError(null);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl }),
      });
      const data = (await res.json()) as {
        product?: ProductBrief;
        mode?: AppMode;
        error?: string;
      };
      if (!res.ok || !data.product) {
        throw new Error(data.error || "Unable to extract product from URL.");
      }
      setProduct(data.product);
      if (data.mode) setMode(data.mode);
      setStoryboard(null);
      setRenderTask(null);
      setMaxReachedStep((prev) => (prev < 2 ? 2 : prev));
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : "Extraction failed.");
    } finally {
      setExtracting(false);
    }
  };

  const handleGoToStoryboard = async () => {
    if (!product) return;
    setStep(2);
    setMaxReachedStep((prev) => (prev < 2 ? 2 : prev));
    if (!storyboard || storyboard.productUrl !== product.url) {
      await generateStoryboard({
        product,
        style,
        aspectRatio,
        model,
        resolution,
        durationSec,
      });
    } else {
      await refreshPricing(
        model,
        resolution,
        storyboard.totalDurationSec,
        Boolean(product.sampleId),
      );
    }
  };

  // Parameter change handlers in Step 2 — keep UI duration, acts sum, prompts, and pricing strictly synced
  const handleChangeStyle = (nextStyle: AdStyleId) => {
    setStyle(nextStyle);
    if (product) {
      void generateStoryboard({
        product,
        style: nextStyle,
        aspectRatio,
        model,
        resolution,
        durationSec,
      });
    }
  };

  const handleChangeAspect = (nextAspect: AspectRatio) => {
    setAspectRatio(nextAspect);
    if (storyboard) {
      setStoryboard({ ...storyboard, aspectRatio: nextAspect });
      rotateRenderKey();
    }
  };

  const handleChangeModel = (nextModel: VideoModelId) => {
    const opt = getVideoModelOption(nextModel);
    const nextRes = opt.supportedResolutions.includes(resolution)
      ? resolution
      : opt.defaultResolution;
    setModel(nextModel);
    setResolution(nextRes);
    const effectiveDuration = storyboard?.totalDurationSec ?? durationSec;
    if (storyboard) {
      setStoryboard({
        ...storyboard,
        model: nextModel,
        resolution: nextRes,
        totalDurationSec: effectiveDuration,
      });
      rotateRenderKey();
    }
    void refreshPricing(nextModel, nextRes, effectiveDuration, Boolean(product?.sampleId));
  };

  const handleChangeResolution = (nextRes: VideoResolution) => {
    setResolution(nextRes);
    const effectiveDuration = storyboard?.totalDurationSec ?? durationSec;
    if (storyboard) {
      setStoryboard({ ...storyboard, resolution: nextRes });
      rotateRenderKey();
    }
    void refreshPricing(model, nextRes, effectiveDuration, Boolean(product?.sampleId));
  };

  const handleChangeDuration = (nextDuration: number) => {
    if (storyboard) {
      const synced = syncStoryboardDuration(storyboard, nextDuration, product?.brand);
      setDurationSec(synced.totalDurationSec);
      setStoryboard(synced);
      rotateRenderKey();
      void refreshPricing(
        synced.model,
        synced.resolution,
        synced.totalDurationSec,
        Boolean(product?.sampleId),
      );
      return;
    }
    setDurationSec(nextDuration);
    void refreshPricing(model, resolution, nextDuration, Boolean(product?.sampleId));
  };

  const handleUpdateStoryboard = (next: Storyboard) => {
    setStoryboard(next);
    rotateRenderKey();
    if (next.totalDurationSec !== durationSec) {
      setDurationSec(next.totalDurationSec);
      void refreshPricing(
        next.model,
        next.resolution,
        next.totalDurationSec,
        Boolean(product?.sampleId),
      );
    }
  };

  // Step 3 submit handler with client + server idempotency protection
  const handleSubmitRender = async () => {
    if (!storyboard || !product || submittingRender) return;
    setSubmittingRender(true);
    setStoryboardError(null);

    if (!renderKeyRef.current) {
      rotateRenderKey();
    }

    // Final invariant check before submit: ensure acts sum matches totalDurationSec
    const syncedStoryboard =
      storyboard.acts.reduce((sum, a) => sum + a.durationSec, 0) ===
      storyboard.totalDurationSec
        ? storyboard
        : syncStoryboardDuration(storyboard, durationSec, product.brand);

    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": renderKeyRef.current,
        },
        body: JSON.stringify({
          storyboard: syncedStoryboard,
          product,
          referenceImageUrl: product.selectedImage,
          idempotencyKey: renderKeyRef.current,
        }),
      });
      const data = (await res.json()) as {
        task?: RenderTaskState;
        mode?: AppMode;
        error?: string;
      };
      if (!res.ok || !data.task) {
        throw new Error(data.error || "Failed to start video render task.");
      }
      setStoryboard(syncedStoryboard);
      setDurationSec(syncedStoryboard.totalDurationSec);
      setRenderTask(data.task);
      setPollErrorCount(0);
      setPollWarning(null);
      setPollExhausted(false);
      setPollAttempt(1);
      if (data.mode) setMode(data.mode);
      setStep(3);
      setMaxReachedStep(3);
    } catch (err) {
      setStoryboardError(
        err instanceof Error ? err.message : "Failed to submit render task.",
      );
    } finally {
      setSubmittingRender(false);
    }
  };

  // Resilient polling with exponential backoff on transient 5xx/429/network errors
  useEffect(() => {
    if (!renderTask || pollExhausted) return;
    if (renderTask.status === "succeeded" || renderTask.status === "failed") return;

    const waitMs = computePollBackoffMs({
      baseSeconds: renderTask.pollAfterSeconds || 2,
      consecutiveErrors: pollErrorCount,
    });

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({
          model: renderTask.model,
          aspect: renderTask.aspectRatio,
          resolution: renderTask.resolution,
          duration: String(renderTask.durationSec),
          idempotencyKey: renderTask.idempotencyKey,
        });
        const res = await fetch(
          `/api/render/${encodeURIComponent(renderTask.taskId)}?${qs.toString()}`,
        );
        if (cancelled) return;

        if (!res.ok) {
          if (isRetryablePollStatus(res.status)) {
            const nextErrors = pollErrorCount + 1;
            if (nextErrors >= MAX_TRANSIENT_POLL_ERRORS) {
              setPollErrorCount(nextErrors);
              setPollExhausted(true);
              setPollWarning(
                `Status check failed ${nextErrors} times in a row (HTTP ${res.status}). Your render task may still be running on BeatAPI — click Retry Polling without re-submitting.`,
              );
              return;
            }
            const nextBackoffSec = Math.round(
              computePollBackoffMs({
                baseSeconds: renderTask.pollAfterSeconds || 2,
                consecutiveErrors: nextErrors,
              }) / 1000,
            );
            setPollErrorCount(nextErrors);
            setPollWarning(
              `Transient polling error (HTTP ${res.status}, retry ${nextErrors}/${MAX_TRANSIENT_POLL_ERRORS}) — retrying automatically in ${nextBackoffSec}s...`,
            );
            setPollAttempt((n) => n + 1);
            return;
          }

          let errMsg = `Polling stopped with HTTP ${res.status}.`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson.error) errMsg = errJson.error;
          } catch {
            // Keep default message
          }
          setPollExhausted(true);
          setPollWarning(errMsg);
          return;
        }

        const data = (await res.json()) as { task?: RenderTaskState };
        if (cancelled) return;

        if (data.task) {
          setPollErrorCount(0);
          setPollWarning(null);
          setPollExhausted(false);
          setRenderTask(data.task);
          if (data.task.status !== "succeeded" && data.task.status !== "failed") {
            setPollAttempt((n) => n + 1);
          }
        } else {
          setPollAttempt((n) => n + 1);
        }
      } catch {
        if (cancelled) return;
        const nextErrors = pollErrorCount + 1;
        if (nextErrors >= MAX_TRANSIENT_POLL_ERRORS) {
          setPollErrorCount(nextErrors);
          setPollExhausted(true);
          setPollWarning(
            `Network polling timed out after ${nextErrors} retries. Click Retry Polling to check your task status safely without creating a duplicate render.`,
          );
          return;
        }
        setPollErrorCount(nextErrors);
        setPollWarning(
          `Network interruption while polling (retry ${nextErrors}/${MAX_TRANSIENT_POLL_ERRORS}) — retrying automatically...`,
        );
        setPollAttempt((n) => n + 1);
      }
    }, waitMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [renderTask, pollAttempt, pollErrorCount, pollExhausted]);

  const handleRetryPolling = () => {
    setPollErrorCount(0);
    setPollExhausted(false);
    setPollWarning("Resuming status check...");
    setPollAttempt((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827]">
      {/* Minimal Top Bar */}
      <header className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#111827] text-white">
              <Clapperboard className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-[#111827]">
                  open-video-ads
                </h1>
                <span className="rounded-md border border-[#E5E7EB] bg-[#FAFAFA] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#4B5563]">
                  MIT
                </span>
              </div>
              <p className="text-xs text-[#6B7280]">
                1 Product URL → 1 Native-Audio Video Ad · 1 BEATAPI_API_KEY
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={[
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                mode === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-[#E5E7EB] bg-[#FAFAFA] text-[#374151]",
              ].join(" ")}
            >
              <span
                className={[
                  "h-1.5 w-1.5 rounded-full",
                  mode === "live" ? "bg-emerald-600" : "bg-amber-500",
                ].join(" ")}
              />
              {mode === "live" ? "Live BeatAPI Mode" : "Demo Mode (Zero Key)"}
            </span>

            <a
              href={BEATAPI_LINKS.docs}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#FAFAFA]"
            >
              Docs
              <ExternalLink className="h-3 w-3" />
            </a>

            <a
              href={BEATAPI_LINKS.apiKeys}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1F2937]"
            >
              <KeyRound className="h-3 w-3" />
              Get BeatAPI Key
            </a>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {/* Compact Hero Bar */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 py-1 text-xs font-medium text-[#4B5563]">
              <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
              Web Read + Storyboard LLM + Native-Audio Video in One Gateway
            </div>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight text-[#111827] sm:text-3xl">
              Turn any product page into a ready-to-run video ad.
            </h2>
          </div>
        </div>

        {/* 3-Step Indicator */}
        <div className="mb-6">
          <StepIndicator
            currentStep={step}
            maxReachedStep={maxReachedStep}
            onSelectStep={(nextStep) => {
              if (nextStep === 2 && product && !storyboard) {
                void handleGoToStoryboard();
                return;
              }
              setStep(nextStep);
            }}
          />
        </div>

        {/* Active Step Content */}
        {step === 1 && (
          <ProductStep
            mode={mode}
            urlInput={urlInput}
            onUrlInputChange={setUrlInput}
            onExtract={(url) => void handleExtract(url)}
            extracting={extracting}
            error={extractError}
            product={product}
            onUpdateProduct={setProduct}
            onContinue={() => void handleGoToStoryboard()}
          />
        )}

        {step === 2 && product && (
          <StoryboardStep
            mode={mode}
            product={product}
            style={style}
            aspectRatio={aspectRatio}
            model={model}
            resolution={resolution}
            durationSec={durationSec}
            storyboard={storyboard}
            estimate={estimate}
            generatingScript={generatingScript}
            submittingRender={submittingRender}
            error={storyboardError}
            onChangeStyle={handleChangeStyle}
            onChangeAspect={handleChangeAspect}
            onChangeModel={handleChangeModel}
            onChangeResolution={handleChangeResolution}
            onChangeDuration={handleChangeDuration}
            onRegenerateStoryboard={() =>
              void generateStoryboard({
                product,
                style,
                aspectRatio,
                model,
                resolution,
                durationSec,
              })
            }
            onUpdateStoryboard={handleUpdateStoryboard}
            onBack={() => setStep(1)}
            onSubmitRender={() => void handleSubmitRender()}
          />
        )}

        {step === 3 && renderTask && product && storyboard && (
          <RenderStep
            task={renderTask}
            product={product}
            storyboard={storyboard}
            estimate={estimate}
            pollWarning={pollWarning}
            pollExhausted={pollExhausted}
            onRetryPolling={handleRetryPolling}
            onBackToStoryboard={() => setStep(2)}
            onStartOver={() => {
              setStep(1);
              setRenderTask(null);
              setPollErrorCount(0);
              setPollWarning(null);
              setPollExhausted(false);
              setStoryboard(null);
              setProduct(null);
              setUrlInput("");
              setMaxReachedStep(1);
            }}
          />
        )}
      </main>

      {/* Clean Footer */}
      <footer className="mt-12 border-t border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-[#6B7280] sm:px-6">
          <div>
            Powered by{" "}
            <a
              href={BEATAPI_LINKS.home}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[#111827] hover:underline"
            >
              BeatAPI
            </a>{" "}
            — OpenRouter for Agents (Models · Web · Data).
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href={BEATAPI_LINKS.docs}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#111827]"
            >
              Docs
            </a>
            <a
              href={BEATAPI_LINKS.museVideo2}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#111827]"
            >
              Muse Video 2 API
            </a>
            <a
              href={BEATAPI_LINKS.seedance26}
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#111827]"
            >
              Seedance 2.6 API
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
