# Pull the Plug

> Enter any public URL, unplug its third-party scripts, stylesheets, and APIs in isolated AWS Lambda Chromium workers, and watch what actually breaks.

Built for the **AWS "Amplify Your Ideas" Hackathon** (`#workplace-efficiency`).

## What It Solves

Modern web pages quietly depend on 5 to 25 external origins: CDN scripts, font hosts, payment SDKs, analytics beacons, and widget iframes. When one of those external origins stalls or drops, teams rarely know beforehand whether their site degrades gracefully or breaks checkout completely.

**Pull the Plug** gives engineers and on-call teams a physical circuit-breaker bench:

1. **Discover** every external third-party origin a public page actually requests at runtime.
2. **Calibrate** natural dynamic variance by running two clean baseline passes (`Baseline A` vs `Baseline B`) so rotating banners and animations never masquerade as outages.
3. **Unplug** up to 3 high-priority external origins in parallel inside isolated, SSRF-guarded AWS Lambda Chromium workers.
4. **Inspect** the exact damage with a draggable **Split Wipe**, **Side by Side** comparison, crimson **Pixel Delta Map**, uncaught JS/console error traces, and interactive DOM probe results (`[data-ptp-probe]`).
5. **Persist & Share** every run as a permanent SSR report (`/r/[slug]`) backed by **AWS Amplify Gen 3 Serverless PostgreSQL 17**, plus a cross-site **Third-Party Fragility Index** (`public.origin_verdict_stats`).

## Architecture

```text
Browser Switchboard (Next.js 16 + React 19)
  |
  |  POST /api/experiments   GET /api/experiments/[slug]
  v
AWS Amplify Gen 3 (us-east-1, Basic $0/mo)
  - Next.js SSR Compute + API Routes (@aws-amplifygen3/adapter-nextjs)
  - Serverless PostgreSQL 17 (chaos_runs, chaos_plugs, rate_limits)
  - Row Level Security (public reads via is_public = true; private rate_limits)
  - security_invoker view: public.origin_verdict_stats
  - Keyless SigV4 service_role server writes (fromNodeProviderChain)
  - Server-side secrets: CHAOS_WORKER_URL, CHAOS_WORKER_SECRET
  |
  |  HMAC-SHA256 signed parallel fan-out (Pass A -> Baseline B + up to 3 Unplug passes)
  v
AWS Lambda Chaos Worker (us-east-1, nodejs22.x, 512 MB Free Plan cap)
  - Single-pass lean @sparticuz/chromium (SwiftShader disabled, 960x540 JPEG)
  - Full-chain DNS + IPv4/IPv6 SSRF guard on every navigation & sub-request
  - Blocks IMDS (169.254.169.254), loopback, RFC1918, IPv4-mapped IPv6, file://
  - Computes DOM, broken-image, console, pageerror, and interactive probe evidence
```

## Verified Benchmark Evidence

All measurements below are verbatim outputs stored in `docs/proof/`:

### 1. Local Controlled Multi-Origin Fixture (`docs/proof/local-poc-benchmark.json`)

| Test | Result | Key Measurement |
| --- | --- | --- |
| SSRF Guard Unit Tests | **10 / 10 PASS** | Blocks IMDS, loopback, RFC1918, IPv6, IPv4-mapped IPv6, `file:`, embedded creds |
| RoastLab Checkout (10 runs) | **10 / 10 (100%)** | P50 `8.12s`, P95 `8.26s`, avg clock noise `0.01%` |
| Unplug `payments` SDK | `CRITICAL_OUTAGE` | `0.07%` pixel diff, **caught by functional probe + uncaught TypeError** |
| Unplug `assets` CDN | `DEGRADED` | `96.56%` net visual diff + `1` broken image, checkout still works |
| Unplug `analytics` beacon | `RESILIENT` | `0.00%` net visual diff, `0` new page errors |

### 2. Cloud AWS Lambda 512 MB Fan-Out Benchmark (`docs/proof/cloud-lambda-poc.json`)

