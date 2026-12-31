# Pull the Plug: Demo Video Script (under 2:20, De-AI Live Capture)

## Recording Rules
- **1080p 30fps full-screen live browser recording** of the real running app at `https://main.d3pnlmdv55ofib.amplifyapp.com` (zero PPT slides, zero dark slide decks, zero synthetic TTS).
- **Audio:** Yefan's real conversational English mic voiceover (relaxed engineer tone, no `"Welcome to..."` opener).
- **Required by AWS official rules:**
  1. Include the **verbal mention** of the **AWS Amplify Your Ideas Competition** (placed naturally at `1:45`).
  2. Put **`#AWSAmplifyCompetition`** at the very beginning of the YouTube description (ready-to-paste block below).

---

## Shot-by-Shot Script (~2:10)

### 0:00 - 0:15 | Immediate Wow Moment (No Intro Slide)
- **Screen:** Full-screen `https://main.d3pnlmdv55ofib.amplifyapp.com/r/www-python-org-99da7e` already loaded on `www.python.org`, with `donate.python.org` flipped OFF in `Diff Map` mode (crimson band lighting up the entire donation banner).
- **Voiceover:**
  > "This is python.org when a single external origin, donate.python.org, disappears. Twenty-five percent of the viewport vanishes. Pull the Plug lets you unplug any website's third-party dependencies one by one and watch what actually breaks."

### 0:15 - 0:45 | Live Run From Scratch
- **Screen:** Click into the top URL bar, type `python.org`, click **Pull the Plug**, and show the live parallel fan-out progress overlay completing in ~10 seconds.
- **Voiceover:**
  > "Paste any public URL and hit Pull the Plug. Under the hood, it runs a discovery pass inside an isolated AWS Lambda Chromium worker, then fans out a second clean baseline plus up to three dependency-blocked runs in parallel. Every run saves straight to AWS Amplify Gen 2 Data, backed by AppSync and DynamoDB, as a shareable permalink."

### 0:45 - 1:20 | Visual Wipe + Why Visual Diff Alone Lies
- **Screen:** Click the `RoastLab Checkout` run pill (`main-d3pnlmdv55ofib-amplif-db02e3`). First flip `cdnjs.cloudflare.com` OFF and drag the **Wipe** divider smoothly (`DEGRADED`, `25.58%` layout breaks, checkout still passes). Then flip `cdn.jsdelivr.net` OFF (`CRITICAL_OUTAGE`, `13.29%`), click **Verdict & Probe** / **Console & Errors** to show the failed `#order-confirm` interactive probe.
- **Voiceover:**
  > "Here is the catch we hit during testing. On our hosted checkout lab, unplugging cdnjs collapses twenty-five percent of the layout, yet checkout still works. Unplugging jsdelivr changes half as many pixels, and on our payment SDK benchmark it only moved zero point zero seven percent, so a screenshot diff alone says fine. Clicking the real checkout button exposes the failure. That is why we pair noise-calibrated pixel diffs with live DOM probes."

### 1:20 - 1:40 | Cross-Site Fragility Index & Calibration
- **Screen:** Click **Index (7)** in the top bar to open `Third-Party Fragility Index`, then close and point at the `Baseline drift (A vs B)` calibration readout (`4.57%` on `MDN Web Docs`).
- **Voiceover:**
  > "Every experiment feeds a live cross-site Fragility Index showing which external hosts break the most tested pages. Two clean baselines subtract natural banner drift so rotating elements on sites like MDN do not trigger fake outage alerts."

### 1:40 - 2:05 | Engineering Highlight + Required Competition Mention
- **Screen:** Show a quick real terminal/GitHub tab (2 seconds each) of `docs/proof/cloud-lambda-poc.json` (512 MB, 10/10 pass, 0 errors, 10.1s P50) and `docs/proof/agent-toolkit-log.md`.
- **Voiceover:**
  > "For the AWS Amplify Your Ideas Competition, I built this with the official AWS Amplify skill in the AWS Agent Toolkit. On a brand-new Free account, Lambda caps at 512 megabytes. Turning off SwiftShader software WebGL, using single-pass 960x540 JPEGs, moving diff math to Amplify SSR, and adding a CDK Aspect to clamp Amplify's helper Lambda to 512 megabytes got us 49 clean runs with zero errors at ten seconds median, running at zero dollars a month on Free Tier."

### 2:05 - 2:15 | Clean Close
- **Screen:** Back on the clean `Pull the Plug` switchboard with `https://main.d3pnlmdv55ofib.amplifyapp.com` visible in the browser bar.
- **Voiceover:**
  > "Try the live switchboard or grab the MIT-licensed code on GitHub. Links are right below."

---

## Ready-to-Paste YouTube Description

```text
#AWSAmplifyCompetition

Pull the Plug is an open-source third-party dependency chaos bench built for the AWS Amplify Your Ideas Competition (#workplace-efficiency).

Paste any public URL to discover its external origins, calibrate natural page drift with two clean baselines, unplug up to 3 external origins in parallel inside SSRF-guarded 512 MB AWS Lambda Chromium workers, and inspect the exact outage via Split Wipe, Side by Side, Pixel Delta Map, uncaught JS traces, and interactive DOM probes.

Live App: https://main.d3pnlmdv55ofib.amplifyapp.com
Hosted Chaos Lab: https://main.d3pnlmdv55ofib.amplifyapp.com/lab/roastlab
GitHub (MIT License): https://github.com/kittenlabsxrm-web/pull-the-plug
AWS Builder Center Article: [BUILDER_CENTER_ARTICLE_URL]

Stack: AWS Amplify Gen 2 (Next.js 16.5.3 + AppSync GraphQL + DynamoDB + 512 MB CDK Aspect) + AWS Lambda (512 MB nodejs22.x single-pass @sparticuz/chromium fan-out, HMAC-SHA256, full-chain DNS/IP SSRF guard).
Built with the official AWS Agent Toolkit aws-amplify v3 skill. Running cost: $0.00/month within AWS Free Tier and credits.
```
