# Pull the Plug: Unplugging Third-Party Web Dependencies Inside 512 MB Free-Plan Lambda and AWS Amplify Gen 2

**Category:** `#workplace-efficiency`  
**Live App:** https://main.d3pnlmdv55ofib.amplifyapp.com  
**Hosted Lab Target:** https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab  
**GitHub Repository:** https://github.com/kittenlabsxrm-web/pull-the-plug  
**Demo Video:** https://youtu.be/1Z_SbfyeWYA  

## What I Built and Why It Matters

Every frontend engineer knows this nightmare: your own servers return HTTP 200, CloudWatch looks calm, and yet customers cannot finish checkout because one external CDN script, font host, or telemetry widget silently failed. Most production pages now pull resources from 5 to 25 external origins, yet teams rarely test what actually breaks when one of those origins disappears.

I built **Pull the Plug** for web engineers, release owners, and on-call developers who want hard runtime evidence instead of guesswork about third-party risk. You paste any public URL, wait roughly 10 seconds, and land on an industrial circuit-breaker switchboard. Every detected external origin becomes a physical ON/OFF breaker switch. Flip one off and inspect the real damage using:

- A draggable **Split Wipe** curtain comparing Normal vs Unplugged renders
- A **Side by Side** layout view
- A client-side **Pixel Delta Map** highlighting changed regions in crimson
- **Uncaught JS error and console traces**, broken image counts, and interactive DOM probe outcomes (`[data-ptp-probe]`)
- A permanent shareable SSR report (`/r/[slug]`) stored in **AWS Amplify Gen 2 Data (AppSync + DynamoDB)**, feeding a live cross-site **Third-Party Fragility Index**

No login wall blocks visitors from exploring saved runs or testing a public URL, and zero external LLM APIs are required.

## Live Production Architecture on AWS Amplify Gen 2 + Lambda

Pull the Plug splits control plane and browser isolation cleanly:

1. **AWS Amplify Gen 2 (`amplify/backend.ts`, `amplify/data/resource.ts`, `amplify.yml`, Next.js 16.5.3)** serves the switchboard UI, SSR report permalinks (`/r/[slug]`), hosted chaos lab target (`/lab/roastlab`), and API routes (`/api/experiments`). AppSync GraphQL and DynamoDB back three typed models (`ChaosRun`, `ChaosPlug`, and `RateLimit`) with secondary indexes (`listChaosRunsBySlug`, `listChaosRunsByTargetUrl`, `listChaosPlugsByRunId`). During build, `amplify.yml` writes `AMPLIFY_DATA_URL`, `AMPLIFY_DATA_API_KEY`, `CHAOS_WORKER_URL`, and `CHAOS_WORKER_SECRET` into `.env.production` so Next.js SSR compute functions can access them reliably at runtime.
2. **AWS Lambda (`pull-the-plug-chaos-worker`, `nodejs22.x`, `512 MB`)** runs isolated single-pass headless Chromium jobs behind an HMAC-SHA256 verified Function URL. Both the Amplify API route and the Lambda Playwright route interceptor enforce full-chain DNS + IPv4/IPv6 SSRF protection across entry URLs, redirects, and every sub-resource request (blocking IMDS `169.254.169.254`, loopback, RFC1918, IPv4-mapped IPv6, `file://`, and embedded credentials).
3. **2-Stage Parallel Fan-Out**: Stage 1 runs `Baseline A` to capture the normal render and discover external origins. Stage 2 fires `Baseline B` plus up to 3 unplugged passes **concurrently** via `Promise.all`. Pixel diffing runs back in Amplify SSR using pure-JS `jpeg-js` + `pixelmatch`.

## Live Production Results (Zero Errors)

The live deployment at `https://main.d3pnlmdv55ofib.amplifyapp.com` is seeded with three real cloud runs stored in DynamoDB:

- **RoastLab Checkout** (`/r/main-d3pnlmdv55ofib-amplif-db02e3`, `noise=0.01%`): unplugging `cdn.jsdelivr.net` triggered **`CRITICAL_OUTAGE`** (`13.29%` net visual impact, `#order-confirm` interactive probe failed); unplugging `cdnjs.cloudflare.com` triggered **`DEGRADED`** (`25.58%`); unplugging `fonts.googleapis.com` triggered **`COSMETIC_SHIFT`** (`3.73%`).
- **www.python.org** (`/r/www-python-org-99da7e`, warm fan-out **`10.16s`**, `noise=0.00%`): unplugging `donate.python.org` triggered **`DEGRADED`** (`25.35%`), while `ajax.googleapis.com` and `analytics.python.org` stayed **`RESILIENT`** (`0.00%`).
- **MDN Web Docs** (`/r/developer-mozilla-org-4e8865`, `10.74s`, `noise=4.57%`): flagged noisy baseline drift automatically while classifying `incoming.telemetry.mozilla.org` as **`RESILIENT`** (`0.00%`).

