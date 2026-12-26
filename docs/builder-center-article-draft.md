# Pull the Plug: Unplugging the Web's Third-Party Dependencies Inside 512 MB Free-Plan Lambda and AWS Amplify Gen 3

**Category:** `#workplace-efficiency`  
**Live App:** `[LIVE_AMPLIFY_URL]` *(pending AWS Amplify Gen 3 Basic plan quota sync)*  
**GitHub Repository:** `https://github.com/kittenlabsxrm-web/pull-the-plug`  
**Demo Video:** `[YOUTUBE_DEMO_URL]`  

## What I Built and Why It Matters

Every frontend engineer knows this nightmare: your own servers return HTTP 200, CloudWatch looks calm, and yet customers cannot finish checkout because one external CDN script, font host, or telemetry widget silently failed. Most production pages now pull resources from 5 to 25 external origins, yet teams rarely test what actually breaks when one of those origins disappears.

I built **Pull the Plug** for web engineers, release owners, and on-call developers who want hard runtime evidence instead of hand-waving about third-party risk. You paste any public URL, wait roughly 10 seconds, and land on an industrial circuit-breaker switchboard. Every detected external origin becomes a physical ON/OFF breaker switch. Flip one off and inspect the real damage using:

- A draggable **Split Wipe** curtain comparing Normal vs Unplugged renders
- A **Side by Side** layout view
- A client-side **Pixel Delta Map** highlighting changed regions in crimson
- **Uncaught JS error and console traces**, broken image counts, and interactive DOM probe outcomes (`[data-ptp-probe]`)
- A permanent shareable SSR report (`/r/[slug]`) stored in **AWS Amplify Gen 3 Serverless PostgreSQL 17**, feeding a live cross-site **Third-Party Fragility Index** (`public.origin_verdict_stats`)

No login wall blocks visitors from exploring saved runs or testing a public URL, and zero external LLM APIs are required.

## Architecture on AWS Amplify Gen 3 + Lambda

Pull the Plug splits control plane and browser isolation cleanly:

1. **Amplify Gen 3 (`amplify.jsonc`, Next.js 16.5.3 + Serverless PostgreSQL 17)** serves the switchboard UI, SSR report permalinks (`/r/[slug]`), hosted chaos lab target (`/lab/roastlab`), and API routes (`/api/experiments`). All database tables live in `public` with explicit `GRANT`s and Row Level Security enabled. Private rate limiting lives in `public.rate_limits` with zero public grants, accessed server-side via keyless SigV4 `service_role` authentication.
2. **AWS Lambda (`pull-the-plug-chaos-worker`, `nodejs22.x`, `512 MB`)** runs isolated single-pass headless Chromium jobs behind an HMAC-SHA256 verified Function URL. Both the Amplify API route and the Lambda Playwright route interceptor enforce full-chain DNS + IPv4/IPv6 SSRF protection across entry URLs, redirects, and every sub-resource request (blocking IMDS `169.254.169.254`, loopback, RFC1918, IPv4-mapped IPv6, `file://`, and embedded credentials).
3. **2-Stage Parallel Fan-Out**: Stage 1 runs `Baseline A` to capture the normal render and discover external origins. Stage 2 fires `Baseline B` plus up to 3 unplugged passes **concurrently** via `Promise.all`. Pixel diffing runs back in Amplify Gen 3 SSR using pure-JS `jpeg-js` + `pixelmatch`.

## Two Engineering "Aha" Moments

### Aha #1: Visual Diff Alone Lies (Both Ways)

My first assumption was that pixel diffing unplugged screenshots would spot broken dependencies. Our controlled **RoastLab Checkout** fixture proved that assumption wrong in two ways on the very first 10-run benchmark:

- When we unplugged the `payments` SDK, the screenshot changed by only **`0.07%`**. Visually, the checkout page looked almost identical. Only clicking the **Complete Order** button via `[data-ptp-probe]` revealed the truth: an uncaught `TypeError: Cannot read properties of undefined (reading 'charge')` broke checkout completely. That is a **`CRITICAL_OUTAGE`**, not a pass.
- Conversely, when we tested **`https://developer.mozilla.org/en-US/docs/Web/HTML`** on live AWS Lambda, natural variance from rotating page elements produced **`1.11%` to `12.78%` pixel drift** between two completely healthy baseline loads (`Baseline A` vs `Baseline B`). Without baseline calibration, a naive pixel differ would falsely blame a harmless telemetry endpoint for a broken layout.

That discovery shaped the verdict engine: **every run takes two clean baselines**, subtracts `naturalNoiseDiffPct` to compute `netVisualImpactPct`, and explicitly classifies high-drift pages with zero functional errors as **`NOISY_INCONCLUSIVE`** instead of manufacturing false outage alarms.

### Aha #2: Fitting Headless Chromium Chaos Testing Inside 512 MB Free-Plan Lambda

On my brand-new AWS Free (6 months) account, creating the Lambda worker at `2048 MB` failed immediately with a hard plan constraint: `MemorySize must have value less than or equal to 512`.

At `512 MB`, my first deployment ran all 5 passes (Baseline A, Baseline B, and 3 unplugs) inside a single invocation using PNG screenshots and `pixelmatch` inside Lambda. CloudWatch Logs told the exact story:

- MDN: `Max Memory Used: 504 MB` (`Runtime.NodeJsExit`)
- Wikipedia: `Max Memory Used: 505 MB` (`Runtime.NodeJsExit`)
- Python.org: `Max Memory Used: 505 MB` (`page.screenshot` timed out after 10s)
- AWS Amplify page: `Max Memory Used: 512 MB` (`page.screenshot` timed out after 10s)

