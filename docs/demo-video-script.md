# Pull the Plug: Demo Video Script (< 2:20, De-AI Live Capture)

## Recording Rules
- **1080p 30fps full-screen live browser recording** of the real running app (zero PPT slides, zero dark slide decks, zero synthetic TTS).
- **Audio:** Yefan's real conversational English mic voiceover (relaxed engineer tone, no `"Welcome to..."` opener).
- **Required by AWS official rules:**
  1. Include the **verbal mention** of the **AWS Amplify Your Ideas Competition** (placed naturally at `1:45`).
  2. Put **`#AWSAmplifyCompetition`** at the very beginning of the YouTube description (ready-to-paste block below).

---

## Shot-by-Shot Script (~2:10)

### 0:00 - 0:15 | Immediate Wow Moment (No Intro Slide)
- **Screen:** Full-screen `Pull the Plug` already loaded on `www.python.org`, with `donate.python.org` flipped OFF in `Diff Map` mode (crimson band lighting up the entire donation banner).
- **Voiceover:**
  > "This is python.org when a single external origin, donate.python.org, disappears. Twenty-five percent of the viewport vanishes. Pull the Plug lets you unplug any website's third-party dependencies one by one and watch what actually breaks."

### 0:15 - 0:45 | Live Run From Scratch
- **Screen:** Click into the top URL bar, type `python.org` (or the hosted `/lab/roastlab` URL), click **Pull the Plug**, and show the live parallel fan-out progress overlay completing in ~10 seconds.
- **Voiceover:**
  > "Paste any public URL and hit Pull the Plug. Under the hood, it runs a discovery pass inside an isolated AWS Lambda Chromium worker, then fans out a second clean baseline plus up to three dependency-blocked runs in parallel. Every run saves straight to PostgreSQL 17 on AWS Amplify Gen 3 as a shareable permalink."

### 0:45 - 1:20 | Visual Wipe + Why Visual Diff Alone Lies
- **Screen:** Switch to the `RoastLab Checkout` run. First flip `cdnjs.cloudflare.com` OFF and drag the **Wipe** divider smoothly (`DEGRADED`, layout breaks). Then flip `cdn.jsdelivr.net` OFF (`CRITICAL_OUTAGE`), click **Console & Errors** tab to show the uncaught JS error + failed `Complete Order` interactive probe while `Net visual impact` is only `0.07%`.
- **Voiceover:**
  > "Here is the catch we hit during testing. On our checkout lab page, unplugging cdnjs collapses the layout but checkout still works. Unplugging jsdelivr barely changes zero point zero seven percent of pixels, so a screenshot diff alone says everything looks fine. Clicking the real checkout button throws an uncaught TypeError. That is why we pair noise-calibrated pixel diffs with live functional probes."

### 1:20 - 1:40 | Cross-Site Fragility Index & Calibration
- **Screen:** Click **Index** in the top bar to open `Third-Party Fragility Index`, then close and point at the `Baseline drift (A vs B)` calibration readout.
- **Voiceover:**
  > "Every experiment feeds a PostgreSQL security-invoker view tracking which external hosts break the most tested pages. Two clean baselines subtract natural banner drift so rotating ads do not trigger fake outage alerts."

### 1:40 - 2:05 | Engineering Highlight + Required Competition Mention
- **Screen:** Show a quick real terminal/GitHub tab (2 seconds each) of `docs/proof/cloud-lambda-poc.json` (512 MB, 10/10 pass, 0 errors, 10.1s P50) and `docs/proof/agent-toolkit-log.md`.
- **Voiceover:**
  > "For the AWS Amplify Your Ideas Competition, I built this with the official AWS Amplify skill in the AWS Agent Toolkit. On a brand-new Free account, Lambda caps at 512 megabytes. Turning off SwiftShader software WebGL, using single-pass 960x540 JPEGs, and moving diff math to Amplify Gen 3 SSR got us 49 clean runs with zero errors at ten seconds median, running at zero dollars a month on Amplify Basic and Lambda Always Free."

### 2:05 - 2:15 | Clean Close
- **Screen:** Back on the clean `Pull the Plug` switchboard with live URL visible in the browser bar.
- **Voiceover:**
  > "Try the live switchboard or grab the MIT-licensed code on GitHub. Links are right below."

---

## Ready-to-Paste YouTube Description

```text
#AWSAmplifyCompetition

Pull the Plug is an open-source third-party dependency chaos bench built for the AWS Amplify Your Ideas Competition (#workplace-efficiency).

Paste any public URL to discover its external origins, calibrate natural page drift with two clean baselines, unplug up to 3 external origins in parallel inside SSRF-guarded 512 MB AWS Lambda Chromium workers, and inspect the exact outage via Split Wipe, Side by Side, Pixel Delta Map, uncaught JS traces, and interactive DOM probes.

Live App: [LIVE_AMPLIFY_URL]
GitHub (MIT License): https://github.com/kittenlabsxrm-web/pull-the-plug
AWS Builder Center Article: [BUILDER_CENTER_ARTICLE_URL]

Stack: AWS Amplify Gen 3 (Next.js 16 + Serverless PostgreSQL 17 + RLS + security_invoker view) + AWS Lambda (512 MB nodejs22.x single-pass @sparticuz/chromium fan-out, HMAC-SHA256, full-chain DNS/IP SSRF guard).
Built with the official AWS Agent Toolkit `aws-amplify` v3 skill. Running cost: $0.00/month.
```
