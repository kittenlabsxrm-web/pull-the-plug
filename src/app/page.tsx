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

async function loadInitialData(): Promise<{
  initialRun: ChaosRunFull | null;
  initialRuns: ChaosRunSummary[];
  initialFragility: OriginFragilityRow[];
}> {
  if (!isBackendConfigured()) {
    const summary = localListSummary();
    const first = summary.runs[0];
    return {
      initialRun: first ? localGetRun(first.slug) : null,
      initialRuns: summary.runs,
      initialFragility: summary.fragility
    };
  }

  try {
    const db = getAdminDb();
    const [runsRes, plugsMetaRes, statsRes] = await Promise.all([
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

    let initialRun: ChaosRunFull | null = null;
    if (initialRuns.length > 0) {
      const preferred =
        initialRuns.find((r) => r.page_title.includes("RoastLab")) ||
        initialRuns.find((r) => r.is_featured) ||
        initialRuns[0];

      const [{ data: fullRow }, { data: fullPlugs }] = await Promise.all([
        db.from("chaos_runs").select("*").eq("id", preferred.id).maybeSingle(),
        db.from("chaos_plugs").select("*").eq("run_id", preferred.id).order("plug_order", { ascending: true })
      ]);

      if (fullRow) {
        const base = fullRow as Omit<ChaosRunFull, "plugs">;
        initialRun = {
          ...base,
          baseline_noise_pct: Number(base.baseline_noise_pct),
          plugs: ((fullPlugs || []) as ChaosPlug[]).map((p) => ({
            ...p,
            raw_visual_diff_pct: Number(p.raw_visual_diff_pct),
            net_visual_impact_pct: Number(p.net_visual_impact_pct),
            text_loss_pct: Number(p.text_loss_pct)
          }))
        };
      }
    }

    return { initialRun, initialRuns, initialFragility };
  } catch {
    return { initialRun: null, initialRuns: [], initialFragility: [] };
  }
}

export default async function HomePage() {
  const data = await loadInitialData();
  return (
    <SwitchboardApp
      initialRun={data.initialRun}
      initialRuns={data.initialRuns}
      initialFragility={data.initialFragility}
    />
  );
}
