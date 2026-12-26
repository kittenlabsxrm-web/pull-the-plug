import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import pixelmatch from "pixelmatch";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRETS_DIR = path.resolve(__dirname, "..", ".secrets");
const PROOF_OUT = path.resolve(__dirname, "..", "docs", "proof", "cloud-lambda-poc.json");

const workerUrl = fs.readFileSync(path.join(SECRETS_DIR, "worker-url.txt"), "utf8").trim();
const workerSecret = fs.readFileSync(path.join(SECRETS_DIR, "worker-secret.txt"), "utf8").trim();

const RESOURCE_PRIORITY = {
  script: 5,
  stylesheet: 4,
  fetch: 3,
  xhr: 3,
  font: 2,
  image: 1,
  other: 0
};

function signBody(bodyStr) {
  return crypto.createHmac("sha256", workerSecret).update(bodyStr).digest("hex");
}

async function callWorker(payload, { signatureMode = "valid", timeoutMs = 65000 } = {}) {
  const bodyStr = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json" };
  if (signatureMode === "valid") {
    headers["X-PTP-Signature"] = signBody(bodyStr);
  } else if (signatureMode === "invalid") {
    headers["X-PTP-Signature"] = "0".repeat(64);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const res = await fetch(workerUrl, {
      method: "POST",
      headers,
      body: bodyStr,
      signal: controller.signal
    });
    const text = await res.text();
    const bytes = Buffer.byteLength(text, "utf8");
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text.slice(0, 300) };
    }
    return { status: res.status, elapsedMs: Date.now() - t0, bytes, json };
  } finally {
    clearTimeout(timer);
  }
}

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function compareJpegBase64(b64A, b64B) {
  if (!b64A || !b64B) return null;
  const a = jpeg.decode(Buffer.from(b64A, "base64"), { useTArray: true, formatAsRGBA: true });
  const b = jpeg.decode(Buffer.from(b64B, "base64"), { useTArray: true, formatAsRGBA: true });
  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  const totalPixels = width * height;
  if (a.width === b.width && a.height === b.height) {
    const diffPixels = pixelmatch(a.data, b.data, null, width, height, {
      threshold: 0.14,
      includeAA: false
    });
    return Number(((diffPixels / totalPixels) * 100).toFixed(2));
  }
  return null;
}

