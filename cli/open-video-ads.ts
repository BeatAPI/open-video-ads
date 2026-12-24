#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  BeatApiClient,
  createStoryboardAndEstimate,
  getServerBeatApiConfig,
} from "../src/lib/beatapi-client";
import { findSampleByUrl, getVideoModelOption } from "../src/lib/catalog";
import {
  createDemoRenderTask,
  extractDemoProduct,
  getDemoRenderTask,
} from "../src/lib/demo-engine";
import {
  assertPublicHttpUrl,
  safeFetchWithRedirectGuard,
} from "../src/lib/security";
import type {
  AdStyleId,
  AspectRatio,
  VideoModelId,
  VideoResolution,
} from "../src/lib/types";

function loadLocalEnv(): void {
  for (const file of [".env.local", ".env"]) {
    const fullPath = path.resolve(process.cwd(), file);
    if (!fs.existsSync(fullPath)) continue;
    for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env) && val) process.env[key] = val;
    }
  }
}

export interface CliArgs {
  url?: string;
  out: string;
  style: AdStyleId;
  aspect: AspectRatio;
  model: VideoModelId;
  resolution?: VideoResolution;
  duration: number;
  demo: boolean;
  dryRun: boolean;
  help: boolean;
}

const VALID_STYLES = new Set<AdStyleId>(["ugc", "studio", "contrast"]);
const VALID_ASPECTS = new Set<AspectRatio>(["9:16", "16:9"]);
const VALID_MODELS = new Set<VideoModelId>([
  "muse-video-2",
  "seedance-2.6-flash",
  "seedance-2.6",
]);
const VALID_RESOLUTIONS = new Set<VideoResolution>(["720p", "1080p"]);

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`Missing value for ${flag}. Run with --help to see usage.`);
  }
  return value;
}

export function parseCliArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    out: "./ad.mp4",
    style: "ugc",
    aspect: "9:16",
    model: "muse-video-2",
    duration: 9,
    demo: false,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    switch (flag) {
      case "--url":
      case "-u":
        args.url = requireValue(argv, i, flag);
        i += 1;
        break;
      case "--out":
      case "-o":
        args.out = requireValue(argv, i, flag);
        i += 1;
        break;
      case "--style": {
        const val = requireValue(argv, i, flag);
        if (!VALID_STYLES.has(val as AdStyleId)) {
          throw new Error(`Invalid --style "${val}". Expected: ugc | studio | contrast.`);
        }
        args.style = val as AdStyleId;
        i += 1;
        break;
      }
      case "--aspect": {
        const val = requireValue(argv, i, flag);
        if (!VALID_ASPECTS.has(val as AspectRatio)) {
          throw new Error(`Invalid --aspect "${val}". Expected: 9:16 | 16:9.`);
        }
        args.aspect = val as AspectRatio;
        i += 1;
        break;
      }
      case "--model": {
        const val = requireValue(argv, i, flag);
        if (!VALID_MODELS.has(val as VideoModelId)) {
          throw new Error(
            `Invalid --model "${val}". Expected: muse-video-2 | seedance-2.6-flash | seedance-2.6.`,
          );
        }
        args.model = val as VideoModelId;
        i += 1;
        break;
      }
      case "--resolution": {
        const val = requireValue(argv, i, flag);
        if (!VALID_RESOLUTIONS.has(val as VideoResolution)) {
          throw new Error(`Invalid --resolution "${val}". Expected: 720p | 1080p.`);
        }
        args.resolution = val as VideoResolution;
        i += 1;
        break;
      }
      case "--duration": {
        const val = requireValue(argv, i, flag);
        const parsed = Number(val);
        if (!Number.isSafeInteger(parsed) || parsed < 6 || parsed > 15) {
          throw new Error(`Invalid --duration "${val}". Expected an integer between 6 and 15.`);
        }
        args.duration = parsed;
        i += 1;
        break;
      }
      case "--demo":
        args.demo = true;
        break;
      case "--dry-run":
        args.dryRun = true;
        break;
      case "--help":
      case "-h":
        args.help = true;
        break;
      default:
        throw new Error(`Unknown argument "${flag}". Run with --help to see supported options.`);
    }
  }

  if (args.resolution) {
    const modelOpt = getVideoModelOption(args.model);
    if (!modelOpt.supportedResolutions.includes(args.resolution)) {
      throw new Error(
        `Invalid --resolution "${args.resolution}" for model "${args.model}". Supported resolutions: ${modelOpt.supportedResolutions.join(", ")}.`,
      );
    }
  }

  return args;
}

