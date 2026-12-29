import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SwitchboardApp from "@/components/SwitchboardApp";
import {
  getPublicRunBySlug,
  isBackendConfigured,
  listPublicRunsAndFragility
} from "@/lib/amplify-db";
import { localGetRun, localListSummary } from "@/lib/local-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `${slug} | Pull the Plug Report`,
    description: `Third-party dependency outage replay for ${slug}, powered by AWS Amplify Gen 2 and Lambda.`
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

  const [initialRun, { runs: initialRuns, fragility: initialFragility }] = await Promise.all([
    getPublicRunBySlug(slug),
    listPublicRunsAndFragility()
  ]);

  if (!initialRun) {
    notFound();
  }

  return (
    <SwitchboardApp
      initialRun={initialRun}
      initialRuns={initialRuns}
      initialFragility={initialFragility}
    />
  );
}
