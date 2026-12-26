import { NextResponse } from "next/server";
import { isBackendConfigured } from "@/lib/amplify-db";
import { isWorkerConfigured } from "@/lib/chaos-orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    backendConfigured: isBackendConfigured(),
    workerConfigured: isWorkerConfigured(),
    region: process.env.AWS_REGION || "us-east-1"
  });
}
