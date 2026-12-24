# open-video-ads

**Turn 1 product URL into 1 native-audio short video ad — with 1 `BEATAPI_API_KEY`.**

`open-video-ads` is an open-source, MIT-licensed Next.js studio and CLI for indie builders, e-commerce brands, and AI growth engineers. Paste any public product page, edit the generated 3-act direct-response storyboard, review the live USD cost estimate before rendering, and output a ready-to-run vertical (`9:16`) or landscape (`16:9`) video ad with native synchronized speech and sound.

> Works out of the box in **Zero-Key Demo Mode** so anyone can test the full 3-step studio locally or on Vercel in 30 seconds — then drop in one `BEATAPI_API_KEY` to switch to live extraction and real native-audio MP4 rendering.

---

## Why 1 BeatAPI Key Replaces 3 Subscriptions

Most AI video-ad pipelines force you to stitch together and fund three separate vendor accounts:

| Pipeline Stage | Typical Multi-Vendor Stack | `open-video-ads` + [BeatAPI](https://beatapi.io) |
| --- | --- | --- |
| **1. Live Web Extraction** | Separate scraping API subscription | `POST /v1/web/read` |
| **2. Storyboard & Copy Engine** | Separate LLM router / provider key | `POST /v1/chat/completions` (OpenAI-compatible) |
| **3. Native-Audio Video Render** | Separate video API + separate voiceover TTS API | `POST /v1/videos/tasks` ([Muse Video 2](https://beatapi.io/muse-video-2-api) / [Seedance 2.6](https://beatapi.io/seedance-2-6-api)) |
| **Billing & Keys** | 3–4 dashboards, 3–4 balances, separate invoices | **1 `BEATAPI_API_KEY` · 1 USD balance · transparent live pricing** |

---

## Architecture

```mermaid
flowchart LR
  U[Product URL] --> S[SSRF Guard<br/>Public HTTP/HTTPS only]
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
  --url "https://store.example.com/products/your-product" \
  --style ugc \
  --model muse-video-2 \
  --aspect 9:16 \
  --duration 9 \
  --out ./ad.mp4

# Preview storyboard + live USD cost without spending video credits
npm run cli -- --url "https://store.example.com/products/your-product" --dry-run

# Force Zero-Key Demo Mode
npm run cli -- --url "https://aether-audio.example.com/products/studio-pro-anc" --demo
```

Supported flags:
- `--style`: `ugc` | `studio` | `contrast`
- `--model`: `muse-video-2` ([docs](https://beatapi.io/muse-video-2-api)) | `seedance-2.6-flash` | `seedance-2.6` ([docs](https://beatapi.io/seedance-2-6-api))
- `--aspect`: `9:16` | `16:9`
- `--resolution`: `720p` | `1080p` (model dependent)
- `--duration`: `6`–`15` seconds

---

## Supported Native-Audio Video Models

| Model ID | Best For | Audio | Docs |
| --- | --- | --- | --- |
| `muse-video-2` | High-volume performance testing at ultra-low per-second cost (`720p`) | Native speech & sound (`audio_prompt`) | [Muse Video 2 API](https://beatapi.io/muse-video-2-api) |
| `seedance-2.6-flash` | Fast commercial motion with product reference consistency (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2-6-api) |
| `seedance-2.6` | Flagship studio cinematography & lighting (`720p` / `1080p`) | Native audio (`generate_audio: true`) | [Seedance 2.6 API](https://beatapi.io/seedance-2-6-api) |

Costs are fetched dynamically from `https://api.beatapi.io/v1/pricing` (with a dated snapshot fallback if offline) and displayed per step before you click **Render**. Actual settled credits appear in `task.usage.credits_settled`; failed BeatAPI video tasks are refunded automatically.

---

## Security & Cost Safeguards

- **Server-only API key**: `BEATAPI_API_KEY` is read exclusively in Next.js server components/route handlers and the local CLI — never bundled or sent to the browser. Upstream error messages are sanitized to redact any accidental token echo.
- **SSRF protection**: `/api/extract` validates every URL before calling BeatAPI, allowing only public `http://` and `https://` hostnames while rejecting `localhost`, private IPv4/IPv6 ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, `::1`, `fc00::/7`), obfuscated numeric IPs, embedded credentials, and `.local`/`.internal` domains.
- **Double-charge protection**: Every video submission carries a deterministic `Idempotency-Key` both in the server-side in-memory deduplication guard and on the BeatAPI `POST /v1/videos/tasks` header, preventing duplicate charges on double-clicks or network retries.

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
- **Seedance 2.6 API**: [https://beatapi.io/seedance-2-6-api](https://beatapi.io/seedance-2-6-api)

## License

MIT — see [LICENSE](./LICENSE).