Full browser verification across SSR load, Split Wipe, Diff Map, Fragility Index (`7` origins), and `/r/[slug]` navigation recorded **`0` console errors** and **`0` failed network requests**.

## Three Engineering "Aha" Moments

### Aha #1: Visual Diff Alone Lies (Both Ways)

My first assumption was that pixel diffing unplugged screenshots would spot broken dependencies. Our controlled **RoastLab Checkout** fixture proved that assumption wrong in two ways on the very first 10-run benchmark:

- When we unplugged the `payments` SDK, the screenshot changed by only **`0.07%`**. Visually, the checkout page looked almost identical. Only clicking the **Complete Order** button via `[data-ptp-probe]` revealed the truth: an uncaught `TypeError` broke checkout completely. That is a **`CRITICAL_OUTAGE`**, not a pass.
- Conversely, when we tested **`https://developer.mozilla.org/en-US/docs/Web/HTML`** on live AWS Lambda, natural variance from rotating page elements produced **`1.11%` to `12.78%` pixel drift** between two completely healthy baseline loads (`Baseline A` vs `Baseline B`). Without baseline calibration, a naive pixel differ would falsely blame a harmless telemetry endpoint for a broken layout.

That discovery shaped the verdict engine: **every run takes two clean baselines**, subtracts `naturalNoiseDiffPct` to compute `netVisualImpactPct`, and explicitly classifies high-drift pages with zero functional errors as **`NOISY_INCONCLUSIVE`** instead of manufacturing false outage alarms.

### Aha #2: Fitting Headless Chromium Chaos Testing Inside 512 MB Free-Plan Lambda

On a brand-new AWS Free (6 months) account, creating the Lambda worker at `2048 MB` failed immediately with a hard plan constraint: `MemorySize must have value less than or equal to 512`.

At `512 MB`, my first deployment ran all 5 passes inside a single invocation using PNG screenshots and `pixelmatch` inside Lambda. CloudWatch Logs told the exact story: `Max Memory Used: 504-512 MB` (`Runtime.NodeJsExit` and 10s screenshot timeouts).

Inspecting `@sparticuz/chromium`'s source revealed that default `graphicsMode = true` extracts `swiftshader.tar.br` (software Vulkan WebGL) and launches with `--window-size=1920,1080` and a 32 MB disk cache. Four targeted cuts turned failure into a 100% pass rate without upgrading Lambda memory:

1. **Single-pass fan-out**: One Chromium page load per Lambda invocation, orchestrated in parallel from Amplify SSR.
2. **Disable SwiftShader**: `sparticuz.setGraphicsMode = false` plus `--disable-gpu`, `--disable-software-rasterizer`, and `--js-flags=--max-old-space-size=96`.
3. **Right-size screenshots**: `960x540` viewport with JPEG (`quality: 68`) instead of `1280x720` PNG.
4. **Move diffing out of Lambda**: Removed `pngjs` and `pixelmatch` from the Lambda ZIP (`69.12 MB` POSIX archive) and ran `jpeg-js` + `pixelmatch` on the Amplify SSR side.

Across 10 real public fan-out runs (`python.org` and `MDN`), that delivered **10/10 (100%)** success, **`10.1s`** warm P50 wall-clock time, **`88.4 KB`** average single-pass JPEG payload, and **49 Lambda invocations with `0` errors**.

### Aha #3: Pivoting Cleanly From Blocked Gen 3 Quota to Amplify Gen 2 (Plus a 20-Line CDK Aspect)

I originally built the first prototype on AWS Amplify Gen 3. Even after our `$0/month` Amplify Basic plan activated, all five `amplifygen3` Service Quotas on the brand-new Free account stayed stuck at `0.0` (while `request-service-quota-increase` rejected minimal values `1` and `2` because the validator required values greater than the default `25.0`). After AWS Support confirmed the service team denied manually provisioning the default quota on the 3-day-old account, I checked classic Amplify Hosting (`amplify`) in the same account and saw **`Apps = 25.0`** already unlocked.

