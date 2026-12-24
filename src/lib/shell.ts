import type { AdStyleId, AspectRatio, VideoModelId, VideoResolution } from "./types";

/**
 * Safely quotes a value for POSIX shells (bash, zsh, sh) using single quotes.
 * Control characters (newlines, carriage returns, NUL bytes) are stripped to
 * prevent multi-line command injection when pasted into a terminal.
 */
export function escapePosixSingleQuoted(raw: string): string {
  const cleaned = raw.replace(/[\r\n\0]+/g, "");
  return `'${cleaned.replace(/'/g, "'\\''")}'`;
}

export function buildCliCommand(params: {
  url: string;
  style: AdStyleId;
  model: VideoModelId;
  aspectRatio: AspectRatio;
  resolution?: VideoResolution;
  durationSec: number;
  demo?: boolean;
  outPath?: string;
}): string {
  const parts = [
    "npm run cli --",
    `--url ${escapePosixSingleQuoted(params.url)}`,
    `--style ${escapePosixSingleQuoted(params.style)}`,
    `--model ${escapePosixSingleQuoted(params.model)}`,
    `--aspect ${escapePosixSingleQuoted(params.aspectRatio)}`,
  ];
  if (params.resolution) {
    parts.push(`--resolution ${escapePosixSingleQuoted(params.resolution)}`);
  }
  parts.push(`--duration ${Math.max(4, Math.min(30, Math.round(params.durationSec)))}`);
  if (params.demo) {
    parts.push("--demo");
  }
  parts.push(`--out ${escapePosixSingleQuoted(params.outPath ?? "./ad.mp4")}`);
  return parts.join(" ");
}
