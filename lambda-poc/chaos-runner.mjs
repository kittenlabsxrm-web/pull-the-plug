import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium as playwrightChromium } from "playwright-core";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { attachSsrfRouteGuard, validateTargetUrl } from "./ssrf-guard.mjs";

const VIEWPORT = { width: 1280, height: 720 };
const RESOURCE_PRIORITY = {
  script: 5,
  stylesheet: 4,
  fetch: 3,
  xhr: 3,
  font: 2,
  image: 1,
  other: 0
};

let isColdStart = true;

function findLocalBrowserExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Google", "Chrome", "Application", "chrome.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  if (process.env.LOCALAPPDATA) {
    const pwDir = path.join(process.env.LOCALAPPDATA, "ms-playwright");
    if (fs.existsSync(pwDir)) {
      const entries = fs.readdirSync(pwDir).filter((d) => d.startsWith("chromium-")).sort().reverse();
      for (const entry of entries) {
        for (const rel of ["chrome-win64/chrome.exe", "chrome-win/chrome.exe"]) {
          const full = path.join(pwDir, entry, rel);
          if (fs.existsSync(full)) return full;
        }
      }
    }
  }
  return null;
}

async function launchBrowser() {
  const onLambda = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV?.startsWith("AWS_Lambda"));
  if (onLambda) {
    const sparticuz = (await import("@sparticuz/chromium")).default;
    const executablePath = await sparticuz.executablePath();
    return playwrightChromium.launch({
      args: [...sparticuz.args, "--disable-dev-shm-usage"],
      executablePath,
      headless: true
    });
  }

  const localExe = findLocalBrowserExecutable();
  if (!localExe) {
    throw new Error("No local Chrome/Edge/Chromium binary found. Set CHROME_PATH or deploy to Lambda.");
  }
  return playwrightChromium.launch({
    executablePath: localExe,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  });
}

function comparePngBuffers(bufA, bufB) {
  const imgA = PNG.sync.read(bufA);
  const imgB = PNG.sync.read(bufB);
  const width = Math.min(imgA.width, imgB.width);
  const height = Math.min(imgA.height, imgB.height);
  const diff = new PNG({ width, height });
  const numDiffPixels = pixelmatch(imgA.data, imgB.data, diff.data, width, height, {
    threshold: 0.12,
    includeAA: false
  });
  const totalPixels = width * height;
  return {
    diffPixels: numDiffPixels,
    totalPixels,
    diffPct: Number(((numDiffPixels / totalPixels) * 100).toFixed(2)),
    diffPng: PNG.sync.write(diff)
  };
}