Using the same official **`aws-amplify` (v3)** skill from the AWS Agent Toolkit, I migrated cleanly to **Amplify Gen 2** (`amplify/backend.ts` + AppSync + DynamoDB) in one session. During the very first CloudFormation deploy, CDK's internal `CustomCDKBucketDeployment` helper Lambda failed on the same Free Plan `512 MB` cap because it defaults to `MemorySize: 1536`. Adding a 20-line CDK `Aspect` in `amplify/backend.ts` to clamp synthesized `AWS::Lambda::Function` resources (and `EphemeralStorage.Size`) to `512 MB` made all six CloudFormation stacks hit `CREATE_COMPLETE` on the next deploy.

## Community Tip: Using the Official `aws-amplify` v3 Skill

Installing the official **`aws-amplify` (v3)** skill via `aws agent-toolkit add-skill --skill-name aws-amplify --region us-east-1` (full verbatim log in `docs/proof/agent-toolkit-log.md`) guided both Gen 3 and Gen 2 cleanly:

```text
> aws agent-toolkit add-skill --skill-name aws-amplify --region us-east-1
Installed aws-amplify (v3) to Codex - C:\Users\yefan/.agents/skills/.

> aws agent-toolkit list-installed-skills
"name": "aws-amplify", "path": "C:\\Users\\yefan/.agents\\skills\\aws-amplify\\SKILL.md"
```

Three practical Gen 2 tips that saved real debugging time:

- **Add `amplify/package.json` with `{"type": "module"}`** when your root Next.js `package.json` does not set `"type": "module"`, otherwise `npx ampx pipeline-deploy` (`tsx/esm/api`) can fail with `ERR_MODULE_NOT_FOUND` on `./data/resource` even after `tsc` passes.
- **Inject runtime vars into `.env.production` in `amplify.yml`**, because Amplify SSR server routes need `AMPLIFY_DATA_URL`, `AMPLIFY_DATA_API_KEY`, and branch secrets available at compute runtime.
- **Use `npm install --no-audit --no-fund`** in `amplify.yml` if local npm 11 and CodeBuild npm 10 disagree on bundled peer-dependency entries inside `@aws-amplify/data-construct`.

## Lessons Learned and What I Would Do Differently

- **Check service quotas on Day 1**: Brand-new AWS Free accounts enforce strict caps (`512 MB` Lambda ceiling and `0.0` initial quotas on newer services). Checking both `amplifygen3` and `amplify` quotas upfront saves days.
- **Expect bot walls on public chaos testing**: `https://www.w3.org/` returned HTTP `403` cleanly during our Lambda probe. Surfacing bot blocks honestly beats guessing, and shipping a hosted 3-origin target lab (`/lab/roastlab`) guarantees anyone can verify `CRITICAL_OUTAGE`, `DEGRADED`, and `COSMETIC_SHIFT` deterministically.
- **Mind SSR gateway timeouts on cold Lambda starts**: Our first cold-start fan-out took `35.4s` (hitting the edge gateway timeout on the HTTP response while still completing and saving cleanly to DynamoDB). Warm fan-outs finish in `10.16s` to `10.74s`; adding a lightweight polling job status flow would eliminate cold-start edge timeouts completely.

## Real Running Cost

| Component | Tier | Monthly Cost |
| --- | --- | --- |
| AWS Amplify Hosting + SSR + AppSync + DynamoDB | Free Tier & promotional credits | **`$0.00`** |
| AWS Lambda (`512 MB`, `x86_64`, rate-capped) | Always Free (1M req / 400k GB-s) | **`$0.00`** |
| S3 deployment artifact (`69.12 MB`) | Free Tier (5 GB) | **`$0.00`** |
| External LLM APIs | None | **`$0.00`** |
| **Total** | | **`$0.00 / month`** |

With DynamoDB-backed rate limits capped at 10 runs/IP/hour and 80 runs/day globally (at most 5 Lambda invocations per run = ~12,000 invocations/month peak), total compute stays around 1.2% of Lambda's permanent Always Free allowance. An AWS Budgets email alert (`pull-the-plug-1usd-guardrail`) also watches for any spend above `$0.80` forecasted/actual.

## Links

- **Live App:** https://main.d3pnlmdv55ofib.amplifyapp.com
- **Hosted Chaos Lab:** https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab
- **GitHub Repository:** https://github.com/kittenlabsxrm-web/pull-the-plug
- **Demo Video (under 3 min):** https://youtu.be/1Z_SbfyeWYA
- **Agent Toolkit Proof:** https://github.com/kittenlabsxrm-web/pull-the-plug/blob/main/docs/proof/agent-toolkit-log.md
- **Cloud Lambda Benchmark Proof:** https://github.com/kittenlabsxrm-web/pull-the-plug/blob/main/docs/proof/cloud-lambda-poc.json
