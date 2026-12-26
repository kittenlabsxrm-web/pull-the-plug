import crypto from "node:crypto";
import { createClientFromEnv } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

type BackendClient = ReturnType<typeof createClientFromEnv>;

let _adminClient: BackendClient | null = null;
let _publicClient: BackendClient | null = null;

export function isBackendConfigured(): boolean {
  return Boolean(process.env.AMPLIFY_BACKEND_URL);
}

// Lazily construct SigV4 service_role client so next build succeeds when env vars are unset.
export function getAdminDb(): BackendClient {
  if (!_adminClient) {
    _adminClient = createClientFromEnv({
      awsCredentialsProvider: fromNodeProviderChain()
    });
  }
  return _adminClient;
}

export function getPublicDb(): BackendClient {
  if (!_publicClient) {
    _publicClient = createClientFromEnv();
  }
  return _publicClient;
}

export function hashClientIp(ip: string): string {
  return crypto.createHash("sha256").update(`ptp-rl:${ip}`).digest("hex").slice(0, 16);
}

export async function consumeRateLimit(
  ipHash: string,
  { perIpPerHour = 10, globalPerDay = 80 } = {}
): Promise<{ allowed: boolean; reason?: string }> {
  const admin = getAdminDb();
  const now = new Date();
  const hourBucket = `ip:${ipHash}:${now.toISOString().slice(0, 13)}`;
  const dayBucket = `global:${now.toISOString().slice(0, 10)}`;

  for (const [key, limit, label] of [
    [hourBucket, perIpPerHour, "IP_HOURLY_LIMIT"],
    [dayBucket, globalPerDay, "GLOBAL_DAILY_LIMIT"]
  ] as const) {
    const { data: existing, error: selErr } = await admin
      .from("rate_limits")
      .select("hit_count")
      .eq("bucket_key", key)
      .maybeSingle();

    if (selErr) {
      return { allowed: false, reason: "RATE_LIMIT_CHECK_FAILED" };
    }

    const currentCount = Number((existing as { hit_count?: number } | null)?.hit_count ?? 0);
    if (currentCount >= limit) {
      return { allowed: false, reason: label };
    }

    const { error: upsertErr } = await admin
      .from("rate_limits")
      .upsert(
        {
          bucket_key: key,
          hit_count: currentCount + 1,
          updated_at: now.toISOString()
        },
        { onConflict: "bucket_key" }
      );

    if (upsertErr) {
      return { allowed: false, reason: "RATE_LIMIT_UPDATE_FAILED" };
    }
  }

  return { allowed: true };
}
