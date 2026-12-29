import SwitchboardApp from "@/components/SwitchboardApp";
import {
  getPublicRunBySlug,
  isBackendConfigured,
  listPublicRunsAndFragility
} from "@/lib/amplify-db";
import { localGetRun, localListSummary } from "@/lib/local-store";
import type { ChaosRunFull, ChaosRunSummary, OriginFragilityRow } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const { runs: initialRuns, fragility: initialFragility } = await listPublicRunsAndFragility();
    let initialRun: ChaosRunFull | null = null;
    if (initialRuns.length > 0) {
      const preferred =
        initialRuns.find((r) => r.page_title.includes("RoastLab")) ||
        initialRuns.find((r) => r.is_featured) ||
        initialRuns[0];
      initialRun = await getPublicRunBySlug(preferred.slug);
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
