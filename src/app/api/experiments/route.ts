import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { consumeRateLimit, getAdminDb, hashClientIp, isBackendConfigured } from "@/lib/amplify-db";
import { isWorkerConfigured, runCloudFanoutExperiment } from "@/lib/chaos-orchestrator";
import { localListSummary, localSaveRun } from "@/lib/local-store";
import { validatePublicUrl } from "@/lib/ssrf";
import type { ChaosPlug, ChaosRunFull, ChaosRunSummary, OriginFragilityRow, VerdictType } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VERDICT_RANK: Record<string, number> = {
  CRITICAL_OUTAGE: 5,
  DEGRADED: 4,
  NOISY_INCONCLUSIVE: 3,
  COSMETIC_SHIFT: 2,
  RESILIENT: 1
};

function makeSlug(host: string): string {
  const cleanHost = host.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 26) || "site";
  const rand = crypto.randomBytes(3).toString("hex");
  return `${cleanHost}-${rand}`;
}

export async function GET() {
  if (!isBackendConfigured()) {
    return NextResponse.json(localListSummary());
  }
  const db = getAdminDb();

  const [runsRes, plugsRes, statsRes] = await Promise.all([
    db
      .from("chaos_runs")
      .select(
        "id, slug, target_url, target_host, page_title, status, is_featured, baseline_status_code, baseline_noise_pct, noisy_baseline, baseline_duration_ms, total_duration_ms, third_party_count, created_at"
      )
      .eq("is_public", true)
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(20),
    db.from("chaos_plugs").select("run_id, verdict"),
    db.from("origin_verdict_stats").select("*").limit(20)
  ]);

  if (runsRes.error) {
    return NextResponse.json({ error: runsRes.error.message }, { status: 500 });
  }

  const worstByRun = new Map<string, VerdictType>();
  for (const row of (plugsRes.data || []) as Array<{ run_id: string; verdict: VerdictType }>) {
    const prev = worstByRun.get(row.run_id);
    if (!prev || (VERDICT_RANK[row.verdict] || 0) > (VERDICT_RANK[prev] || 0)) {
      worstByRun.set(row.run_id, row.verdict);
    }
  }

  const runs: ChaosRunSummary[] = ((runsRes.data || []) as ChaosRunSummary[]).map((r) => ({
    ...r,
    baseline_noise_pct: Number(r.baseline_noise_pct),
    worst_verdict: worstByRun.get(r.id) || "NONE"
  }));

  const fragility: OriginFragilityRow[] = ((statsRes.data || []) as OriginFragilityRow[]).map((s) => ({
    ...s,
    avg_net_visual_impact_pct: Number(s.avg_net_visual_impact_pct)
  }));

  return NextResponse.json({ runs, fragility });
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

  // Dev-only path when AMPLIFY_BACKEND_URL is unset locally (never active on Amplify Gen 3).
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

  const db = getAdminDb();

  // Return recent cached run (< 10 minutes) unless forceFresh or authorized showcase seed.
  if (!body.forceFresh && !isAuthorizedAdmin) {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: cachedRun } = await db
      .from("chaos_runs")
      .select("*")
      .eq("target_url", targetUrl)
      .eq("is_public", true)
      .gte("created_at", tenMinAgo)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (cachedRun) {
      const typedRun = cachedRun as Omit<ChaosRunFull, "plugs">;
      const { data: cachedPlugs } = await db
        .from("chaos_plugs")
        .select("*")
        .eq("run_id", typedRun.id)
        .order("plug_order", { ascending: true });
      return NextResponse.json({
        slug: typedRun.slug,
        cached: true,
        run: {
          ...typedRun,
          baseline_noise_pct: Number(typedRun.baseline_noise_pct),
          plugs: ((cachedPlugs || []) as ChaosPlug[]).map((p) => ({
            ...p,
            raw_visual_diff_pct: Number(p.raw_visual_diff_pct),
            net_visual_impact_pct: Number(p.net_visual_impact_pct),
            text_loss_pct: Number(p.text_loss_pct)
          }))
        }
      });
    }
  }

  // Enforce Postgres-backed rate limit for public callers.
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

    const { data: insertedRun, error: runErr } = await db
      .from("chaos_runs")
      .insert({
        slug,
        target_url: result.targetUrl,
        target_host: result.targetHost,
        page_title: result.pageTitle,
        status: "completed",
        is_featured: isAuthorizedAdmin,
        is_public: true,
        baseline_status_code: result.baselineStatusCode,
        baseline_noise_pct: result.baselineNoisePct,
        noisy_baseline: result.noisyBaseline,
        baseline_duration_ms: result.baselineDurationMs,
        total_duration_ms: result.totalDurationMs,
        third_party_count: result.thirdPartyCount,
        baseline_screenshot_b64: result.baselineScreenshotB64,
        baseline_meta: result.baselineMeta
      })
      .select("*")
      .single();

    if (runErr || !insertedRun) {
      return NextResponse.json(
        { error: `Failed to save experiment: ${runErr?.message || "unknown"}` },
        { status: 500 }
      );
    }

    const runRow = insertedRun as Omit<ChaosRunFull, "plugs">;
    let savedPlugs: ChaosPlug[] = [];

    if (result.plugs.length > 0) {
      const { data: insertedPlugs, error: plugErr } = await db
        .from("chaos_plugs")
        .insert(
          result.plugs.map((p) => ({
            run_id: runRow.id,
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
            screenshot_b64: p.screenshotB64
          }))
        )
        .select("*")
        .order("plug_order", { ascending: true });

      if (plugErr) {
        return NextResponse.json({ error: `Failed to save plug results: ${plugErr.message}` }, { status: 500 });
      }
      savedPlugs = (insertedPlugs || []) as ChaosPlug[];
    }

    return NextResponse.json({
      slug: runRow.slug,
      cached: false,
      run: {
        ...runRow,
        baseline_noise_pct: Number(runRow.baseline_noise_pct),
        plugs: savedPlugs.map((p) => ({
          ...p,
          raw_visual_diff_pct: Number(p.raw_visual_diff_pct),
          net_visual_impact_pct: Number(p.net_visual_impact_pct),
          text_loss_pct: Number(p.text_loss_pct)
        }))
      }
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Chaos experiment failed: ${err instanceof Error ? err.message : String(err)}` },
      { status: 502 }
    );
  }
}