function pickOrigins(catalog, maxPlugs = 3) {
  return [...catalog]
    .sort((a, b) => {
      const scoreA = Math.max(...a.resourceTypes.map((t) => RESOURCE_PRIORITY[t] ?? 0), 0);
      const scoreB = Math.max(...b.resourceTypes.map((t) => RESOURCE_PRIORITY[t] ?? 0), 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.requestCount - a.requestCount;
    })
    .slice(0, maxPlugs)
    .map((o) => o.origin);
}

function diffUniqueStrings(currentList = [], baselineList = []) {
  const baseSet = new Set(baselineList);
  return currentList.filter((m) => !baseSet.has(m));
}

function classifyVerdict({
  navigationError,
  probeStatus,
  baselineProbeStatus,
  newPageErrors,
  newConsoleErrors,
  textLossPct,
  newBrokenImages,
  netVisualImpactPct
}) {
  if (navigationError) return "CRITICAL_OUTAGE";
  if (baselineProbeStatus === "passed" && probeStatus === "failed") return "CRITICAL_OUTAGE";
  if (newPageErrors.length > 0) return "CRITICAL_OUTAGE";
  if (textLossPct >= 25) return "CRITICAL_OUTAGE";
  if (newBrokenImages > 0) return "DEGRADED";
  if (newConsoleErrors.length > 0) return "DEGRADED";
  if (netVisualImpactPct !== null && netVisualImpactPct >= 4.0) return "DEGRADED";
  if (netVisualImpactPct !== null && netVisualImpactPct >= 0.8) return "COSMETIC_SHIFT";
  return "RESILIENT";
}

async function runCloudFanoutExperiment(url, { maxPlugs = 3 } = {}) {
  const t0 = Date.now();
  const resA = await callWorker({
    targetUrl: url,
    blockedOrigins: [],
    collectCatalog: true,
    includeImage: true
  });
  if (resA.status !== 200 || !resA.json?.pass || resA.json.pass.navigationError) {
    return {
      ok: false,
      url,
      elapsedMs: Date.now() - t0,
      lambdaStatus: resA.status,
      error: resA.json?.error || resA.json?.pass?.navigationError || `HTTP ${resA.status}`,
      singlePassBytes: resA.bytes
    };
  }

  const passA = resA.json.pass;
  const chosenOrigins = pickOrigins(passA.catalog || [], maxPlugs);

  const fanoutCalls = [
    callWorker({ targetUrl: url, blockedOrigins: [], collectCatalog: false, includeImage: true })
  ];
  for (const origin of chosenOrigins) {
    fanoutCalls.push(
      callWorker({ targetUrl: url, blockedOrigins: [origin], collectCatalog: false, includeImage: true })
    );
  }

  const fanoutResults = await Promise.all(fanoutCalls);
  const resB = fanoutResults[0];
  const unplugResults = fanoutResults.slice(1);

  if (resB.status !== 200 || !resB.json?.pass) {
    return {
      ok: false,
      url,
      elapsedMs: Date.now() - t0,
      lambdaStatus: resB.status,
      error: `BaselineB failed: ${resB.json?.error || resB.status}`,
      singlePassBytes: resA.bytes
    };
  }

  const passB = resB.json.pass;
  const naturalNoiseDiffPct = compareJpegBase64(passA.screenshotBase64, passB.screenshotBase64) ?? 0;

  const experiments = [];
  for (let i = 0; i < chosenOrigins.length; i += 1) {
    const origin = chosenOrigins[i];
    const r = unplugResults[i];
    if (r.status !== 200 || !r.json?.pass) {
      experiments.push({
        origin,
        ok: false,
        lambdaStatus: r.status,
        error: r.json?.error || `HTTP ${r.status}`
      });
      continue;
    }
    const p = r.json.pass;
    const rawVisualDiffPct = compareJpegBase64(passA.screenshotBase64, p.screenshotBase64);
    const netVisualImpactPct = rawVisualDiffPct !== null
      ? Number(Math.max(0, rawVisualDiffPct - naturalNoiseDiffPct).toFixed(2))
      : null;
    const newPageErrors = diffUniqueStrings(p.pageErrors, passA.pageErrors);
    const rawNewConsoleErrors = diffUniqueStrings(p.consoleErrors, passA.consoleErrors);
    const meaningfulConsoleErrors = rawNewConsoleErrors.filter(
      (m) => !/^Failed to load resource: net::ERR_FAILED$/i.test(m)
    );
    const blockedUnplug = (p.blockedEvents || []).filter((e) => e.kind === "unplug");
    const textLossPct = passA.textLength > 0
      ? Number(Math.max(0, ((passA.textLength - p.textLength) / passA.textLength) * 100).toFixed(2))
      : 0;
    const newBrokenImages = Math.max(0, p.brokenImages - passA.brokenImages);
    const verdict = classifyVerdict({
      navigationError: p.navigationError,
      probeStatus: p.probeStatus,
      baselineProbeStatus: passA.probeStatus,
      newPageErrors,
      newConsoleErrors: meaningfulConsoleErrors,
      textLossPct,
      newBrokenImages,
      netVisualImpactPct
    });

    experiments.push({
      origin,
      ok: true,
      verdict,
      coldStart: Boolean(r.json.coldStart),
      workerDurationMs: r.json.durationMs,
      responseKB: Number((r.bytes / 1024).toFixed(1)),
      blockedRequestCount: blockedUnplug.length,
      rawVisualDiffPct,
      netVisualImpactPct,
      textLossPct,
      newBrokenImages,
      newPageErrorsCount: newPageErrors.length,
      newConsoleErrorsCount: meaningfulConsoleErrors.length
    });
  }

  const allUnplugOk = experiments.every((e) => e.ok);
  return {
    ok: allUnplugOk,
    url,
    pageStatus: passA.statusCode,
    elapsedMs: Date.now() - t0,
    passAColdStart: Boolean(resA.json.coldStart),
    passAWorkerMs: resA.json.durationMs,
    passBWorkerMs: resB.json.durationMs,
    passAKB: Number((resA.bytes / 1024).toFixed(1)),
    screenshotPresent: Boolean(passA.screenshotBase64),
    screenshotError: passA.screenshotError || null,
    naturalNoiseDiffPct,
    thirdPartyOriginCount: (passA.catalog || []).length,
    thirdPartyOrigins: (passA.catalog || []).map((o) => o.origin),
    experiments
  };
}

async function runSecurityTests() {
  const tests = [
    { name: "Missing signature", payload: { targetUrl: "https://example.com" }, mode: "missing", expectStatus: 401 },
    { name: "Invalid signature", payload: { targetUrl: "https://example.com" }, mode: "invalid", expectStatus: 401 },
    { name: "SSRF IMDS 169.254.169.254", payload: { targetUrl: "http://169.254.169.254/latest/meta-data/" }, mode: "valid", expectStatus: 400, expectSubstr: "SSRF_BLOCKED" },
    { name: "SSRF loopback 127.0.0.1", payload: { targetUrl: "http://127.0.0.1/" }, mode: "valid", expectStatus: 400, expectSubstr: "SSRF_BLOCKED" },
    { name: "SSRF localhost", payload: { targetUrl: "http://localhost:3000/" }, mode: "valid", expectStatus: 400, expectSubstr: "SSRF_BLOCKED" }
  ];
  const results = [];
  for (const tc of tests) {
    const r = await callWorker(tc.payload, { signatureMode: tc.mode, timeoutMs: 30000 });
    const errText = String(r.json?.error || "");
    const ok = r.status === tc.expectStatus && (!tc.expectSubstr || errText.includes(tc.expectSubstr));
    results.push({ name: tc.name, ok, status: r.status, elapsedMs: r.elapsedMs, error: errText });
    console.log(`SEC | ${ok ? "PASS" : "FAIL"} | ${tc.name} -> HTTP ${r.status} (${errText}) ${r.elapsedMs}ms`);
  }
  return results;
}

const candidates = [
  "https://www.wikipedia.org/",
  "https://www.python.org/",
  "https://developer.mozilla.org/en-US/docs/Web/HTML",
  "https://www.w3.org/"
];

console.log("=== 1. SECURITY & SSRF TESTS (CLOUD LAMBDA) ===");
const securityResults = await runSecurityTests();

console.log("\n=== 2. SINGLE-PASS PROBES (4 PUBLIC SITES, 512 MB FREE LAMBDA) ===");
const probeResults = [];
for (const url of candidates) {
  const r = await callWorker({ targetUrl: url, blockedOrigins: [], collectCatalog: true, includeImage: true });
  const pass = r.json?.pass;
  const ok = r.status === 200 && pass && pass.statusCode === 200 && !pass.navigationError && Boolean(pass.screenshotBase64);
  const rec = {
    url,
    ok,
    lambdaStatus: r.status,
    pageStatus: pass?.statusCode ?? null,
    coldStart: Boolean(r.json?.coldStart),
    elapsedMs: r.elapsedMs,
    workerDurationMs: r.json?.durationMs ?? null,
    responseKB: Number((r.bytes / 1024).toFixed(1)),
    screenshotPresent: Boolean(pass?.screenshotBase64),
    screenshotError: pass?.screenshotError || null,
    thirdPartyCount: pass?.catalog?.length || 0,
    origins: (pass?.catalog || []).map((o) => o.origin),
    error: !ok ? String(r.json?.error || pass?.navigationError || pass?.screenshotError || "").slice(0, 200) : null
  };
  probeResults.push(rec);
  console.log(
    `PROBE | ${ok ? "PASS" : "FAIL"} | ${url} | lambda=${rec.lambdaStatus} page=${rec.pageStatus} ` +
    `cold=${rec.coldStart} total=${rec.elapsedMs}ms worker=${rec.workerDurationMs}ms ` +
    `kb=${rec.responseKB} img=${rec.screenshotPresent} 3p=${rec.thirdPartyCount} ${rec.error || ""}`
  );
}

const okWithExternal = probeResults.filter((p) => p.ok && p.thirdPartyCount >= 1).slice(0, 3);
const okAny = probeResults.filter((p) => p.ok).slice(0, 3);
const selected = okWithExternal.length >= 2 ? okWithExternal : okAny;

const suites = [];
const allFanoutMs = [];
const allKB = [];
let totalRuns = 0;
let succeededRuns = 0;

if (selected.length > 0) {
  console.log(`\n=== 3. FAN-OUT BENCHMARK (5 RUNS x ${selected.length} SITES) ===`);
  for (const site of selected) {
    const runs = [];
    for (let i = 1; i <= 5; i += 1) {
      totalRuns += 1;
      const res = await runCloudFanoutExperiment(site.url, { maxPlugs: 3 });
      if (res.ok) {
        succeededRuns += 1;
        allFanoutMs.push(res.elapsedMs);
        allKB.push(res.passAKB);
      }
      runs.push({ run: i, ...res });
      console.log(
        `FANOUT | ${site.url} #${i} | ${res.ok ? "PASS" : "FAIL"} | total=${res.elapsedMs}ms ` +
        `passA=${res.passAWorkerMs}ms kb=${res.passAKB} noise=${res.naturalNoiseDiffPct}% ` +
        `3p=${res.thirdPartyOriginCount} verdicts=${(res.experiments || []).map((e) => `${e.origin}:${e.verdict || e.error}`).join(" | ") || res.error || "none"}`
      );
    }
    const okRuns = runs.filter((r) => r.ok);
    const times = okRuns.map((r) => r.elapsedMs);
    suites.push({
      url: site.url,
      iterations: 5,
      succeeded: okRuns.length,
      p50Ms: percentile(times, 50),
      p95Ms: percentile(times, 95),
      runs
    });
  }
}

const summary = {
  generatedAt: new Date().toISOString(),
  architecture: "single-pass-fanout-jpeg-960x540-no-swiftshader",
  region: "us-east-1",
  functionName: "pull-the-plug-chaos-worker",
  memoryLimitMb: 512,
  security: {
    total: securityResults.length,
    passed: securityResults.filter((s) => s.ok).length,
    tests: securityResults
  },
  probes: probeResults,
  benchmark: {
    totalRuns,
    succeededRuns,
    successRatePct: totalRuns > 0 ? Number(((succeededRuns / totalRuns) * 100).toFixed(1)) : 0,
    fanoutP50Ms: percentile(allFanoutMs, 50),
    fanoutP95Ms: percentile(allFanoutMs, 95),
    avgSinglePassKB: allKB.length > 0 ? Number((allKB.reduce((a, b) => a + b, 0) / allKB.length).toFixed(1)) : 0,
    suites
  }
};

fs.mkdirSync(path.dirname(PROOF_OUT), { recursive: true });
fs.writeFileSync(PROOF_OUT, JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(`\nSaved cloud benchmark proof to ${PROOF_OUT}`);