| Test | Result | Key Measurement |
| --- | --- | --- |
| Cloud Auth & SSRF Tests | **5 / 5 PASS** | Missing/invalid HMAC -> `401`; IMDS / `127.0.0.1` / `localhost` -> `400 SSRF_BLOCKED` |
| Public Fan-Out (`python.org` + `MDN`, 10 runs) | **10 / 10 (100%)** | Warm full fan-out P50 **`10.1s`**, P95 **`22.2s`** (cold start included) |
| Avg Single-Pass Payload (with JPEG) | **`88.4 KB`** | 68x below Lambda's 6 MB response limit |
| CloudWatch Health (49 invocations) | **`0` errors** | Min `160 MB`, Median `502 MB`, Max `504 MB` inside `512 MB` Free Plan cap |
| Real `python.org` verdicts (5/5 identical) | Consistent | `donate.python.org` -> `DEGRADED` (`25.35%` net diff); `ajax.googleapis.com` & `analytics.python.org` -> `RESILIENT` |

## Hosted Multi-Origin Lab Target

Visit `/lab/roastlab` on the deployed app for a standalone, challenge-free checkout page mounting 3 real public external origins:

1. `cdn.jsdelivr.net` (`dayjs` runtime dependency used during checkout confirmation -> `CRITICAL_OUTAGE` when unplugged)
2. `cdnjs.cloudflare.com` (Bulma stylesheet controlling layout & theme -> `DEGRADED` when unplugged)
3. `fonts.googleapis.com` (optional typography with graceful fallback -> `RESILIENT` when unplugged)

## Running Cost

- **AWS Amplify Gen 3 (`Basic` plan)**: **`$0.00/month`** (up to 25 apps, 2 backends, 100 GB transfer, overages disabled).
- **AWS Lambda (`512 MB`, `x86_64`)**: **`$0.00/month`** within AWS Lambda Always Free (1,000,000 requests and 400,000 GB-seconds/month). Postgres-backed rate limits cap live runs at 10/IP/hour and 80/day globally (~12,000 invocations/month max, well under 2% of the free tier).
- **External LLM APIs**: None (`$0.00/month`).
- **Safety Guardrail**: `$1.00/month` AWS Budgets email alert (`pull-the-plug-1usd-guardrail`) active at 80% actual / 100% forecasted spend.

## Proof of AWS Agent Toolkit Usage

See [docs/proof/agent-toolkit-log.md](docs/proof/agent-toolkit-log.md) for verbatim CLI outputs proving installation and usage of the official **`aws-amplify` (v3)** skill via `aws agent-toolkit add-skill --skill-name aws-amplify`.

## Local Development & Deployment

### Prerequisites
- Node.js 22.12+ and npm
- AWS CLI v2.43+ (`aws --version` verified on `2.44.8`)
- Docker or Finch (optional for `aws amplifygen3 local run`; cloud `preview` works without Docker)

### Run Locally (UI + Cloud Lambda Worker)
```bash
npm install
npm run typecheck
npm run build
# Set CHAOS_WORKER_URL and CHAOS_WORKER_SECRET in your shell or .env.local (never commit)
npm run dev
```

### Deploy to AWS Amplify Gen 3
```bash
aws amplifygen3 create --name pull-the-plug --region us-east-1
aws amplifygen3 var set CHAOS_WORKER_URL --secret --app pull-the-plug -e preview --region us-east-1
aws amplifygen3 var set CHAOS_WORKER_SECRET --secret --app pull-the-plug -e preview --region us-east-1
aws amplifygen3 deploy --app pull-the-plug --region us-east-1
```

## Security Model
- `CHAOS_WORKER_URL` and `CHAOS_WORKER_SECRET` live strictly in server-side Amplify Gen 3 secrets (never `NEXT_PUBLIC_*`).
- Every Lambda invocation validates an `X-PTP-Signature` HMAC-SHA256 digest with `crypto.timingSafeEqual`.
- Both the Next.js API route and the Lambda Playwright route interceptor enforce DNS-resolved IPv4/IPv6 SSRF protection on entry URLs, redirects, and every sub-resource request.
- Every Postgres table in `public` enables Row Level Security with explicit grants; `public.rate_limits` has zero `anon`/`authenticated` grants; `public.origin_verdict_stats` uses `WITH (security_invoker = true)`.

## License

MIT License. Copyright (c) 2026 Yefan Tao. See [LICENSE](LICENSE).