function sha256Short(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function normalizeErrorText(msg) {
  return String(msg || "").replace(/\s+/g, " ").trim().slice(0, 220);
}

function pickOriginsToUnplug(catalog, maxPlugs) {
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

async function runSinglePass(
  browser,
  targetUrl,
  {
    blockedOrigins = [],
    allowLocalFixture = false,
    allowedLocalHosts = [],
    navTimeoutMs = 15000,
    settleMs = 600,
    collectCatalog = false
  }
) {
  const passStart = Date.now();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    ignoreHTTPSErrors: false
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const blockedEvents = [];
  const originMap = new Map();
  let pageOrigin = "";

  try {
    pageOrigin = new URL(targetUrl).origin.toLowerCase();
  } catch {
    pageOrigin = "";
  }

  await attachSsrfRouteGuard(context, {
    allowLocalFixture,
    allowedLocalHosts,
    blockedOrigins,
    onBlocked: (ev) => blockedEvents.push(ev)
  });

  const page = await context.newPage();
  page.setDefaultTimeout(navTimeoutMs);

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(normalizeErrorText(msg.text()));
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(normalizeErrorText(err.message || String(err)));
  });
  page.on("requestfailed", (req) => {
    failedRequests.push({
      url: req.url(),
      resourceType: req.resourceType(),
      failure: req.failure()?.errorText || "unknown"
    });
  });

  if (collectCatalog) {
    page.on("request", (req) => {
      const urlStr = req.url();
      if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) return;
      try {
        const u = new URL(urlStr);
        const orig = u.origin;
        if (orig.toLowerCase() === pageOrigin) return;
        const entry = originMap.get(orig) || {
          origin: orig,
          hostname: u.hostname,
          requestCount: 0,
          resourceTypes: new Set(),
          sampleUrls: []
        };
        entry.requestCount += 1;
        entry.resourceTypes.add(req.resourceType());
        if (entry.sampleUrls.length < 3) entry.sampleUrls.push(urlStr);
        originMap.set(orig, entry);
      } catch {
        // Ignore malformed URLs
      }
    });
  }

  let statusCode = null;
  let navigationError = null;
  try {
    const resp = await page.goto(targetUrl, { waitUntil: "load", timeout: navTimeoutMs });
    statusCode = resp ? resp.status() : null;
    await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
    if (settleMs > 0) await page.waitForTimeout(settleMs);
  } catch (err) {
    navigationError = normalizeErrorText(err.message || String(err));
  }

  // Optional deterministic interactive probe for pages exposing [data-ptp-probe]
  let probeStatus = "none";
  let probeDetail = null;
  if (!navigationError) {
    try {
      const hasProbe = (await page.locator("[data-ptp-probe]").count()) > 0;
      if (hasProbe) {
        const probeEl = page.locator("[data-ptp-probe]").first();
        const expectSelector = await probeEl.getAttribute("data-ptp-expect");
        await probeEl.click({ timeout: 3000 });
        await page.waitForTimeout(250);
        if (expectSelector) {
          const ok = await page.locator(expectSelector).first().isVisible({ timeout: 1500 }).catch(() => false);
          probeStatus = ok ? "passed" : "failed";
          probeDetail = ok ? `Visible: ${expectSelector}` : `Missing expected element: ${expectSelector}`;
        } else {
          probeStatus = pageErrors.length === 0 ? "passed" : "failed";
        }
      }
    } catch (err) {
      probeStatus = "failed";
      probeDetail = normalizeErrorText(err.message || String(err));
    }
  }

  const domMetrics = await page
    .evaluate(() => {
      const bodyText = (document.body?.innerText || "").trim();
      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImages = imgs.filter((img) => !img.complete || img.naturalWidth === 0).length;
      const title = document.title || "";
      return {
        title,
        textLength: bodyText.length,
        textSample: bodyText.slice(0, 1200),
        totalImages: imgs.length,
        brokenImages
      };
    })
    .catch(() => ({
      title: "",
      textLength: 0,
      textSample: "",
      totalImages: 0,
      brokenImages: 0
    }));

  const screenshotPng = await page.screenshot({
    fullPage: false,
    type: "png",
    animations: "disabled",
    timeout: 10000
  });

  await context.close();

  const catalog = [...originMap.values()].map((entry) => ({
    origin: entry.origin,
    hostname: entry.hostname,
    requestCount: entry.requestCount,
    resourceTypes: [...entry.resourceTypes],
    sampleUrls: entry.sampleUrls
  }));

  return {
    durationMs: Date.now() - passStart,
    statusCode,
    navigationError,
    title: domMetrics.title,
    textLength: domMetrics.textLength,
    textHash: sha256Short(domMetrics.textSample),
    totalImages: domMetrics.totalImages,
    brokenImages: domMetrics.brokenImages,
    consoleErrors,
    pageErrors,
    failedRequests,
    blockedEvents,
    probeStatus,
    probeDetail,
    catalog,
    screenshotPng
  };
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
  if (netVisualImpactPct >= 4.0) return "DEGRADED";

  if (netVisualImpactPct >= 0.8) return "COSMETIC_SHIFT";
  return "RESILIENT";
}

function diffUniqueStrings(currentList, baselineList) {
  const baseSet = new Set(baselineList);
  return currentList.filter((msg) => !baseSet.has(msg));
}

