<div align="center">

# open-video-ads

**Open-Source AI Video Ad Generator — Turn Any Product URL into Native-Audio Short Video Ads**

Automate e-commerce video ads from product URL to 3-act storyboard and native-audio MP4 with 1 `BEATAPI_API_KEY`.

[![MIT License](https://img.shields.io/badge/license-MIT-111827.svg)](./LICENSE)
[![Next.js 15](https://img.shields.io/badge/Next.js-15_App_Router-111827.svg)](https://nextjs.org)
[![Powered by BeatAPI](https://img.shields.io/badge/Powered_by-BeatAPI-059669.svg)](https://beatapi.io)

[BeatAPI Website](https://beatapi.io) · [API Docs](https://beatapi.io/docs) · [Get API Key](https://beatapi.io/dashboard/apikeys) · [Agent SKILL.md](https://beatapi.io/SKILL.md)

</div>

## 30-Second Quick Start

```bash
git clone https://github.com/BeatAPI/open-video-ads.git
cd open-video-ads && npm install && npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **Zero-Key Demo Mode (default)**: Runs out of the box with no API key. Use the 3 built-in sample products (or any public URL, which infers a draft title from the URL and falls back to a local sample visual) to edit the 3-act storyboard, inspect live pricing from `https://api.beatapi.io/v1/pricing`, and watch a **silent interactive preview** in the web studio (the CLI `--demo` command also writes a local JSON storyboard plan).
- **Live Native-Audio Mode**: Add one server-side `BEATAPI_API_KEY` from [beatapi.io/dashboard/apikeys](https://beatapi.io/dashboard/apikeys) to extract live product pages, generate LLM storyboards, and render real MP4 ads with synchronized speech & sound:

```bash
cp .env.example .env.local
# Set BEATAPI_API_KEY=... in .env.local
npm run dev
```
[GitBook guide: Turn a product URL into a three-act video ad](https://beatapi.gitbook.io/beatapi/use-cases/ecommerce-video-ads-pipeline)

---

## Why 1 BeatAPI Key Replaces 3 Subscriptions

Most e-commerce video ad automation stacks force you to manage separate scrapers, LLM routers, video models, and voiceover APIs. `open-video-ads` runs the entire pipeline through [BeatAPI](https://beatapi.io):

| Stage | Typical Multi-Vendor Stack | `open-video-ads` + [BeatAPI](https://beatapi.io) |
| --- | --- | --- |
| **1. Live Web Extraction** | Separate scraping API subscription | `POST /v1/web/read` |
| **2. Storyboard & Script LLM** | Separate LLM provider key | `POST /v1/chat/completions` (OpenAI-compatible) |
| **3. Native-Audio Video Render** | Separate video API + separate TTS voiceover API | `POST /v1/videos/tasks` ([Muse Video 2 API](https://beatapi.io/muse-video-2-api) / [Seedance 2.6 API](https://beatapi.io/seedance-2.6-api)) |
| **Billing & Keys** | 3–4 dashboards & balances | **1 `BEATAPI_API_KEY` · 1 USD balance · transparent live pricing** |

```mermaid
flowchart LR
  U[Product URL] --> S[SSRF Guard<br/>Public HTTP/HTTPS + DNS IP Check]
  S --> E[Step 1: BeatAPI /v1/web/read<br/>Title · Price · Benefits · Photos]
  E --> L[Step 2: BeatAPI /v1/chat/completions<br/>Editable 3-Act Hook / Proof / CTA]
  P[BeatAPI /v1/pricing<br/>Live USD Quote] --> L
  L --> V[Step 3: BeatAPI /v1/videos/tasks<br/>Idempotency-Key + Native Audio]
  V --> T[Async Poll /v1/tasks/:id<br/>Muse Video 2 · Seedance 2.6]
  T --> MP4[Finished MP4 Ad<br/>Web Studio or CLI]
```

---

## CLI & Coding Agent Usage

Start with the zero-cost `--demo --dry-run` command first, then switch to live rendering when ready:

```bash
# 1. Zero paid API calls (optional public keyless /v1/pricing lookup with local snapshot fallback; writes storyboard JSON plan only)
npm run cli -- \
  --url 'https://aether-audio.example.com/products/studio-pro-anc' \
  --demo --dry-run

# 2. Live render to MP4 (requires BEATAPI_API_KEY in .env.local or shell env)
npm run cli -- \
  --url 'https://store.example.com/products/your-product' \
  --style ugc \
  --model muse-video-2 \
  --aspect 9:16 \
  --resolution 720p \
  --duration 9 \
  --out ./ad.mp4
```

> **Note on `--dry-run`**: `--dry-run` stops before Step 3 video rendering so no video credits are spent. If `BEATAPI_API_KEY` is configured and you omit `--demo`, Steps 1–2 still call BeatAPI `/v1/web/read` and `/v1/chat/completions` to build a live brief and script. Pass `--demo --dry-run` for zero paid API calls (it only performs an optional public keyless `/v1/pricing` lookup with a local snapshot fallback).

Supported flags (unknown flags, incompatible model/resolution pairs such as `muse-video-2` + `1080p`, or missing/invalid values fail fast with a non-zero exit code):
- `--style`: `ugc` | `studio` | `contrast`
- `--model`: `muse-video-2` | `seedance-2.6-flash` | `seedance-2.6`
- `--aspect`: `9:16` | `16:9`
- `--resolution`: `720p` | `1080p`
- `--duration`: integer `6`–`15` seconds

**Using with Claude Code, Codex, Cursor, or OpenClaw?** Point your coding agent to [BeatAPI Agent SKILL.md](https://beatapi.io/SKILL.md) for Search → Inspect → Run capability discovery alongside this CLI.

---

## Supported Video & Creative Models

| Model | Role in Workflow | Audio | API Docs |
| --- | --- | --- | --- |
| `muse-video-2` | Ultra-low-cost performance ad testing (`720p`) | Native speech & sound (`audio_prompt`) | [Muse Video 2 API](https://beatapi.io/muse-video-2-api) |
| `seedance-2.6-flash` | Fast commercial motion with product references (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2.6-api) |
| `seedance-2.6` | Flagship studio cinematography & lighting (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2.6-api) |
| `nano-banana-3` *(optional upstream asset)* | Generate clean studio product reference shots before rendering | — | [Nano Banana 3 API](https://beatapi.io/nano-banana-3-api) |

Pre-render estimates are fetched from `https://api.beatapi.io/v1/pricing`. If any selected model spec is missing or `/v1/pricing` is unreachable, the UI honestly labels the quote as a `Pricing Snapshot` fallback rather than `Live Pricing`. Failed BeatAPI video tasks are refunded automatically (`task.usage.credits_refunded`).

---

## Security, Deployment & Runtime Boundaries

- **Server-only API key & response redaction (app layer)**: `BEATAPI_API_KEY` is read exclusively on the server and in the local CLI — never sent to the browser. Upstream error messages and `code` / `errorCode` fields pass through a sanitizer that redacts the active API key, `Bearer` tokens, and `sk-*` / `beatapi-*` patterns (falling back to `UPSTREAM_ERROR` for unsafe codes).
- **Public Live deployment protection (app layer)**: Never expose an unprotected public server with your `BEATAPI_API_KEY` enabled. Live routes (`/api/extract`, `/api/storyboard`, `/api/render`, `/api/render/[taskId]`) apply an in-process sliding-window rate limit (`20/min` extract & storyboard, `5/min` render) and ignore spoofable `X-Forwarded-For` headers unless you explicitly set `OPEN_VIDEO_ADS_TRUST_PROXY=true` behind a trusted proxy. When `OPEN_VIDEO_ADS_ACCESS_TOKEN` is set, live routes require `X-Access-Token` or `Authorization: Bearer`, and the web UI automatically prompts for it and stores it in `sessionStorage`.
- **Deep SSRF & DNS-pinned redirect protection (app & CLI layer)**: Product URLs and HTTPS `reference_images` undergo syntax validation plus DNS A/AAAA public-IP verification. Direct CLI media downloads use Node native `http`/`https` with a custom `lookup` callback pinned to the already-validated public IP (preserving `Host` and TLS SNI `servername`) and `redirect: "manual"` hop-by-hop re-validation. Server-side `/v1/web/read` page fetching is executed by the BeatAPI gateway after this app's preflight URL + DNS check.
- **Idempotency & single-instance memory boundaries**:
  - *This app (single process)*: Holds Demo Mode task state (`src/lib/demo-engine.ts`), a short-lived in-memory idempotency cache (replaying identical requests and returning `HTTP 409 idempotency_conflict` when the same key is reused with a different payload), and the default rate limiter in process memory. That suits local runs and single-instance deployments; multi-instance Serverless platforms (e.g., scaled Vercel Functions) do not share process memory across instances and should front Live rate limiting/idempotency with Redis.
  - *Upstream BeatAPI gateway*: `POST /v1/videos/tasks` receives the same `Idempotency-Key` header for BeatAPI's 24-hour gateway-level replay/conflict enforcement.

---

## Development & Verification

```bash
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit & route test suite
npm run build       # Next.js production build
```

## License

MIT — see [LICENSE](./LICENSE).
