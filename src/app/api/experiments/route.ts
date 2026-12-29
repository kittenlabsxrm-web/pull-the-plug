import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  consumeRateLimit,
  findRecentCachedRun,
  hashClientIp,
  isBackendConfigured,
  listPublicRunsAndFragility,
  saveExperimentRun
} from "@/lib/amplify-db";
import { isWorkerConfigured, runCloudFanoutExperiment } from "@/lib/chaos-orchestrator";
import { localListSummary, localSaveRun } from "@/lib/local-store";
import { validatePublicUrl } from "@/lib/ssrf";
import type { ChaosRunFull } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function makeSlug(host: string): string {
  const cleanHost = host.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 26) || "site";
  const rand = crypto.randomBytes(3).toString("hex");
  return `${cleanHost}-${rand}`;
}

export async function GET() {
  if (!isBackendConfigured()) {
    return NextResponse.json(localListSummary());
  }
  try {
    const data = await listPublicRunsAndFragility();
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isWorkerConfigured()) {
    return NextResponse.json(
      { error: "Chaos worker is not configured yet." },
      { status: 503 }
    );
  }
  const hasDb = isBackendConfigured();

  let body: { url?: string; forceFresh?: boolean; featured?: boolean; adminKey?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const rawUrl = String(body.url || "").trim();
  if (!rawUrl) {
    return NextResponse.json({ error: "Please enter a public http:// or https:// URL." }, { status: 400 });
  }

  const normalizedInput = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const check = await validatePublicUrl(normalizedInput);
  if (!check.allowed) {
    return NextResponse.json(
      { error: `URL blocked by SSRF guard (${check.reason}). Only public websites are allowed.` },
      { status: 400 }
    );
  }

  const targetUrl = check.url.toString();

  // Check if the caller provided the server secret to mark an official featured showcase run.
  const isAuthorizedAdmin =
    Boolean(body.featured) &&
    Boolean(body.adminKey) &&
    Boolean(process.env.CHAOS_WORKER_SECRET) &&
    body.adminKey!.length === process.env.CHAOS_WORKER_SECRET!.length &&
    crypto.timingSafeEqual(
      Buffer.from(body.adminKey!, "utf8"),
      Buffer.from(process.env.CHAOS_WORKER_SECRET!, "utf8")
    );

  // Dev-only path when Amplify Data backend is unset locally.
  if (!hasDb) {
    try {
      const result = await runCloudFanoutExperiment(targetUrl, 3);
      const slug = makeSlug(result.targetHost);
      const nowIso = new Date().toISOString();
      const runId = crypto.randomUUID();
      const localRun: ChaosRunFull = {
        id: runId,
        slug,
        target_url: result.targetUrl,
        target_host: result.targetHost,
        page_title: result.pageTitle,
        status: "completed",
        is_featured: Boolean(isAuthorizedAdmin),
        baseline_status_code: result.baselineStatusCode,
        baseline_noise_pct: result.baselineNoisePct,
        noisy_baseline: result.noisyBaseline,
        baseline_duration_ms: result.baselineDurationMs,
        total_duration_ms: result.totalDurationMs,
        third_party_count: result.thirdPartyCount,
        baseline_screenshot_b64: result.baselineScreenshotB64,
        baseline_meta: result.baselineMeta,
        created_at: nowIso,
        plugs: result.plugs.map((p) => ({
          id: crypto.randomUUID(),
          run_id: runId,
          plug_order: p.plugOrder,
          origin: p.origin,
          hostname: p.hostname,
          verdict: p.verdict,
          resource_types: p.resourceTypes,
          blocked_request_count: p.blockedRequestCount,
          raw_visual_diff_pct: p.rawVisualDiffPct,
          net_visual_impact_pct: p.netVisualImpactPct,
          text_loss_pct: p.textLossPct,
          new_broken_images: p.newBrokenImages,
          probe_status: p.probeStatus,
          probe_detail: p.probeDetail,
          new_page_errors: p.newPageErrors,
          new_console_errors: p.newConsoleErrors,
          worker_duration_ms: p.workerDurationMs,
          screenshot_b64: p.screenshotB64,
          created_at: nowIso
        }))
      };
      localSaveRun(localRun);
      return NextResponse.json({ slug, cached: false, run: localRun });
    } catch (err) {
      return NextResponse.json(
        { error: `Chaos experiment failed: ${err instanceof Error ? err.message : String(err)}` },
        { status: 502 }
      );
    }
  }

  // Return recent cached run (< 10 minutes) unless forceFresh or authorized showcase seed.
  if (!body.forceFresh && !isAuthorizedAdmin) {
    try {
      const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const cachedRun = await findRecentCachedRun(targetUrl, tenMinAgo);
      if (cachedRun) {
        return NextResponse.json({
          slug: cachedRun.slug,
          cached: true,
          run: cachedRun
        });
      }
    } catch {
      // Cache lookup miss should not block running a fresh experiment.
    }
  }

  // Enforce DynamoDB-backed rate limit for public callers.
  if (!isAuthorizedAdmin) {
    const forwarded = req.headers.get("x-forwarded-for") || "unknown";
    const clientIp = forwarded.split(",")[0].trim();
    const rl = await consumeRateLimit(hashClientIp(clientIp));
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit reached (${rl.reason}). Please browse a saved run or retry later.` },
        { status: 429 }
      );
    }
  }

  try {
    const result = await runCloudFanoutExperiment(targetUrl, 3);
    const slug = makeSlug(result.targetHost);

    const saved = await saveExperimentRun({
      slug,
      targetUrl: result.targetUrl,
      targetHost: result.targetHost,
      pageTitle: result.pageTitle,
      isFeatured: isAuthorizedAdmin,
      baselineStatusCode: result.baselineStatusCode,
      baselineNoisePct: result.baselineNoisePct,
      noisyBaseline: result.noisyBaseline,
      baselineDurationMs: result.baselineDurationMs,
      totalDurationMs: result.totalDurationMs,
      thirdPartyCount: result.thirdPartyCount,
      baselineScreenshotB64: result.baselineScreenshotB64,
      baselineMeta: result.baselineMeta,
      plugs: result.plugs
    });

    return NextResponse.json({
      slug: saved.slug,
      cached: false,
      run: saved
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Chaos experiment failed: ${err instanceof Error ? err.message : String(err)}` },
      { status: 502 }
    );
  }
}
