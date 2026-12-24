"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  Volume2,
  XCircle,
} from "lucide-react";
import { BEATAPI_LINKS, getVideoModelOption } from "@/lib/catalog";
import { buildCliCommand } from "@/lib/shell";
import type { CostEstimate, ProductBrief, RenderTaskState, Storyboard } from "@/lib/types";

interface RenderStepProps {
  task: RenderTaskState;
  product: ProductBrief;
  storyboard: Storyboard;
  estimate: CostEstimate | null;
  pollWarning: string | null;
  pollExhausted: boolean;
  onRetryPolling: () => void;
  onBackToStoryboard: () => void;
  onStartOver: () => void;
}

export function RenderStep({
  task,
  product,
  storyboard,
  estimate,
  pollWarning,
  pollExhausted,
  onRetryPolling,
  onBackToStoryboard,
  onStartOver,
}: RenderStepProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playheadSec, setPlayheadSec] = useState(0);

  const totalSec = Math.max(1, storyboard.totalDurationSec);
  const modelOption = getVideoModelOption(task.model);

  const actWindows = useMemo(() => {
    let start = 0;
    return storyboard.acts.map((act) => {
      const end = start + act.durationSec;
      const win = { act, start, end };
      start = end;
      return win;
    });
  }, [storyboard.acts]);

  // Interactive preview playback loop for Demo Mode once task succeeds
  useEffect(() => {
    if (task.mode !== "demo" || task.status !== "succeeded" || !isPlaying) return;
    const timer = window.setInterval(() => {
      setPlayheadSec((prev) => {
        const next = prev + 0.1;
        return next >= totalSec ? 0 : next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [task.mode, task.status, isPlaying, totalSec]);

  const activeWindow =
    actWindows.find((w) => playheadSec >= w.start && playheadSec < w.end) ??
    actWindows[actWindows.length - 1];

  const cliCommand = useMemo(
    () =>
      buildCliCommand({
        url: product.url,
        style: storyboard.style,
        model: storyboard.model,
        aspectRatio: storyboard.aspectRatio,
        resolution: storyboard.resolution,
        durationSec: storyboard.totalDurationSec,
        demo: task.mode === "demo",
        outPath: "./ad.mp4",
      }),
    [
      product.url,
      storyboard.style,
      storyboard.model,
      storyboard.aspectRatio,
      storyboard.resolution,
      storyboard.totalDurationSec,
      task.mode,
    ],
  );

  const envSnippet = `BEATAPI_API_KEY=your_beatapi_key_here`;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  };

  const isRunning = task.status === "queued" || task.status === "processing";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Video Stage / Polling State */}
      <div className="space-y-4 lg:col-span-7">
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] pb-4">
            <div className="flex items-center gap-2">
              {isRunning ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#111827]" />
              ) : task.status === "succeeded" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <XCircle className="h-4 w-4 text-red-600" />
              )}
              <h2 className="text-sm font-semibold text-[#111827]">
                {isRunning
                  ? `Rendering via ${modelOption.name}...`
                  : task.status === "succeeded"
                    ? task.mode === "live"
                      ? "Native-Audio Video Ad Ready"
                      : "Silent Demo Preview Ready"
                    : "Render Failed"}
              </h2>
              {task.replayed && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  Idempotent Replay (No double charge)
                </span>
              )}
            </div>
            <span className="font-mono text-xs text-[#6B7280] tabular-nums">
              {task.aspectRatio} · {task.resolution} · {task.durationSec}s
            </span>
          </div>

          {/* Progress Bar while running */}
          {isRunning && (
            <div className="mt-5 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium capitalize text-[#374151]">
                    Status: {task.status}
                  </span>
                  <span className="font-mono font-semibold text-[#111827] tabular-nums">
                    {task.progressPct}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#F3F4F6]">
                  <div
                    className="h-full rounded-full bg-[#111827] transition-all duration-500"
                    style={{ width: `${task.progressPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                {[
                  { label: "Queued", active: true },
                  { label: "Synthesizing Video + Audio", active: task.status === "processing" },
                  { label: "Finalizing MP4", active: false },
                ].map((stage) => (
                  <div
                    key={stage.label}
                    className={[
                      "rounded-xl border px-3 py-2.5",
                      stage.active
                        ? "border-[#111827] bg-[#FAFAFA] font-medium text-[#111827]"
                        : "border-[#E5E7EB] bg-white text-[#9CA3AF]",
                    ].join(" ")}
                  >
                    {stage.label}
                  </div>
                ))}
              </div>

              {pollWarning && (
                <div
                  role="status"
                  className={[
                    "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs",
                    pollExhausted
                      ? "border-red-200 bg-red-50 text-red-700"
                      : "border-amber-200 bg-amber-50 text-amber-800",
                  ].join(" ")}
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {pollWarning}
                  </span>
                  {pollExhausted && (
                    <button
                      type="button"
                      onClick={onRetryPolling}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1F2937]"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry Polling
                    </button>
                  )}
                </div>
              )}

              <p className="text-xs text-[#6B7280]">
                Polling every{" "}
                <span className="font-mono font-medium text-[#111827] tabular-nums">
                  {task.pollAfterSeconds}s
                </span>{" "}
                as advised by BeatAPI{" "}
                <code className="rounded bg-[#F3F4F6] px-1 py-0.5 text-[11px]">
                  GET /v1/tasks/{task.taskId}
                </code>
                {task.typicalSeconds
                  ? ` (typical p50: ${task.typicalSeconds.p50}s · p90: ${task.typicalSeconds.p90}s).`
                  : "."}
              </p>
            </div>
          )}

          {/* Error state */}
          {task.status === "failed" && (
            <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              <div className="font-semibold">
                {task.errorCode ? `Error: ${task.errorCode}` : "Render Task Failed"}
              </div>
              <p className="mt-1 text-xs">
                {task.errorMessage || "BeatAPI reported a failure. Reserved credits are refunded automatically."}
              </p>
            </div>
          )}

          {/* Succeeded: Live MP4 Player */}
          {task.status === "succeeded" && task.mode === "live" && task.videoUrl && (
            <div className="mt-5 space-y-4">
              <div
                className={[
                  "mx-auto overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#111827]",
                  task.aspectRatio === "9:16"
                    ? "aspect-[9/16] max-w-[320px]"
                    : "aspect-video w-full",
                ].join(" ")}
              >
                <video
                  src={task.videoUrl}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <a
                  href={task.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  download
                  className="inline-flex items-center gap-2 rounded-xl bg-[#111827] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1F2937]"
                >
                  <Download className="h-4 w-4" />
                  Download MP4
                </a>
                {task.actualChargedUsd !== null && (
                  <span className="font-mono text-xs text-[#4B5563] tabular-nums">
                    Settled: ${task.actualChargedUsd.toFixed(6)} USD
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Succeeded: Interactive Demo Motion Storyboard Stage */}
          {task.status === "succeeded" && task.mode === "demo" && activeWindow && (
            <div className="mt-5 space-y-4">
              <div
                className={[
                  "relative mx-auto overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#111827] text-white shadow-sm",
                  task.aspectRatio === "9:16"
                    ? "aspect-[9/16] max-w-[330px]"
                    : "aspect-video w-full",
                ].join(" ")}
              >
                {/* Product Visual Layer */}
                {product.selectedImage && (
                  <img
                    key={activeWindow.act.id}
                    src={product.selectedImage}
                    alt={product.title}
                    className="animate-studio-pan absolute inset-0 h-full w-full object-cover opacity-85"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/45" />

                {/* Top Overlay HUD */}
                <div className="relative z-10 flex items-center justify-between p-4">
                  <span className="rounded-full bg-white/15 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider uppercase backdrop-blur-sm">
                    DEMO · ACT 0{activeWindow.act.actNumber} {activeWindow.act.label}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-1 font-mono text-[10px] tabular-nums backdrop-blur-sm">
                    <Volume2 className="h-3 w-3 text-emerald-400" />
                    {playheadSec.toFixed(1)}s / {totalSec}s
                  </span>
                </div>

                {/* Bottom Native-Audio Caption & Camera Cue */}
                <div className="absolute inset-x-0 bottom-0 z-10 space-y-2.5 p-4">
                  <div className="inline-block rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-[#111827]">
                    {activeWindow.act.onScreenText}
                  </div>
                  <p className="rounded-xl bg-black/60 p-3 text-xs leading-relaxed text-white/95 backdrop-blur-sm">
                    “{activeWindow.act.audioScript}”
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-white/75">
                    <span className="truncate">{activeWindow.act.cameraDirection}</span>
                    {/* Subtle Audio Waveform Bars */}
                    <span className="flex h-3 items-end gap-0.5" aria-hidden="true">
                      {[0, 120, 240, 360].map((delay) => (
                        <span
                          key={delay}
                          className={
                            isPlaying
                              ? "animate-eq-bar h-3 w-0.5 rounded-full bg-emerald-400"
                              : "h-1 w-0.5 rounded-full bg-white/40"
                          }
                          style={{ animationDelay: `${delay}ms` }}
                        />
                      ))}
                    </span>
                  </div>
                </div>
              </div>

              {/* Preview Transport Bar */}
              <div className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? "Pause demo preview" : "Play demo preview"}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-white hover:bg-[#1F2937]"
                >
                  {isPlaying ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                </button>
                <div className="flex flex-1 gap-1.5">
                  {actWindows.map((win) => {
                    const isCurrent = activeWindow.act.id === win.act.id;
                    return (
                      <button
                        key={win.act.id}
                        type="button"
                        onClick={() => {
                          setPlayheadSec(win.start);
                          setIsPlaying(true);
                        }}
                        className={[
                          "flex-1 rounded-lg border px-2 py-1 text-left text-[11px] transition",
                          isCurrent
                            ? "border-[#111827] bg-white font-semibold text-[#111827]"
                            : "border-[#E5E7EB] bg-white/60 text-[#6B7280] hover:bg-white",
                        ].join(" ")}
                      >
                        <span className="block truncate">
                          0{win.act.actNumber} {win.act.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F3F4F6] pt-4">
            <button
              type="button"
              onClick={onBackToStoryboard}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#FAFAFA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Adjust Storyboard
            </button>
            <button
              type="button"
              onClick={onStartOver}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#FAFAFA]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              New Product URL
            </button>
          </div>
        </section>
      </div>

      {/* Right: Metadata, Switch to Live Card, Equivalent CLI */}
      <div className="space-y-4 lg:col-span-5">
        {task.mode === "demo" && (
          <section className="rounded-2xl border border-[#111827] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.06)]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
              <KeyRound className="h-4 w-4 text-emerald-600" />
              Switch to Real Native-Audio MP4
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#4B5563]">
              You just walked through the full 3-step pipeline in zero-key Demo Mode. Add one server-side{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 font-mono text-[11px] text-[#111827]">
                BEATAPI_API_KEY
              </code>{" "}
              in <code className="rounded bg-[#F3F4F6] px-1 py-0.5 font-mono text-[11px]">.env.local</code> and restart{" "}
              <code className="rounded bg-[#F3F4F6] px-1 py-0.5 font-mono text-[11px]">npm run dev</code> to render real MP4 ads
              {estimate ? ` (~$${estimate.totalUsd.toFixed(3)}/run).` : "."}
            </p>

            <div className="mt-3 flex items-center justify-between rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#111827]">
              <span className="truncate">{envSnippet}</span>
              <button
                type="button"
                onClick={() => handleCopy("env", envSnippet)}
                className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-sans font-medium text-[#374151] hover:bg-[#F9FAFB]"
              >
                {copiedId === "env" ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={BEATAPI_LINKS.apiKeys}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1F2937]"
              >
                Get BEATAPI_API_KEY
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={BEATAPI_LINKS.museVideo2}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#FAFAFA]"
              >
                Muse Video 2
                <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href={BEATAPI_LINKS.seedance26}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#FAFAFA]"
              >
                Seedance 2.6
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </section>
        )}

        {/* Task Receipt */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <h3 className="text-xs font-semibold tracking-wide text-[#111827] uppercase">
            Task Telemetry
          </h3>
          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Task ID</dt>
              <dd className="truncate font-mono text-[#111827]">{task.taskId}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Model</dt>
              <dd className="font-mono text-[#111827]">{task.model}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Idempotency-Key</dt>
              <dd className="truncate font-mono text-[11px] text-[#4B5563]">
                {task.idempotencyKey}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#6B7280]">Estimated / Charged</dt>
              <dd className="font-mono text-[#111827] tabular-nums">
                {task.mode === "demo"
                  ? estimate
                    ? `$0.00 (Demo · est. $${estimate.totalUsd.toFixed(4)} live)`
                    : "$0.00 (Demo · Quote unavailable)"
                  : task.actualChargedUsd !== null
                    ? `$${task.actualChargedUsd.toFixed(6)}`
                    : estimate
                      ? `~$${estimate.totalUsd.toFixed(4)} est.`
                      : "Quote unavailable"}
              </dd>
            </div>
          </dl>
        </section>

        {/* Equivalent CLI Command */}
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[#111827] uppercase">
              <Terminal className="h-3.5 w-3.5 text-[#4B5563]" />
              Run From Terminal / Coding Agent
            </div>
            <button
              type="button"
              onClick={() => handleCopy("cli", cliCommand)}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] px-2 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#FAFAFA]"
            >
              {copiedId === "cli" ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy CLI
                </>
              )}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-[#6B7280]">
            Re-runs this product URL from your terminal
            {task.mode === "demo"
              ? " with --demo so it writes a local JSON plan without spending credits."
              : " and saves the rendered MP4 locally."}
          </p>
          <pre className="mt-2.5 overflow-x-auto rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-3 font-mono text-[11px] leading-relaxed text-[#111827]">
            {cliCommand}
          </pre>
        </section>
      </div>
    </div>
  );
}
