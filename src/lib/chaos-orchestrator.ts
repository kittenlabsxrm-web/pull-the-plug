import crypto from "node:crypto";
import jpeg from "jpeg-js";
import pixelmatch from "pixelmatch";
import type { VerdictType } from "./types";

const RESOURCE_PRIORITY: Record<string, number> = {
  script: 5,
  stylesheet: 4,
  fetch: 3,
  xhr: 3,
  font: 2,
  image: 1,
  other: 0
};

interface WorkerOriginEntry {
  origin: string;
  hostname: string;
  requestCount: number;
  resourceTypes: string[];
  sampleUrls: string[];
}

interface WorkerPassResult {
  statusCode: number | null;
  navigationError: string | null;
  title: string;
  textLength: number;
  textHash: string;
  totalImages: number;
  brokenImages: number;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: Array<{ url: string; resourceType: string; failure: string }>;
  blockedEvents: Array<{
    url: string;
    origin?: string;
    resourceType?: string;
    reason: string;
    kind: string;
  }>;
  probeStatus: string;
  probeDetail: string | null;
  catalog: WorkerOriginEntry[];
  screenshotMime: string | null;
  screenshotBase64: string | null;
  screenshotError: string | null;
}

interface WorkerResponse {
  targetUrl: string;
  blockedOrigins: string[];
  coldStart: boolean;
  durationMs: number;
  memoryLimitMb: number;
  viewport: { width: number; height: number };
  pass: WorkerPassResult;
}

export interface OrchestratedExperiment {
  targetUrl: string;
  targetHost: string;
  pageTitle: string;
  baselineStatusCode: number | null;
  baselineNoisePct: number;
  noisyBaseline: boolean;
  baselineDurationMs: number;
  totalDurationMs: number;
  thirdPartyCount: number;
  baselineScreenshotB64: string | null;
  baselineMeta: {
    textLength: number;
    totalImages: number;
    brokenImages: number;
    probeStatus: string;
    probeDetail: string | null;
    viewport: { width: number; height: number };
    workerMemoryMb: number;
    coldStart: boolean;
    allOrigins: Array<{
      origin: string;
      hostname: string;
      requestCount: number;
      resourceTypes: string[];
    }>;
  };
  plugs: Array<{
    plugOrder: number;
    origin: string;
    hostname: string;
    verdict: VerdictType;
    resourceTypes: string[];
    blockedRequestCount: number;
    rawVisualDiffPct: number;
    netVisualImpactPct: number;
    textLossPct: number;
    newBrokenImages: number;
    probeStatus: string;
    probeDetail: string | null;
    newPageErrors: string[];
    newConsoleErrors: string[];
    workerDurationMs: number;
    screenshotB64: string | null;
  }>;
}

export function isWorkerConfigured(): boolean {
  return Boolean(process.env.CHAOS_WORKER_URL && process.env.CHAOS_WORKER_SECRET);
}

async function callChaosWorker(
  payload: Record<string, unknown>,
  retries = 1
): Promise<WorkerResponse> {
  const url = process.env.CHAOS_WORKER_URL;
  const secret = process.env.CHAOS_WORKER_SECRET;
  if (!url || !secret) {
    throw new Error("CHAOS_WORKER_NOT_CONFIGURED");
  }

  const bodyStr = JSON.stringify(payload);
  const signature = crypto.createHmac("sha256", secret).update(bodyStr).digest("hex");

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 55000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-PTP-Signature": signature
        },
        body: bodyStr,
        signal: controller.signal,
        cache: "no-store"
      });

      if ((res.status === 502 || res.status === 503) && attempt < retries) {
        lastErr = new Error(`WORKER_TRANSIENT_${res.status}`);
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }

      const text = await res.text();
      if (!res.ok) {
        throw new Error(`WORKER_HTTP_${res.status}:${text.slice(0, 200)}`);
      }
      return JSON.parse(text) as WorkerResponse;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries && lastErr.message.startsWith("WORKER_TRANSIENT_")) {
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr ?? new Error("WORKER_FAILED");
}

function compareJpegBase64(b64A: string | null, b64B: string | null): number {
  if (!b64A || !b64B) return 0;
  const imgA = jpeg.decode(Buffer.from(b64A, "base64"), { useTArray: true, formatAsRGBA: true });
  const imgB = jpeg.decode(Buffer.from(b64B, "base64"), { useTArray: true, formatAsRGBA: true });
  if (imgA.width !== imgB.width || imgA.height !== imgB.height) return 0;
  const diffPixels = pixelmatch(imgA.data, imgB.data, null, imgA.width, imgA.height, {
    threshold: 0.14,
    includeAA: false
  });
  return Number(((diffPixels / (imgA.width * imgA.height)) * 100).toFixed(2));
}

