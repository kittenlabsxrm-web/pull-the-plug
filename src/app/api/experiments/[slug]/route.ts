import { NextRequest, NextResponse } from "next/server";
import { getPublicRunBySlug, isBackendConfigured } from "@/lib/amplify-db";
import { localGetRun } from "@/lib/local-store";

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

  try {
    const run = await getPublicRunBySlug(slug);
    if (!run) {
      return NextResponse.json({ error: "Experiment not found." }, { status: 404 });
    }
    return NextResponse.json({ run });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