function printHelp(): void {
  console.log(`
open-video-ads CLI — Product URL -> Native-Audio Video Ad with 1 BEATAPI_API_KEY

Usage:
  npm run cli -- --url <product-url> [options]

Options:
  -u, --url <url>          Public http/https product URL (required)
  -o, --out <path>         Output MP4 path in live mode (default: ./ad.mp4)
      --style <style>      ugc | studio | contrast (default: ugc)
      --aspect <ratio>     9:16 | 16:9 (default: 9:16)
      --model <id>         muse-video-2 | seedance-2.6-flash | seedance-2.6 (default: muse-video-2)
      --resolution <res>   720p | 1080p (model dependent)
      --duration <sec>     Integer 6-15 seconds (default: 9)
      --dry-run            Stop before Step 3 video render (note: still calls web/read + LLM if BEATAPI_API_KEY is set without --demo)
      --demo               Force zero-key Demo Mode ($0.00; outputs JSON plan only)
  -h, --help               Show this help

Docs: https://beatapi.io/docs
`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  loadLocalEnv();
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }
  if (!args.url) {
    printHelp();
    throw new Error("Missing required --url option.");
  }

  const normalizedUrl = assertPublicHttpUrl(args.url);
  const config = args.demo ? null : getServerBeatApiConfig();
  const mode = config ? "live" : "demo";

  console.log(`\nopen-video-ads (${mode.toUpperCase()} mode)`);
  console.log(`URL: ${normalizedUrl}`);

  console.log("\n[1/3] Extracting product brief...");
  const sample = findSampleByUrl(normalizedUrl);
  const product = sample
    ? { ...sample, fetchedAt: new Date().toISOString() }
    : config
      ? await new BeatApiClient(config).extractProduct(normalizedUrl)
      : extractDemoProduct(normalizedUrl);

  console.log(`  Product:  ${product.title} (${product.price})`);
  console.log(`  Audience: ${product.targetAudience}`);

  console.log("\n[2/3] Generating 3-act storyboard & cost estimate...");
  const { storyboard, estimate } = await createStoryboardAndEstimate({
    config,
    product,
    style: args.style,
    aspectRatio: args.aspect,
    model: args.model,
    resolution: args.resolution,
    durationSec: args.duration,
  });

  for (const act of storyboard.acts) {
    console.log(`  Act ${act.actNumber} (${act.label}, ${act.durationSec}s): "${act.audioScript}"`);
  }
  console.log(
    `\n  Estimated total: $${estimate.totalUsd.toFixed(4)} USD (${estimate.source} pricing · checked ${estimate.checkedAt})`,
  );
  for (const line of estimate.breakdown) {
    console.log(`    - ${line.label}: $${line.estimatedUsd.toFixed(4)} (${line.unitDetail})`);
  }

  const storyboardPath = path.resolve(
    process.cwd(),
    args.out.replace(/\.mp4$/i, "") + ".storyboard.json",
  );
  fs.mkdirSync(path.dirname(storyboardPath), { recursive: true });
  fs.writeFileSync(
    storyboardPath,
    JSON.stringify({ product, storyboard, estimate }, null, 2),
    "utf8",
  );
  console.log(`\n  Saved storyboard JSON: ${storyboardPath}`);

  if (args.dryRun) {
    console.log("\nDry run complete (--dry-run). No video task submitted.");
    return;
  }

  console.log("\n[3/3] Submitting native-audio video render task...");
  if (!config) {
    let task = createDemoRenderTask({ storyboard, product });
    console.log(`  Demo task accepted: ${task.taskId} (idempotency: ${task.idempotencyKey})`);
    while (task.status !== "succeeded" && task.status !== "failed") {
      await sleep(1100);
      task = getDemoRenderTask(task.taskId) ?? task;
      console.log(`  Status: ${task.status} (${task.progressPct}%)`);
    }
    console.log(
      "\nDemo Mode complete (JSON plan written; no MP4 generated). Set BEATAPI_API_KEY in .env.local (https://beatapi.io/dashboard/apikeys) to render a real native-audio MP4.",
    );
    return;
  }

  const client = new BeatApiClient(config);
  let task = await client.createVideoTask({
    storyboard,
    referenceImageUrl: product.selectedImage,
  });
  console.log(`  BeatAPI task accepted: ${task.taskId} (idempotency: ${task.idempotencyKey})`);

  while (task.status !== "succeeded" && task.status !== "failed") {
    const waitSec = Math.max(3, task.pollAfterSeconds || 8);
    console.log(`  Status: ${task.status} — polling again in ${waitSec}s...`);
    await sleep(waitSec * 1000);
    task = await client.getTaskStatus({
      taskId: task.taskId,
      model: storyboard.model,
      aspectRatio: storyboard.aspectRatio,
      resolution: storyboard.resolution,
      durationSec: storyboard.totalDurationSec,
      idempotencyKey: task.idempotencyKey,
    });
  }

  if (task.status === "failed") {
    throw new Error(
      `BeatAPI task failed (${task.errorCode ?? "unknown"}): ${task.errorMessage ?? "No details"}`,
    );
  }
  if (!task.videoUrl) {
    throw new Error("Task succeeded without an output video URL.");
  }

  console.log(`  Downloading rendered MP4 from BeatAPI (SSRF + pinned-IP redirect guarded)...`);
  const videoRes = await safeFetchWithRedirectGuard(task.videoUrl, {
    requireHttps: true,
    maxRedirects: 5,
  });
  if (!videoRes.ok) {
    throw new Error(`Failed to download MP4 (${videoRes.status}). Direct URL: ${task.videoUrl}`);
  }
  const buffer = Buffer.from(await videoRes.arrayBuffer());
  const outPath = path.resolve(process.cwd(), args.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buffer);

  console.log(`\nDone! Saved video ad to: ${outPath}`);
  if (task.actualChargedUsd !== null) {
    console.log(`Settled cost: $${task.actualChargedUsd.toFixed(6)} USD`);
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
