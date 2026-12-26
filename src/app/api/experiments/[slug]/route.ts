import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, isBackendConfigured } from "@/lib/amplify-db";
import { localGetRun } from "@/lib/local-store";
import type { ChaosPlug, ChaosRunFull } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  if (!isBackendConfigured()) {
    const localRun = localGetRun(slug);
    if (!localRun) {
      return NextResponse.json({ error: "Experiment not found." }, { status: 404 });
    }
    return NextResponse.json({ run: localRun });
  }
  const db = getAdminDb();

  const { data: runRow, error: runErr } = await db
    .from("chaos_runs")
    .select("*")
    .eq("slug", slug)
    .eq("is_public", true)
    .maybeSingle();

  if (runErr) {
    return NextResponse.json({ error: runErr.message }, { status: 500 });
  }
  if (!runRow) {
    return NextResponse.json({ error: "Experiment not found." }, { status: 404 });
  }

  const baseRun = runRow as Omit<ChaosRunFull, "plugs">;
  const { data: plugsData, error: plugErr } = await db
    .from("chaos_plugs")
    .select("*")
    .eq("run_id", baseRun.id)
    .order("plug_order", { ascending: true });

  if (plugErr) {
    return NextResponse.json({ error: plugErr.message }, { status: 500 });
  }

  return NextResponse.json({
    run: {
      ...baseRun,
      baseline_noise_pct: Number(baseRun.baseline_noise_pct),
      plugs: ((plugsData || []) as ChaosPlug[]).map((p) => ({
        ...p,
        raw_visual_diff_pct: Number(p.raw_visual_diff_pct),
        net_visual_impact_pct: Number(p.net_visual_impact_pct),
        text_loss_pct: Number(p.text_loss_pct)
      }))
    }
  });
}