function pickTopOrigins(catalog: WorkerOriginEntry[], maxPlugs = 3): WorkerOriginEntry[] {
  return [...catalog]
    .sort((a, b) => {
      const scoreA = Math.max(...a.resourceTypes.map((t) => RESOURCE_PRIORITY[t] ?? 0), 0);
      const scoreB = Math.max(...b.resourceTypes.map((t) => RESOURCE_PRIORITY[t] ?? 0), 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.requestCount - a.requestCount;
    })
    .slice(0, maxPlugs);
}

function diffUniqueStrings(currentList: string[], baselineList: string[]): string[] {
  const baseSet = new Set(baselineList);
  return currentList.filter((msg) => !baseSet.has(msg));
}

function classifyVerdict(args: {
  navigationError: string | null;
  probeStatus: string;
  baselineProbeStatus: string;
  newPageErrors: string[];
  newConsoleErrors: string[];
  textLossPct: number;
  newBrokenImages: number;
  rawVisualDiffPct: number;
  netVisualImpactPct: number;
  baselineNoisePct: number;
}): VerdictType {
  if (args.navigationError) return "CRITICAL_OUTAGE";
  if (args.baselineProbeStatus === "passed" && args.probeStatus === "failed") return "CRITICAL_OUTAGE";
  if (args.newPageErrors.length > 0) return "CRITICAL_OUTAGE";
  if (args.textLossPct >= 25) return "CRITICAL_OUTAGE";

  if (args.newBrokenImages > 0) return "DEGRADED";
  if (args.newConsoleErrors.length > 0) return "DEGRADED";

  if (args.baselineNoisePct >= 2.0) {
    if (args.netVisualImpactPct >= Math.max(8.0, args.baselineNoisePct * 1.5)) {
      return "DEGRADED";
    }
    if (args.rawVisualDiffPct >= 2.0) {
      return "NOISY_INCONCLUSIVE";
    }
  } else if (args.netVisualImpactPct >= 4.0) {
    return "DEGRADED";
  }

  if (args.netVisualImpactPct >= 0.8) return "COSMETIC_SHIFT";
  return "RESILIENT";
}

export async function runCloudFanoutExperiment(
  targetUrl: string,
  maxPlugs = 3
): Promise<OrchestratedExperiment> {
  const startedAt = Date.now();
  const parsedUrl = new URL(targetUrl);

  const resA = await callChaosWorker({
    targetUrl,
    blockedOrigins: [],
    collectCatalog: true,
    includeImage: true
  });

  const passA = resA.pass;
  if (passA.navigationError) {
    throw new Error(`TARGET_NAVIGATION_FAILED:${passA.navigationError}`);
  }

  const chosen = pickTopOrigins(passA.catalog || [], Math.max(0, Math.min(3, maxPlugs)));

  const fanoutResults = await Promise.all([
    callChaosWorker({ targetUrl, blockedOrigins: [], collectCatalog: false, includeImage: true }),
    ...chosen.map((entry) =>
      callChaosWorker({
        targetUrl,
        blockedOrigins: [entry.origin],
        collectCatalog: false,
        includeImage: true
      })
    )
  ]);

  const resB = fanoutResults[0];
  const unplugResponses = fanoutResults.slice(1);
  const baselineNoisePct = compareJpegBase64(passA.screenshotBase64, resB.pass.screenshotBase64);
  const noisyBaseline = baselineNoisePct >= 2.0;

  const plugs = chosen.map((entry, idx) => {
    const resp = unplugResponses[idx];
    const p = resp.pass;
    const rawVisualDiffPct = compareJpegBase64(passA.screenshotBase64, p.screenshotBase64);
    const netVisualImpactPct = Number(Math.max(0, rawVisualDiffPct - baselineNoisePct).toFixed(2));
    const newPageErrors = diffUniqueStrings(p.pageErrors || [], passA.pageErrors || []);
    const rawConsoleErrors = diffUniqueStrings(p.consoleErrors || [], passA.consoleErrors || []);
    const meaningfulConsoleErrors = rawConsoleErrors.filter(
      (m) => !/^Failed to load resource: net::ERR_FAILED$/i.test(m)
    );
    const blockedUnplug = (p.blockedEvents || []).filter((e) => e.kind === "unplug");
    const textLossPct =
      passA.textLength > 0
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
      rawVisualDiffPct,
      netVisualImpactPct,
      baselineNoisePct
    });

    return {
      plugOrder: idx,
      origin: entry.origin,
      hostname: entry.hostname,
      verdict,
      resourceTypes: [...new Set([...(entry.resourceTypes || []), ...blockedUnplug.map((b) => b.resourceType || "other")])],
      blockedRequestCount: blockedUnplug.length,
      rawVisualDiffPct,
      netVisualImpactPct,
      textLossPct,
      newBrokenImages,
      probeStatus: p.probeStatus,
      probeDetail: p.probeDetail,
      newPageErrors,
      newConsoleErrors: meaningfulConsoleErrors,
      workerDurationMs: resp.durationMs,
      screenshotB64: p.screenshotBase64
    };
  });

  return {
    targetUrl,
    targetHost: parsedUrl.hostname,
    pageTitle: passA.title || parsedUrl.hostname,
    baselineStatusCode: passA.statusCode,
    baselineNoisePct,
    noisyBaseline,
    baselineDurationMs: resA.durationMs,
    totalDurationMs: Date.now() - startedAt,
    thirdPartyCount: (passA.catalog || []).length,
    baselineScreenshotB64: passA.screenshotBase64,
    baselineMeta: {
      textLength: passA.textLength,
      totalImages: passA.totalImages,
      brokenImages: passA.brokenImages,
      probeStatus: passA.probeStatus,
      probeDetail: passA.probeDetail,
      viewport: resA.viewport,
      workerMemoryMb: resA.memoryLimitMb,
      coldStart: resA.coldStart,
      allOrigins: (passA.catalog || []).map((o) => ({
        origin: o.origin,
        hostname: o.hostname,
        requestCount: o.requestCount,
        resourceTypes: o.resourceTypes
      }))
    },
    plugs
  };
}
