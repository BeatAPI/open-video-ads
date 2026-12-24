# open-video-ads

**Turn 1 product URL into 1 native-audio short video ad — with 1 `BEATAPI_API_KEY`.**

`open-video-ads` is an open-source, MIT-licensed Next.js studio and CLI for indie builders, e-commerce brands, and AI growth engineers. Paste any public product page, edit the generated 3-act direct-response storyboard, review the live USD cost estimate before rendering, and output a ready-to-run vertical (`9:16`) or landscape (`16:9`) video ad with native synchronized speech and sound.

> Works out of the box in **Zero-Key Demo Mode** so anyone can test the full 3-step studio locally or on a single-instance preview in 30 seconds — then drop in one `BEATAPI_API_KEY` to switch to live extraction and real native-audio MP4 rendering.

---

## Why 1 BeatAPI Key Replaces 3 Subscriptions

Most AI video-ad pipelines force you to stitch together and fund three separate vendor accounts:

| Pipeline Stage | Typical Multi-Vendor Stack | `open-video-ads` + [BeatAPI](https://beatapi.io) |
| --- | --- | --- |
| **1. Live Web Extraction** | Separate scraping API subscription | `POST /v1/web/read` |
| **2. Storyboard & Copy Engine** | Separate LLM router / provider key | `POST /v1/chat/completions` (OpenAI-compatible) |
| **3. Native-Audio Video Render** | Separate video API + separate voiceover TTS API | `POST /v1/videos/tasks` ([Muse Video 2](https://beatapi.io/muse-video-2-api) / [Seedance 2.6](https://beatapi.io/seedance-2.6-api)) |
| **Billing & Keys** | 3–4 dashboards, 3–4 balances, separate invoices | **1 `BEATAPI_API_KEY` · 1 USD balance · transparent live pricing** |

---

## Architecture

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

## 30-Second Quick Start

```bash
git clone https://github.com/BeatAPI/open-video-ads.git
cd open-video-ads
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

- **Zero-Key Demo Mode (default)**: Without `BEATAPI_API_KEY`, you can test the 3 built-in sample products or paste any public product URL, edit all 3 storyboard acts, inspect live pricing from `https://api.beatapi.io/v1/pricing`, and play the interactive 3-act motion preview.
- **Live Mode**: Copy `.env.example` to `.env.local` and set your key from [beatapi.io](https://beatapi.io):

```bash
cp .env.example .env.local
# Edit .env.local and set BEATAPI_API_KEY=...
npm run dev
```

---

## CLI Usage (for Developers & Coding Agents)

Generate video ads straight from your terminal or agent workflows:

```bash
# Live render to MP4 (requires BEATAPI_API_KEY in .env.local or shell env)
npm run cli -- \
  --url 'https://store.example.com/products/your-product' \
  --style ugc \
  --model muse-video-2 \
  --aspect 9:16 \
  --duration 9 \
  --out ./ad.mp4

# Preview storyboard + live USD cost without spending video credits
npm run cli -- --url 'https://store.example.com/products/your-product' --dry-run

# Force Zero-Key Demo Mode
npm run cli -- --url 'https://aether-audio.example.com/products/studio-pro-anc' --demo
```

Supported flags:
- `--style`: `ugc` | `studio` | `contrast`
- `--model`: `muse-video-2` ([docs](https://beatapi.io/muse-video-2-api)) | `seedance-2.6-flash` | `seedance-2.6` ([docs](https://beatapi.io/seedance-2.6-api))
- `--aspect`: `9:16` | `16:9`
- `--resolution`: `720p` | `1080p` (model dependent)
- `--duration`: `6`–`15` seconds

---

## Supported Native-Audio Video Models

| Model ID | Best For | Audio | Docs |
| --- | --- | --- | --- |
| `muse-video-2` | High-volume performance testing at ultra-low per-second cost (`720p`) | Native speech & sound (`audio_prompt`) | [Muse Video 2 API](https://beatapi.io/muse-video-2-api) |
| `seedance-2.6-flash` | Fast commercial motion with product reference consistency (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2.6-api) |
| `seedance-2.6` | Flagship studio cinematography & lighting (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2.6-api) |

Costs are fetched dynamically from `https://api.beatapi.io/v1/pricing` (with a dated snapshot fallback if offline) and displayed per step before you click **Render**. Actual settled credits appear in `task.usage.credits_settled`; failed BeatAPI video tasks are refunded automatically.

---

## Security, Deployment & Runtime Boundaries

- **Server-only API key & response redaction (app layer)**: `BEATAPI_API_KEY` is read exclusively on the server and in the local CLI — never sent to the browser. Upstream error messages and `code` / `errorCode` fields pass through a sanitizer that redacts the active API key, `Bearer` tokens, and `sk-*` / `beatapi-*` patterns (falling back to `UPSTREAM_ERROR` for unsafe codes).
- **Public Live deployment protection (app layer)**: Never expose an unprotected public server with your `BEATAPI_API_KEY` enabled. Live routes (`/api/extract`, `/api/storyboard`, `/api/render`, `/api/render/[taskId]`) apply an in-process sliding-window rate limit (`20/min` extract & storyboard, `5/min` render) and ignore spoofable `X-Forwarded-For` headers by default unless you explicitly opt in with `OPEN_VIDEO_ADS_TRUST_PROXY=true` behind a trusted proxy. When `OPEN_VIDEO_ADS_ACCESS_TOKEN` is set, live routes require `X-Access-Token` or `Authorization: Bearer`, and the web UI automatically prompts for it and keeps it in browser `sessionStorage`.
- **Deep SSRF & DNS-pinned redirect protection (app & CLI layer)**: Product URLs and HTTPS `reference_images` undergo syntax validation plus DNS A/AAAA public-IP verification. Direct CLI media downloads use Node native `http`/`https` with a custom `lookup` callback pinned to the already-validated public IP (with `Host` and TLS SNI `servername` preserved) and `redirect: "manual"` hop-by-hop re-validation to block DNS rebinding (TOCTOU) and private redirects. Note that server-side `/v1/web/read` page fetching itself is executed by the BeatAPI gateway after this app's preflight URL + DNS check.
- **Idempotency boundaries (app layer vs. BeatAPI gateway)**:
  - *This app (single process)*: Maintains a short-lived in-memory deduplication table keyed by `Idempotency-Key` + canonical payload hash (replaying identical requests and returning `HTTP 409 idempotency_conflict` when the same key is reused with a different payload). This local guard only scopes to one Node process.
  - *Upstream BeatAPI gateway*: `POST /v1/videos/tasks` receives the same `Idempotency-Key` header for BeatAPI's 24-hour gateway-level replay/conflict enforcement and automatic failed-task credit refunds.
- **Single-instance in-memory state boundary**: Demo Mode task state (`src/lib/demo-engine.ts`), the local idempotency cache, and the default rate limiter live in process memory. That works cleanly for local runs and single-instance deployments; on scaled multi-instance Serverless platforms (e.g., Vercel Functions), Demo Mode polling across different instances is not guaranteed to share memory, and production multi-instance Live deployments should front rate limiting/idempotency with a shared store such as Redis.

---

## Development & Verification

```bash
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit test suite
npm run build       # Next.js production build
```

---

## Resources

- **BeatAPI Home**: [https://beatapi.io](https://beatapi.io)
- **Developer Docs**: [https://beatapi.io/docs](https://beatapi.io/docs)
- **Muse Video 2 API**: [https://beatapi.io/muse-video-2-api](https://beatapi.io/muse-video-2-api)
- **Seedance 2.6 API**: [https://beatapi.io/seedance-2.6-api](https://beatapi.io/seedance-2.6-api)

## License

MIT — see [LICENSE](./LICENSE).
