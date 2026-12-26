import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium as playwrightChromium } from "playwright-core";
import { attachSsrfRouteGuard, validateTargetUrl } from "./ssrf-guard.mjs";

const VIEWPORT = { width: 960, height: 540 };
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
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function launchLeanBrowser() {
  const onLambda = Boolean(
    process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.AWS_EXECUTION_ENV?.startsWith("AWS_Lambda")
  );
  if (onLambda) {
    const sparticuz = (await import("@sparticuz/chromium")).default;
    // Skip SwiftShader software Vulkan extraction and WebGL stack to fit cleanly inside 512 MB Free Plan Lambda.
    sparticuz.setGraphicsMode = false;
    const executablePath = await sparticuz.executablePath();
    const trimmedArgs = sparticuz.args.map((arg) => {
      if (arg.startsWith("--window-size=")) return "--window-size=960,540";
      if (arg.startsWith("--disk-cache-size=")) return "--disk-cache-size=4194304";
      return arg;
    });
    trimmedArgs.push(
      "--js-flags=--max-old-space-size=96",
      "--disable-gpu",
      "--disable-software-rasterizer",
      "--disable-gpu-compositing"
    );
    return playwrightChromium.launch({
      args: trimmedArgs,
      executablePath,
      headless: true
    });
  }

  const localExe = findLocalBrowserExecutable();
  if (!localExe) {
    throw new Error("No local Chrome/Edge/Chromium binary found.");
  }
  return playwrightChromium.launch({
    executablePath: localExe,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  });
}

function sha256Short(text) {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function normalizeErrorText(msg) {
  return String(msg || "").replace(/\s+/g, " ").trim().slice(0, 220);
}

export async function runSinglePassWorker(
  targetUrl,
  {
    blockedOrigins = [],
    collectCatalog = true,
    includeImage = true,
    allowLocalFixture = false,
    allowedLocalHosts = [],
    navTimeoutMs = 18000,
    settleMs = 700
  } = {}
) {
  const startedAt = Date.now();
  const coldStart = isColdStart;
  isColdStart = false;

  const initialCheck = await validateTargetUrl(targetUrl, {
    allowLocalFixture,
    allowedLocalHosts
  });
  if (!initialCheck.allowed) {
    throw new Error(`SSRF_BLOCKED:${initialCheck.reason}`);
  }

  const browser = await launchLeanBrowser();
  let context = null;

  try {
    context = await browser.newContext({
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
    const pageOrigin = new URL(targetUrl).origin.toLowerCase();

    await attachSsrfRouteGuard(context, {
      allowLocalFixture,
      allowedLocalHosts,
      blockedOrigins,
      onBlocked: (ev) => blockedEvents.push(ev)
    });

    const page = await context.newPage();
    page.setDefaultTimeout(navTimeoutMs);

    page.on("console", (msg) => {
      if (msg.type() === "error" && consoleErrors.length < 30) {
        consoleErrors.push(normalizeErrorText(msg.text()));
      }
    });
    page.on("pageerror", (err) => {
      if (pageErrors.length < 20) {
        pageErrors.push(normalizeErrorText(err.message || String(err)));
      }
    });
    page.on("requestfailed", (req) => {
      if (failedRequests.length < 40) {
        failedRequests.push({
          url: req.url().slice(0, 200),
          resourceType: req.resourceType(),
          failure: req.failure()?.errorText || "unknown"
        });
      }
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
          if (entry.sampleUrls.length < 2) entry.sampleUrls.push(urlStr.slice(0, 200));
          originMap.set(orig, entry);
        } catch {
          // ignore malformed URL
        }
      });
    }

    let statusCode = null;
    let navigationError = null;
    try {
      const resp = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: navTimeoutMs });
      statusCode = resp ? resp.status() : null;
      await page.waitForLoadState("load", { timeout: 2500 }).catch(() => {});
      if (settleMs > 0) await page.waitForTimeout(settleMs);
    } catch (err) {
      navigationError = normalizeErrorText(err.message || String(err));
    }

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
        return {
          title: document.title || "",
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

    let screenshotBase64 = null;
    let screenshotError = null;
    if (includeImage) {
      try {
        const buf = await page.screenshot({
          type: "jpeg",
          quality: 68,
          fullPage: false,
          animations: "disabled",
          timeout: 25000
        });
        screenshotBase64 = buf.toString("base64");
      } catch (err) {
        screenshotError = normalizeErrorText(err.message || String(err));
      }
    }

    const catalog = [...originMap.values()].map((entry) => ({
      origin: entry.origin,
      hostname: entry.hostname,
      requestCount: entry.requestCount,
      resourceTypes: [...entry.resourceTypes],
      sampleUrls: entry.sampleUrls
    }));

    return {
      targetUrl,
      blockedOrigins,
      coldStart,
      durationMs: Date.now() - startedAt,
      memoryLimitMb: Number(process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE || 0),
      viewport: VIEWPORT,
      pass: {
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
        screenshotMime: screenshotBase64 ? "image/jpeg" : null,
        screenshotBase64,
        screenshotError
      }
    };
  } finally {
    if (context) {
      await context.close().catch(() => {});
    }
    await browser.close().catch(() => {});
  }
}
