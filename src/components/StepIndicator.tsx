"use client";

import { Check } from "lucide-react";

interface StepIndicatorProps {
  currentStep: 1 | 2 | 3;
  maxReachedStep: 1 | 2 | 3;
  onSelectStep: (step: 1 | 2 | 3) => void;
}

const STEPS: Array<{ id: 1 | 2 | 3; code: string; label: string; desc: string }> = [
  { id: 1, code: "01", label: "Extract", desc: "Product URL → Brief" },
  { id: 2, code: "02", label: "Storyboard", desc: "3-Act Script & Cost" },
  { id: 3, code: "03", label: "Render", desc: "Native-Audio Ad" },
];

export function StepIndicator({
  currentStep,
  maxReachedStep,
  onSelectStep,
}: StepIndicatorProps) {
  return (
    <nav aria-label="Workflow steps" className="w-full">
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {STEPS.map((step) => {
          const isActive = currentStep === step.id;
          const isComplete = currentStep > step.id;
          const isClickable = step.id <= maxReachedStep;

          return (
            <li key={step.id}>
              <button
                type="button"
                disabled={!isClickable}
                onClick={() => isClickable && onSelectStep(step.id)}
                className={[
                  "flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
                  isActive
                    ? "border-[#111827] bg-white shadow-[0_1px_2px_rgba(17,24,39,0.06)]"
                    : isClickable
                      ? "border-[#E5E7EB] bg-white/80 hover:border-[#D1D5DB] hover:bg-white"
                      : "cursor-not-allowed border-[#E5E7EB]/80 bg-[#FAFAFA] opacity-60",
                ].join(" ")}
              >
                <span
                  className={[
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold tabular-nums",
                    isActive
                      ? "bg-[#111827] text-white"
                      : isComplete
                        ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                        : "bg-[#F3F4F6] text-[#6B7280]",
                  ].join(" ")}
                >
                  {isComplete ? <Check className="h-3.5 w-3.5" /> : step.code}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#111827]">{step.label}</div>
                  <div className="truncate text-xs text-[#6B7280]">{step.desc}</div>
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
