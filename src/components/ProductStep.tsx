"use client";

import {
  ArrowRight,
  CheckCircle2,
  Globe,
  Loader2,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
} from "lucide-react";
import { SAMPLE_PRODUCTS } from "@/lib/catalog";
import type { AppMode, ProductBrief } from "@/lib/types";

interface ProductStepProps {
  mode: AppMode;
  urlInput: string;
  onUrlInputChange: (val: string) => void;
  onExtract: (url: string) => void;
  extracting: boolean;
  error: string | null;
  product: ProductBrief | null;
  onUpdateProduct: (next: ProductBrief) => void;
  onContinue: () => void;
}

export function ProductStep({
  mode,
  urlInput,
  onUrlInputChange,
  onExtract,
  extracting,
  error,
  product,
  onUpdateProduct,
  onContinue,
}: ProductStepProps) {
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || extracting) return;
    onExtract(urlInput.trim());
  };

  return (
    <div className="space-y-6">
      {/* URL Input Card */}
      <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              Paste any product URL
            </h2>
            <p className="mt-1 text-sm text-[#6B7280]">
              {mode === "live"
                ? "BeatAPI /v1/web/read fetches live copy, price, benefits, and reference product photos."
                : "Running in zero-key Demo Mode. Paste any public URL or try a curated studio sample below."}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#FAFAFA] px-2.5 py-1 text-xs font-medium text-[#4B5563]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Public HTTP/HTTPS only · SSRF guarded
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Globe className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => onUrlInputChange(e.target.value)}
              placeholder="https://store.example.com/products/your-hero-sku"
              className="h-11 w-full rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] pr-4 pl-10 text-sm text-[#111827] placeholder:text-[#9CA3AF] transition focus:border-[#111827] focus:bg-white focus:outline-none"
              required
            />
          </div>
          <button
            type="submit"
            disabled={extracting || !urlInput.trim()}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#111827] px-5 text-sm font-medium text-white transition hover:bg-[#1F2937] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {extracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Extracting...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Extract Product
              </>
            )}
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {/* Quick Sample Picker */}
        <div className="mt-6 border-t border-[#F3F4F6] pt-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium tracking-wide text-[#6B7280] uppercase">
              Or try a curated product in 1 click
            </span>
            <span className="text-xs text-[#9CA3AF]">Instant preview · $0.00</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {SAMPLE_PRODUCTS.map((sample) => {
              const isSelected = product?.url === sample.url;
              return (
                <button
                  key={sample.sampleId}
                  type="button"
                  disabled={extracting}
                  onClick={() => {
                    onUrlInputChange(sample.url);
                    onExtract(sample.url);
                  }}
                  className={[
                    "group flex items-center gap-3 rounded-xl border p-3 text-left transition",
                    isSelected
                      ? "border-[#111827] bg-[#FAFAFA]"
                      : "border-[#E5E7EB] bg-white hover:border-[#D1D5DB] hover:bg-[#FAFAFA]",
                  ].join(" ")}
                >
                  <img
                    src={sample.images[0]?.url}
                    alt={sample.title}
                    className="h-14 w-16 shrink-0 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-[#111827]">
                      {sample.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-[#6B7280]">
                      <span className="font-mono font-medium text-[#111827] tabular-nums">
                        {sample.price}
                      </span>
                      <span>·</span>
                      <span className="truncate">{sample.category}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Extracted Product Brief */}
      {product && (
        <section className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F4F6] pb-4">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span className="text-sm font-semibold text-[#111827]">
                Extracted Product Brief
              </span>
              <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-xs font-medium text-[#4B5563]">
                {product.sampleId
                  ? "Built-in Sample"
                  : product.sourceMode === "live"
                    ? "BeatAPI /v1/web/read"
                    : "Demo Parser"}
              </span>
            </div>
            <button
              type="button"
              onClick={onContinue}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#1F2937]"
            >
              Configure Storyboard
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Reference Image Preview */}
            <div className="lg:col-span-5">
              <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]">
                {product.selectedImage ? (
                  <img
                    src={product.selectedImage}
                    alt={product.title}
                    className="aspect-[4/3] w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center text-xs text-[#9CA3AF]">
                    No reference image found — text-to-video will be used
                  </div>
                )}
              </div>

              {product.images.length > 1 && (
                <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1">
                  {product.images.map((img) => {
                    const active = product.selectedImage === img.url;
                    return (
                      <button
                        key={img.url}
                        type="button"
                        onClick={() =>
                          onUpdateProduct({ ...product, selectedImage: img.url })
                        }
                        className={[
                          "h-12 w-16 shrink-0 overflow-hidden rounded-lg border transition",
                          active
                            ? "border-[#111827] ring-1 ring-[#111827]"
                            : "border-[#E5E7EB] opacity-75 hover:opacity-100",
                        ].join(" ")}
                      >
                        <img
                          src={img.url}
                          alt={img.alt}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-2 text-xs text-[#6B7280]">
                {product.selectedImage && product.selectedImage.startsWith("https://")
                  ? "Passed to BeatAPI reference_images[] for visual product fidelity."
                  : "Local sample art preview. Live product URLs pass real HTTPS photos into reference_images[]."}
              </p>
            </div>

            {/* Editable Metadata & Selling Points */}
            <div className="space-y-4 lg:col-span-7">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="text-xs font-medium text-[#6B7280]">
                    Product Title
                  </label>
                  <input
                    type="text"
                    value={product.title}
                    onChange={(e) =>
                      onUpdateProduct({ ...product, title: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] px-3 text-sm font-medium text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-[#6B7280]">Price</label>
                  <input
                    type="text"
                    value={product.price}
                    onChange={(e) =>
                      onUpdateProduct({ ...product, price: e.target.value })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] px-3 font-mono text-sm font-medium text-[#111827] tabular-nums focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#6B7280]">Summary</label>
                <textarea
                  rows={2}
                  value={product.summary}
                  onChange={(e) =>
                    onUpdateProduct({ ...product, summary: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] p-2.5 text-sm text-[#374151] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
                  <Tag className="h-3.5 w-3.5" />
                  Key Selling Points
                </div>
                <ul className="mt-2 space-y-1.5">
                  {product.sellingPoints.map((point, idx) => (
                    <li
                      key={`${idx}-${point.slice(0, 12)}`}
                      className="flex items-start gap-2 rounded-lg border border-[#F3F4F6] bg-[#FAFAFA] px-3 py-2 text-xs text-[#374151]"
                    >
                      <span className="mt-0.5 font-mono text-[11px] font-semibold text-[#9CA3AF] tabular-nums">
                        0{idx + 1}
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-[#F3F4F6] bg-[#FAFAFA] px-3 py-2 text-xs text-[#4B5563]">
                <Users className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                <span className="font-medium text-[#111827]">Audience:</span>
                <span>{product.targetAudience}</span>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