Inspecting `@sparticuz/chromium`'s source revealed that default `graphicsMode = true` extracts `swiftshader.tar.br` (software Vulkan WebGL) and launches with `--window-size=1920,1080` and a 32 MB disk cache. Four targeted cuts turned failure into a 100% pass rate without spending a dime or upgrading Lambda memory:

1. **Single-pass fan-out**: One Chromium page load per Lambda invocation, orchestrated in parallel from Amplify Gen 3 SSR.
2. **Disable SwiftShader**: `sparticuz.setGraphicsMode = false` plus `--disable-gpu`, `--disable-software-rasterizer`, and `--js-flags=--max-old-space-size=96`.
3. **Right-size screenshots**: `960x540` viewport with JPEG (`quality: 68`) instead of `1280x720` PNG.
4. **Move diffing out of Lambda**: Removed `pngjs` and `pixelmatch` from the Lambda ZIP (`69.12 MB` POSIX archive) and ran `jpeg-js` + `pixelmatch` on the Amplify SSR side.

The result across 10 real multi-origin public fan-out runs (`python.org` and `developer.mozilla.org`):

- **10/10 (100%) success rate**
- **P50 wall-clock time: `10.1s`** (warm runs `9.4s` to `11.0s`; cold start included P95 `22.2s`)
- **Average single-pass response payload (including JPEG): `88.4 KB`** (68x below Lambda's 6 MB limit)
- **49 Lambda invocations, `0` errors** in CloudWatch Logs
- **Identical `python.org` verdicts 5/5 times**: unplugging `donate.python.org` triggered **`DEGRADED` (`25.35%` net visual diff)** as the entire PSF donation banner vanished, while `ajax.googleapis.com` and `analytics.python.org` stayed **`RESILIENT`**

## Community Tip: Using the Official `aws-amplify` v3 Skill

Installing the official **`aws-amplify` (v3)** skill through the AWS Agent Toolkit (`aws agent-toolkit add-skill --skill-name aws-amplify --region us-east-1`, verbatim log in `docs/proof/agent-toolkit-log.md`) saved hours of trial and error on Amplify Gen 3 patterns that differ sharply from Gen 2 and Supabase:

- **Keyless SigV4 `service_role` in `scoped` mode**: Server routes call `createClientFromEnv({ awsCredentialsProvider: fromNodeProviderChain() })` lazily inside request handlers (never at module scope, otherwise `next build` fails when env vars are unset locally). No secret database key ever ships to the browser.
- **SQL views must be `WITH (security_invoker = true)`** so PostgreSQL enforces caller RLS on `public.origin_verdict_stats`, and every new table in `public` needs explicit `GRANT`s alongside `ENABLE ROW LEVEL SECURITY` or PostgREST returns `42501`.
- **Secrets via stdin pipe**: `aws amplifygen3 var set CHAOS_WORKER_SECRET --secret` keeps credentials out of `amplify.jsonc` and shell history, and Next.js adapter builds require `next >= 15.5.15 < 16` or **`>= 16.2.0`** (we ship on `16.5.3`).

## Lessons Learned and What I Would Do Differently

- **Expect bot walls on public chaos testing**: `https://www.w3.org/` returned HTTP `403` cleanly during our Lambda probe. Surfacing bot blocks honestly beats guessing or trying to bypass them, and shipping a hosted 3-origin target lab (`/lab/roastlab`) guarantees anyone can verify `CRITICAL_OUTAGE`, `DEGRADED`, and `RESILIENT` deterministically.
- **Mind the `512 MB` headroom**: Even with SwiftShader disabled, CloudWatch reported `MEDIAN 502 MB` and `MAX 504 MB` across 49 invocations. It passed with zero errors, but adding a single automatic retry on transient `502`/`503` responses (and running at `1024 MB` on a Paid AWS plan if traffic grows) gives much healthier headroom for heavy JavaScript SPAs.
- **Account quota gotcha on brand-new AWS Free accounts**: Even after AWS Notifications confirmed our `$0/month` Amplify Basic plan activated (up to 25 apps, 2 backends), all five `amplifygen3` Service Quotas stayed initialized at `0.0` (`L-437F4782`, `L-738850BC`, `L-7E47F9D1`, `L-20CC3CA3`, `L-57ECCF23`). Check quotas on Day 1 instead of deployment night!

## Real Running Cost

| Component | Tier | Monthly Cost |
| --- | --- | --- |
| AWS Amplify Gen 3 Hosting + SSR + Postgres 17 | Basic plan (overages disabled) | **`$0.00`** |
| AWS Lambda (`512 MB`, `x86_64`, rate-capped) | Always Free (1M req / 400k GB-s) | **`$0.00`** |
| S3 deployment artifact (`69.12 MB`) | Free Tier (5 GB) | **`$0.00`** |
| External LLM APIs | None | **`$0.00`** |
| **Total** | | **`$0.00 / month`** |

With Postgres-backed rate limits capped at 10 runs/IP/hour and 80 runs/day globally (at most 5 Lambda invocations per run = ~12,000 invocations/month peak), total compute stays around 1.2% of Lambda's permanent Always Free allowance. An AWS Budgets email alert (`pull-the-plug-1usd-guardrail`) also watches for any spend above `$0.80` forecasted/actual.

## Links

- **Live App:** `[LIVE_AMPLIFY_URL]`
- **GitHub Repository:** `https://github.com/kittenlabsxrm-web/pull-the-plug`
- **Demo Video (< 3 min):** `[YOUTUBE_DEMO_URL]`
- **Agent Toolkit Proof:** `https://github.com/kittenlabsxrm-web/pull-the-plug/blob/main/docs/proof/agent-toolkit-log.md`
- **Cloud Lambda Benchmark Proof:** `https://github.com/kittenlabsxrm-web/pull-the-plug/blob/main/docs/proof/cloud-lambda-poc.json`
