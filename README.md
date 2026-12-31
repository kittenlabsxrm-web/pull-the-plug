# Pull the Plug

> Enter any public URL, unplug its third-party scripts, stylesheets, and APIs in isolated AWS Lambda Chromium workers, and watch what actually breaks.

Built for the **AWS "Amplify Your Ideas" Hackathon** (`#workplace-efficiency`).

- **Live App:** [https://main.d3pnlmdv55ofib.amplifyapp.com](https://main.d3pnlmdv55ofib.amplifyapp.com)
- **Hosted Chaos Lab Target:** [https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab](https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab)
- **Health Check:** [https://main.d3pnlmdv55ofib.amplifyapp.com/api/health](https://main.d3pnlmdv55ofib.amplifyapp.com/api/health)
- **Demo Video (under 3 min):** [https://youtu.be/1Z_SbfyeWYA](https://youtu.be/1Z_SbfyeWYA)
- **AWS Builder Center Hackathon Entry:** [Pull the Plug on AWS Builder Center](https://builder.aws.com/project/3O074vCGXBVdses31HB3jnsfTz9/pull-the-plug-industrial-third-party-chaos-bench-on-aws-amplify)
- **AWS Builder Center Article:** [Unplugging Third-Party Web Dependencies Inside 512 MB Free-Plan Lambda and AWS Amplify Gen 2](https://builder.aws.com/content/3OELcUFxeA53YKb2TeNCXDiaja2/pull-the-plug-unplugging-third-party-web-dependencies-inside-512-mb-free-plan-lambda-and-aws-amplify-gen-2)

## What It Solves

Modern web pages quietly depend on 5 to 25 external origins: CDN scripts, font hosts, payment SDKs, analytics beacons, and widget iframes. When one of those external origins stalls or drops, teams rarely know beforehand whether their site degrades gracefully or breaks checkout completely.

**Pull the Plug** gives engineers and on-call teams a physical circuit-breaker bench:

1. **Discover** every external third-party origin a public page actually requests at runtime.
2. **Calibrate** natural dynamic variance by running two clean baseline passes (`Baseline A` vs `Baseline B`) so rotating banners and animations never masquerade as outages.
3. **Unplug** up to 3 high-priority external origins in parallel inside isolated, SSRF-guarded AWS Lambda Chromium workers.
4. **Inspect** the exact damage with a draggable **Split Wipe**, **Side by Side** comparison, crimson **Pixel Delta Map**, uncaught JS/console error traces, and interactive DOM probe results (`[data-ptp-probe]`).
5. **Persist & Share** every run as a permanent SSR report (`/r/[slug]`) backed by **AWS Amplify Gen 2 Data (AppSync + DynamoDB)**, plus a cross-site **Third-Party Fragility Index** aggregated across all public runs.

## Architecture

```text
Browser Switchboard (Next.js 16 + React 19)
  |
  |  POST /api/experiments   GET /api/experiments/[slug]
  v
AWS Amplify Gen 2 Hosting + Backend (us-east-1)
  - Next.js 16.5.3 SSR Compute + API Routes (amplify.yml .env.production bridge)
  - AppSync GraphQL API + DynamoDB (ChaosRun, ChaosPlug, RateLimit models + GSIs)
  - CDK Aspect in amplify/backend.ts clamping helper Lambdas to 512 MB (Free Plan cap)
  - Live cross-site Fragility Index aggregated from metadata-only GSI/table scans
  - Branch environment variables: CHAOS_WORKER_URL, CHAOS_WORKER_SECRET, Node 22
  |
  |  HMAC-SHA256 signed parallel fan-out (Pass A -> Baseline B + up to 3 Unplug passes)
  v
AWS Lambda Chaos Worker (us-east-1, nodejs22.x, 512 MB Free Plan cap)
  - Single-pass lean @sparticuz/chromium (SwiftShader disabled, 960x540 JPEG)
  - Full-chain DNS + IPv4/IPv6 SSRF guard on every navigation & sub-request
  - Blocks IMDS (169.254.169.254), loopback, RFC1918, IPv4-mapped IPv6, file://
  - Computes DOM, broken-image, console, pageerror, and interactive probe evidence
```

## Verified Production & Benchmark Evidence

### 1. Live Production Runs on AWS Amplify Gen 2 (`https://main.d3pnlmdv55ofib.amplifyapp.com`)

| Featured Run | Permalink | Noise Floor | Key Verdicts |
| --- | --- | --- | --- |
| **RoastLab Checkout** | `/r/main-d3pnlmdv55ofib-amplif-db02e3` | `0.01%` | `cdn.jsdelivr.net` -> **`CRITICAL_OUTAGE`** (`13.29%`, `#order-confirm` probe failed); `cdnjs.cloudflare.com` -> **`DEGRADED`** (`25.58%`); `fonts.googleapis.com` -> **`COSMETIC_SHIFT`** (`3.73%`) |
| **www.python.org** | `/r/www-python-org-99da7e` | `0.00%` | `10.16s` warm fan-out; `donate.python.org` -> **`DEGRADED`** (`25.35%`); `ajax.googleapis.com` & `analytics.python.org` -> **`RESILIENT`** (`0.00%`) |
| **MDN Web Docs** | `/r/developer-mozilla-org-4e8865` | `4.57%` (noisy) | `10.74s` fan-out; `incoming.telemetry.mozilla.org` -> **`RESILIENT`** (`0.00%`) |

End-to-end live browser verification confirmed `0` console errors and `0` failed network requests across SSR load, Split Wipe, Diff Map, Fragility Index (`7` origins), and `/r/[slug]` navigation.

### 2. Local Controlled Multi-Origin Fixture (`docs/proof/local-poc-benchmark.json`)

| Test | Result | Key Measurement |
| --- | --- | --- |
| SSRF Guard Unit Tests | **10 / 10 PASS** | Blocks IMDS, loopback, RFC1918, IPv6, IPv4-mapped IPv6, `file:`, embedded creds |
| RoastLab Checkout (10 runs) | **10 / 10 (100%)** | P50 `8.12s`, P95 `8.26s`, avg clock noise `0.01%` |
| Unplug `payments` SDK | `CRITICAL_OUTAGE` | `0.07%` pixel diff, **caught by functional probe + uncaught TypeError** |
| Unplug `assets` CDN | `DEGRADED` | `96.56%` net visual diff + `1` broken image, checkout still works |
| Unplug `analytics` beacon | `RESILIENT` | `0.00%` net visual diff, `0` new page errors |

### 3. Cloud AWS Lambda 512 MB Fan-Out Benchmark (`docs/proof/cloud-lambda-poc.json`)

| Test | Result | Key Measurement |
| --- | --- | --- |
| Cloud Auth & SSRF Tests | **5 / 5 PASS** | Missing/invalid HMAC -> `401`; IMDS / `127.0.0.1` / `localhost` -> `400 SSRF_BLOCKED` |
| Public Fan-Out (`python.org` + `MDN`, 10 runs) | **10 / 10 (100%)** | Warm full fan-out P50 **`10.1s`**, P95 **`22.2s`** (cold start included) |
| Avg Single-Pass Payload (with JPEG) | **`88.4 KB`** | 68x below Lambda's 6 MB response limit |
| CloudWatch Health (49 invocations) | **`0` errors** | Min `160 MB`, Median `502 MB`, Max `504 MB` inside `512 MB` Free Plan cap |
| Real `python.org` verdicts (5/5 identical) | Consistent | `donate.python.org` -> `DEGRADED` (`25.35%` net diff); `ajax.googleapis.com` & `analytics.python.org` -> `RESILIENT` |

## Hosted Multi-Origin Lab Target

Visit [/lab/roastlab](https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab) for a standalone, challenge-free checkout page mounting 3 real public external origins:

1. `cdn.jsdelivr.net` (`dayjs` runtime dependency used during checkout confirmation -> **`CRITICAL_OUTAGE`** when unplugged)
2. `cdnjs.cloudflare.com` (Bulma stylesheet controlling layout & theme -> **`DEGRADED`** when unplugged)
3. `fonts.googleapis.com` (optional typography -> **`COSMETIC_SHIFT`** when unplugged)

## Running Cost

- **AWS Amplify Hosting + SSR + AppSync + DynamoDB**: **`$0.00/month`** within AWS Free Tier & promotional credits on the Free (6 months) account plan.
- **AWS Lambda (`512 MB`, `x86_64`)**: **`$0.00/month`** within AWS Lambda Always Free (1,000,000 requests and 400,000 GB-seconds/month). DynamoDB-backed rate limits cap live runs at 10/IP/hour and 80/day globally (~12,000 invocations/month max, well under 2% of the free tier).
- **External LLM APIs**: None (`$0.00/month`).
- **Safety Guardrail**: `$1.00/month` AWS Budgets email alert (`pull-the-plug-1usd-guardrail`) active at 80% actual / 100% forecasted spend.

## Proof of AWS Agent Toolkit Usage

See [docs/proof/agent-toolkit-log.md](docs/proof/agent-toolkit-log.md) for verbatim CLI outputs proving installation and usage of the official **`aws-amplify` (v3)** skill via `aws agent-toolkit add-skill --skill-name aws-amplify` (which guided both the initial Gen 3 prototype and the clean Gen 2 production deployment).

## Local Development & Deployment

### Prerequisites
- Node.js 22+ and npm
- AWS CLI v2.43+ (`aws --version` verified on `2.44.8`)

### Run Locally (UI + Cloud Lambda Worker)
```bash
npm install
npm run typecheck
npx tsc -p amplify/tsconfig.json --noEmit
npm run build
# Set CHAOS_WORKER_URL and CHAOS_WORKER_SECRET in your shell or .env.local (never commit)
npm run dev
```

### Deploy to AWS Amplify Gen 2 Hosting
1. Bootstrap CDK in your target region once:
   ```bash
   npx cdk bootstrap aws://<ACCOUNT_ID>/us-east-1
   ```
2. Connect the repository in **AWS Amplify Hosting** (`us-east-1`, branch `main`). `amplify.yml` runs `npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID`, injects `AMPLIFY_DATA_URL` / `AMPLIFY_DATA_API_KEY` and worker secrets into `.env.production` for Next.js SSR, and deploys `.next`.
3. Set branch environment variables (`CHAOS_WORKER_URL`, `CHAOS_WORKER_SECRET`, and `_LIVE_UPDATES=[{"pkg":"node","type":"nvm","version":"22"}]`) in Amplify Console or via `aws amplify update-branch`.

## Security Model
- `CHAOS_WORKER_URL` and `CHAOS_WORKER_SECRET` live strictly in server-side Amplify Hosting environment variables (never `NEXT_PUBLIC_*`).
- Every Lambda invocation validates an `X-PTP-Signature` HMAC-SHA256 digest with `crypto.timingSafeEqual`.
- Both the Next.js API route and the Lambda Playwright route interceptor enforce DNS-resolved IPv4/IPv6 SSRF protection on entry URLs, redirects, and every sub-resource request.
- `RateLimit` is accessed strictly server-side from Next.js API routes; `amplify_outputs.json` and `.secrets/` are gitignored and never committed.

## License

MIT License. Copyright (c) 2026 Yefan Tao. See [LICENSE](LICENSE).