export async function runChaosExperiment(
  targetUrl,
  {
    maxPlugs = 3,
    originsToUnplug = null,
    allowLocalFixture = false,
    allowedLocalHosts = [],
    navTimeoutMs = 15000,
    totalBudgetMs = 45000,
    includeImages = false,
    existingBrowser = null
  } = {}
) {
  const startedAt = Date.now();
  const coldStart = isColdStart;
  isColdStart = false;

  const initialValidation = await validateTargetUrl(targetUrl, {
    allowLocalFixture,
    allowedLocalHosts
  });
  if (!initialValidation.allowed) {
    throw new Error(`SSRF_BLOCKED:${initialValidation.reason}`);
  }

  const ownsBrowser = !existingBrowser;
  const browser = existingBrowser || (await launchBrowser());

  try {
    const baselineA = await runSinglePass(browser, targetUrl, {
      allowLocalFixture,
      allowedLocalHosts,
      navTimeoutMs,
      collectCatalog: true
    });

    const baselineB = await runSinglePass(browser, targetUrl, {
      allowLocalFixture,
      allowedLocalHosts,
      navTimeoutMs,
      collectCatalog: false
    });

    const noiseComparison = comparePngBuffers(baselineA.screenshotPng, baselineB.screenshotPng);
    const naturalNoiseDiffPct = noiseComparison.diffPct;

    const clampedMaxPlugs = Math.max(0, Math.min(3, Number(maxPlugs) || 0));
    const chosenOrigins = Array.isArray(originsToUnplug) && originsToUnplug.length > 0
      ? originsToUnplug.slice(0, clampedMaxPlugs)
      : pickOriginsToUnplug(baselineA.catalog, clampedMaxPlugs);

    const experiments = [];
    for (const origin of chosenOrigins) {
      if (Date.now() - startedAt > totalBudgetMs) {
        experiments.push({
          origin,
          skipped: true,
          reason: "TOTAL_BUDGET_EXCEEDED"
        });
        continue;
      }

      const pass = await runSinglePass(browser, targetUrl, {
        blockedOrigins: [origin],
        allowLocalFixture,
        allowedLocalHosts,
        navTimeoutMs,
        collectCatalog: false
      });

      const visual = comparePngBuffers(baselineA.screenshotPng, pass.screenshotPng);
      const netVisualImpactPct = Number(Math.max(0, visual.diffPct - naturalNoiseDiffPct).toFixed(2));
      const newPageErrors = diffUniqueStrings(pass.pageErrors, baselineA.pageErrors);
      const rawNewConsoleErrors = diffUniqueStrings(pass.consoleErrors, baselineA.consoleErrors);
      const blockedUnplugEvents = pass.blockedEvents.filter((e) => e.kind === "unplug");
      const textLossPct = baselineA.textLength > 0
        ? Number(Math.max(0, ((baselineA.textLength - pass.textLength) / baselineA.textLength) * 100).toFixed(2))
        : 0;
      const newBrokenImages = Math.max(0, pass.brokenImages - baselineA.brokenImages);

      // Filter out Chromium's automatic "Failed to load resource: net::ERR_FAILED"
      // noise when it only mirrors our intentional abort of a blocked resource.
      const meaningfulConsoleErrors = rawNewConsoleErrors.filter(
        (msg) => !/^Failed to load resource: net::ERR_FAILED$/i.test(msg)
      );

      const verdict = classifyVerdict({
        navigationError: pass.navigationError,
        probeStatus: pass.probeStatus,
        baselineProbeStatus: baselineA.probeStatus,
        newPageErrors,
        newConsoleErrors: meaningfulConsoleErrors,
        textLossPct,
        newBrokenImages,
        netVisualImpactPct
      });

      const expResult = {
        origin,
        verdict,
        durationMs: pass.durationMs,
        blockedRequestCount: blockedUnplugEvents.length,
        blockedResourceTypes: [...new Set(blockedUnplugEvents.map((e) => e.resourceType))],
        rawVisualDiffPct: visual.diffPct,
        naturalNoiseDiffPct,
        netVisualImpactPct,
        textLossPct,
        newBrokenImages,
        probeStatus: pass.probeStatus,
        probeDetail: pass.probeDetail,
        newPageErrors,
        newConsoleErrors: meaningfulConsoleErrors,
        rawNewConsoleErrorCount: rawNewConsoleErrors.length,
        ssrfBlockedCount: pass.blockedEvents.filter((e) => e.kind === "ssrf").length,
        navigationError: pass.navigationError
      };

      if (includeImages) {
        expResult.screenshotBase64 = pass.screenshotPng.toString("base64");
        expResult.diffPngBase64 = visual.diffPng.toString("base64");
      }

      experiments.push(expResult);
    }

    const report = {
      targetUrl,
      coldStart,
      durationMs: Date.now() - startedAt,
      viewport: VIEWPORT,
      baseline: {
        statusCode: baselineA.statusCode,
        title: baselineA.title,
        textLength: baselineA.textLength,
        totalImages: baselineA.totalImages,
        brokenImages: baselineA.brokenImages,
        probeStatus: baselineA.probeStatus,
        pageErrorCount: baselineA.pageErrors.length,
        consoleErrorCount: baselineA.consoleErrors.length,
        passADurationMs: baselineA.durationMs,
        passBDurationMs: baselineB.durationMs,
        naturalNoiseDiffPct,
        ssrfBlockedCount: baselineA.blockedEvents.filter((e) => e.kind === "ssrf").length
      },
      thirdPartyOrigins: baselineA.catalog,
      experiments
    };

    if (includeImages) {
      report.baselineScreenshotBase64 = baselineA.screenshotPng.toString("base64");
    }

    return report;
  } finally {
    if (ownsBrowser) {
      await browser.close();
    }
  }
}
