import fs from "node:fs";
import path from "node:path";
import type { ChaosRunFull, ChaosRunSummary, OriginFragilityRow, VerdictType } from "./types";

const LOCAL_STORE_PATH = path.join(process.cwd(), ".local-runs-store.json");

const VERDICT_RANK: Record<string, number> = {
  CRITICAL_OUTAGE: 5,
  DEGRADED: 4,
  NOISY_INCONCLUSIVE: 3,
  COSMETIC_SHIFT: 2,
  RESILIENT: 1
};

function readAll(): ChaosRunFull[] {
  try {
    if (!fs.existsSync(LOCAL_STORE_PATH)) return [];
    const raw = fs.readFileSync(LOCAL_STORE_PATH, "utf8");
    const parsed = JSON.parse(raw) as ChaosRunFull[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(runs: ChaosRunFull[]): void {
  fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(runs, null, 2), "utf8");
}

export function localSaveRun(run: ChaosRunFull): void {
  const all = readAll().filter((r) => r.slug !== run.slug);
  all.unshift(run);
  writeAll(all.slice(0, 20));
}

export function localGetRun(slug: string): ChaosRunFull | null {
  return readAll().find((r) => r.slug === slug) || null;
}

export function localListSummary(): { runs: ChaosRunSummary[]; fragility: OriginFragilityRow[] } {
  const all = readAll();
  const runs: ChaosRunSummary[] = all.map((r) => {
    let worst: VerdictType | "NONE" = "NONE";
    for (const p of r.plugs) {
      if (worst === "NONE" || (VERDICT_RANK[p.verdict] || 0) > (VERDICT_RANK[worst] || 0)) {
        worst = p.verdict;
      }
    }
    return {
      id: r.id,
      slug: r.slug,
      target_url: r.target_url,
      target_host: r.target_host,
      page_title: r.page_title,
      status: r.status,
      is_featured: r.is_featured,
      baseline_status_code: r.baseline_status_code,
      baseline_noise_pct: r.baseline_noise_pct,
      noisy_baseline: r.noisy_baseline,
      baseline_duration_ms: r.baseline_duration_ms,
      total_duration_ms: r.total_duration_ms,
      third_party_count: r.third_party_count,
      created_at: r.created_at,
      worst_verdict: worst
    };
  });

  const stats = new Map<string, OriginFragilityRow & { sumImpact: number }>();
  for (const r of all) {
    for (const p of r.plugs) {
      const key = p.origin;
      const cur = stats.get(key) || {
        hostname: p.hostname,
        origin: p.origin,
        total_tests: 0,
        critical_count: 0,
        degraded_count: 0,
        noisy_count: 0,
        cosmetic_count: 0,
        resilient_count: 0,
        avg_net_visual_impact_pct: 0,
        sumImpact: 0
      };
      cur.total_tests += 1;
      cur.sumImpact += p.net_visual_impact_pct;
      if (p.verdict === "CRITICAL_OUTAGE") cur.critical_count += 1;
      else if (p.verdict === "DEGRADED") cur.degraded_count += 1;
      else if (p.verdict === "NOISY_INCONCLUSIVE") cur.noisy_count += 1;
      else if (p.verdict === "COSMETIC_SHIFT") cur.cosmetic_count += 1;
      else cur.resilient_count += 1;
      stats.set(key, cur);
    }
  }

  const fragility: OriginFragilityRow[] = [...stats.values()]
    .map(({ sumImpact, ...row }) => ({
      ...row,
      avg_net_visual_impact_pct: Number((sumImpact / Math.max(1, row.total_tests)).toFixed(2))
    }))
    .sort((a, b) => b.critical_count - a.critical_count || b.degraded_count - a.degraded_count || b.total_tests - a.total_tests);

  return { runs, fragility };
}
