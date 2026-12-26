import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SwitchboardApp from "@/components/SwitchboardApp";
import { getAdminDb, isBackendConfigured } from "@/lib/amplify-db";
import { localGetRun, localListSummary } from "@/lib/local-store";
import type { ChaosPlug, ChaosRunFull, ChaosRunSummary, OriginFragilityRow, VerdictType } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VERDICT_RANK: Record<string, number> = {
  CRITICAL_OUTAGE: 5,
  DEGRADED: 4,
  NOISY_INCONCLUSIVE: 3,
  COSMETIC_SHIFT: 2,
  RESILIENT: 1
};

export async function generateMetadata({
  params
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} | Pull the Plug Report`,
    description: `Third-party dependency outage replay for ${slug}, powered by AWS Amplify Gen 3 and Lambda.`
  };
}

export default async function ReportPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isBackendConfigured()) {
    const localRun = localGetRun(slug);
    if (!localRun) notFound();
    const summary = localListSummary();
    return (
      <SwitchboardApp
        initialRun={localRun}
        initialRuns={summary.runs}
        initialFragility={summary.fragility}
      />
    );
  }
  const db = getAdminDb();

  const [targetRes, runsRes, plugsMetaRes, statsRes] = await Promise.all([
    db.from("chaos_runs").select("*").eq("slug", slug).eq("is_public", true).maybeSingle(),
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

  if (!targetRes.data) {
    notFound();
  }

  const base = targetRes.data as Omit<ChaosRunFull, "plugs">;
  const { data: fullPlugs } = await db
    .from("chaos_plugs")
    .select("*")
    .eq("run_id", base.id)
    .order("plug_order", { ascending: true });

  const initialRun: ChaosRunFull = {
    ...base,
    baseline_noise_pct: Number(base.baseline_noise_pct),
    plugs: ((fullPlugs || []) as ChaosPlug[]).map((p) => ({
      ...p,
      raw_visual_diff_pct: Number(p.raw_visual_diff_pct),
      net_visual_impact_pct: Number(p.net_visual_impact_pct),
      text_loss_pct: Number(p.text_loss_pct)
    }))
  };

  const worstByRun = new Map<string, VerdictType>();
  for (const row of (plugsMetaRes.data || []) as Array<{ run_id: string; verdict: VerdictType }>) {
    const prev = worstByRun.get(row.run_id);
    if (!prev || (VERDICT_RANK[row.verdict] || 0) > (VERDICT_RANK[prev] || 0)) {
      worstByRun.set(row.run_id, row.verdict);
    }
  }

  const initialRuns: ChaosRunSummary[] = ((runsRes.data || []) as ChaosRunSummary[]).map((r) => ({
    ...r,
    baseline_noise_pct: Number(r.baseline_noise_pct),
    worst_verdict: worstByRun.get(r.id) || "NONE"
  }));

  const initialFragility: OriginFragilityRow[] = ((statsRes.data || []) as OriginFragilityRow[]).map((s) => ({
    ...s,
    avg_net_visual_impact_pct: Number(s.avg_net_visual_impact_pct)
  }));

  return (
    <SwitchboardApp
      initialRun={initialRun}
      initialRuns={initialRuns}
      initialFragility={initialFragility}
    />
  );
}
