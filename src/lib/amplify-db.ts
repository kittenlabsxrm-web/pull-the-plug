import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  ChaosPlug,
  ChaosRunFull,
  ChaosRunSummary,
  OriginFragilityRow,
  VerdictType
} from "./types";

interface AmplifyDataConfig {
  url: string;
  apiKey: string;
}

const VERDICT_RANK: Record<string, number> = {
  CRITICAL_OUTAGE: 5,
  DEGRADED: 4,
  NOISY_INCONCLUSIVE: 3,
  COSMETIC_SHIFT: 2,
  RESILIENT: 1
};

let _cachedOutputs: AmplifyDataConfig | null | undefined;

function resolveAmplifyDataConfig(): AmplifyDataConfig | null {
  const envUrl = process.env.AMPLIFY_DATA_URL?.trim();
  const envKey = process.env.AMPLIFY_DATA_API_KEY?.trim();
  if (envUrl && envKey) {
    return { url: envUrl, apiKey: envKey };
  }

  if (_cachedOutputs !== undefined) {
    return _cachedOutputs;
  }

  try {
    const outputsPath = path.join(process.cwd(), "amplify_outputs.json");
    if (fs.existsSync(outputsPath)) {
      const raw = JSON.parse(fs.readFileSync(outputsPath, "utf8")) as {
        data?: { url?: string; api_key?: string };
      };
      if (raw.data?.url && raw.data?.api_key) {
        _cachedOutputs = { url: raw.data.url, apiKey: raw.data.api_key };
        return _cachedOutputs;
      }
    }
  } catch {
    // Ignore missing or unreadable local outputs file
  }

  _cachedOutputs = null;
  return null;
}

export function isBackendConfigured(): boolean {
  return Boolean(resolveAmplifyDataConfig());
}

async function gql<T>(
  query: string,
  variables: Record<string, unknown> = {}
): Promise<T> {
  const cfg = resolveAmplifyDataConfig();
  if (!cfg) {
    throw new Error("Amplify Data backend is not configured.");
  }

  const res = await fetch(cfg.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": cfg.apiKey
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store"
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`AppSync HTTP ${res.status}: ${text.slice(0, 240)}`);
  }

  const payload = (await res.json()) as {
    data?: T;
    errors?: Array<{ message: string }>;
  };

  if (payload.errors && payload.errors.length > 0) {
    throw new Error(payload.errors.map((e) => e.message).join("; "));
  }
  if (!payload.data) {
    throw new Error("AppSync returned empty data payload.");
  }
  return payload.data;
}

function safeParseJson<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

interface RawRunRow {
  id: string;
  slug: string;
  target_url: string;
  target_host: string;
  page_title: string;
  status: string;
  is_featured: boolean;
  is_public: boolean;
  baseline_status_code: number | null;
  baseline_noise_pct: number;
  noisy_baseline: boolean;
  baseline_duration_ms: number;
  total_duration_ms: number;
  third_party_count: number;
  baseline_screenshot_b64?: string | null;
  baseline_meta?: unknown;
  created_at: string;
}

interface RawPlugRow {
  id: string;
  run_id: string;
  plug_order: number;
  origin: string;
  hostname: string;
  verdict: string;
  resource_types?: string[] | null;
  blocked_request_count: number;
  raw_visual_diff_pct: number;
  net_visual_impact_pct: number;
  text_loss_pct: number;
  new_broken_images: number;
  probe_status: string;
  probe_detail?: string | null;
  new_page_errors?: unknown;
  new_console_errors?: unknown;
  worker_duration_ms: number;
  screenshot_b64?: string | null;
  created_at: string;
}

function toChaosPlug(row: RawPlugRow): ChaosPlug {
  return {
    id: row.id,
    run_id: row.run_id,
    plug_order: Number(row.plug_order),
    origin: row.origin,
    hostname: row.hostname,
    verdict: row.verdict as VerdictType,
    resource_types: Array.isArray(row.resource_types) ? row.resource_types : [],
    blocked_request_count: Number(row.blocked_request_count),
    raw_visual_diff_pct: Number(row.raw_visual_diff_pct),
    net_visual_impact_pct: Number(row.net_visual_impact_pct),
    text_loss_pct: Number(row.text_loss_pct),
    new_broken_images: Number(row.new_broken_images),
    probe_status: row.probe_status,
    probe_detail: row.probe_detail ?? null,
    new_page_errors: safeParseJson<string[]>(row.new_page_errors, []),
    new_console_errors: safeParseJson<string[]>(row.new_console_errors, []),
    worker_duration_ms: Number(row.worker_duration_ms),
    screenshot_b64: row.screenshot_b64 ?? null,
    created_at: row.created_at
  };
}

function toChaosRunFull(row: RawRunRow, plugs: RawPlugRow[]): ChaosRunFull {
  return {
    id: row.id,
    slug: row.slug,
    target_url: row.target_url,
    target_host: row.target_host,
    page_title: row.page_title,
    status: row.status,
    is_featured: Boolean(row.is_featured),
    baseline_status_code: row.baseline_status_code ?? null,
    baseline_noise_pct: Number(row.baseline_noise_pct),
    noisy_baseline: Boolean(row.noisy_baseline),
    baseline_duration_ms: Number(row.baseline_duration_ms),
    total_duration_ms: Number(row.total_duration_ms),
    third_party_count: Number(row.third_party_count),
    baseline_screenshot_b64: row.baseline_screenshot_b64 ?? null,
    baseline_meta: safeParseJson<ChaosRunFull["baseline_meta"]>(row.baseline_meta, {}),
    created_at: row.created_at,
    plugs: plugs.map(toChaosPlug).sort((a, b) => a.plug_order - b.plug_order)
  };
}

const RUN_SUMMARY_FIELDS = `
  id
  slug
  target_url
  target_host
  page_title
  status
  is_featured
  is_public
  baseline_status_code
  baseline_noise_pct
  noisy_baseline
  baseline_duration_ms
  total_duration_ms
  third_party_count
  created_at
`;

const RUN_FULL_FIELDS = `
  ${RUN_SUMMARY_FIELDS}
  baseline_screenshot_b64
  baseline_meta
`;

const PLUG_META_FIELDS = `
  run_id
  origin
  hostname
  verdict
  net_visual_impact_pct
`;

const PLUG_FULL_FIELDS = `
  id
  run_id
  plug_order
  origin
  hostname
  verdict
  resource_types
  blocked_request_count
  raw_visual_diff_pct
  net_visual_impact_pct
  text_loss_pct
  new_broken_images
  probe_status
  probe_detail
  new_page_errors
  new_console_errors
  worker_duration_ms
  screenshot_b64
  created_at
`;

async function listPaginated<T>(
  query: string,
  field: string,
  maxPages = 5
): Promise<T[]> {
  const items: T[] = [];
  let nextToken: string | null = null;
  for (let i = 0; i < maxPages; i++) {
    const data: Record<string, { items?: T[]; nextToken?: string | null }> = await gql(
      query,
      { limit: 100, nextToken }
    );
    const page = data[field];
    if (page?.items) {
      items.push(...page.items);
    }
    nextToken = page?.nextToken ?? null;
    if (!nextToken) break;
  }
  return items;
}

export async function listPublicRunsAndFragility(): Promise<{
  runs: ChaosRunSummary[];
  fragility: OriginFragilityRow[];
}> {
  const [rawRuns, rawPlugs] = await Promise.all([
    listPaginated<RawRunRow>(
      `query ListRunsMeta($limit: Int, $nextToken: String) {
        listChaosRuns(limit: $limit, nextToken: $nextToken) {
          items { ${RUN_SUMMARY_FIELDS} }
          nextToken
        }
      }`,
      "listChaosRuns"
    ),
    listPaginated<Pick<RawPlugRow, "run_id" | "origin" | "hostname" | "verdict" | "net_visual_impact_pct">>(
      `query ListPlugsMeta($limit: Int, $nextToken: String) {
        listChaosPlugs(limit: $limit, nextToken: $nextToken) {
          items { ${PLUG_META_FIELDS} }
          nextToken
        }
      }`,
      "listChaosPlugs"
    )
  ]);

  const publicRuns = rawRuns.filter((r) => r.is_public);
  const publicRunIds = new Set(publicRuns.map((r) => r.id));

  const worstByRun = new Map<string, VerdictType>();
  const agg = new Map<string, OriginFragilityRow & { impactSum: number }>();

  for (const p of rawPlugs) {
    if (!publicRunIds.has(p.run_id)) continue;

    const v = p.verdict as VerdictType;
    const prevWorst = worstByRun.get(p.run_id);
    if (!prevWorst || (VERDICT_RANK[v] || 0) > (VERDICT_RANK[prevWorst] || 0)) {
      worstByRun.set(p.run_id, v);
    }

    const key = p.origin;
    let entry = agg.get(key);
    if (!entry) {
      entry = {
        origin: p.origin,
        hostname: p.hostname,
        total_tests: 0,
        critical_count: 0,
        degraded_count: 0,
        noisy_count: 0,
        cosmetic_count: 0,
        resilient_count: 0,
        avg_net_visual_impact_pct: 0,
        impactSum: 0
      };
      agg.set(key, entry);
    }
    entry.total_tests += 1;
    entry.impactSum += Number(p.net_visual_impact_pct || 0);
    if (v === "CRITICAL_OUTAGE") entry.critical_count += 1;
    else if (v === "DEGRADED") entry.degraded_count += 1;
    else if (v === "NOISY_INCONCLUSIVE") entry.noisy_count += 1;
    else if (v === "COSMETIC_SHIFT") entry.cosmetic_count += 1;
    else if (v === "RESILIENT") entry.resilient_count += 1;
  }

  publicRuns.sort((a, b) => {
    if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });

  const runs: ChaosRunSummary[] = publicRuns.slice(0, 20).map((r) => ({
    id: r.id,
    slug: r.slug,
    target_url: r.target_url,
    target_host: r.target_host,
    page_title: r.page_title,
    status: r.status,
    is_featured: Boolean(r.is_featured),
    baseline_status_code: r.baseline_status_code ?? null,
    baseline_noise_pct: Number(r.baseline_noise_pct),
    noisy_baseline: Boolean(r.noisy_baseline),
    baseline_duration_ms: Number(r.baseline_duration_ms),
    total_duration_ms: Number(r.total_duration_ms),
    third_party_count: Number(r.third_party_count),
    created_at: r.created_at,
    worst_verdict: worstByRun.get(r.id) || "NONE"
  }));

  const fragility: OriginFragilityRow[] = Array.from(agg.values())
    .map(({ impactSum, ...rest }) => ({
      ...rest,
      avg_net_visual_impact_pct:
        rest.total_tests > 0 ? Number((impactSum / rest.total_tests).toFixed(2)) : 0
    }))
    .sort((a, b) => {
      if (b.critical_count !== a.critical_count) return b.critical_count - a.critical_count;
      if (b.degraded_count !== a.degraded_count) return b.degraded_count - a.degraded_count;
      return b.avg_net_visual_impact_pct - a.avg_net_visual_impact_pct;
    })
    .slice(0, 20);

  return { runs, fragility };
}

async function listPlugsByRunId(runId: string): Promise<RawPlugRow[]> {
  const data = await gql<{
    listChaosPlugsByRunId: { items: RawPlugRow[] };
  }>(
    `query ListPlugsByRun($run_id: String!) {
      listChaosPlugsByRunId(run_id: $run_id, sortDirection: ASC, limit: 50) {
        items { ${PLUG_FULL_FIELDS} }
      }
    }`,
    { run_id: runId }
  );
  return data.listChaosPlugsByRunId?.items || [];
}

export async function getPublicRunBySlug(slug: string): Promise<ChaosRunFull | null> {
  const data = await gql<{
    listChaosRunsBySlug: { items: RawRunRow[] };
  }>(
    `query GetRunBySlug($slug: String!) {
      listChaosRunsBySlug(slug: $slug, limit: 5) {
        items { ${RUN_FULL_FIELDS} }
      }
    }`,
    { slug }
  );

  const runRow = (data.listChaosRunsBySlug?.items || []).find((r) => r.is_public);
  if (!runRow) return null;

  const plugs = await listPlugsByRunId(runRow.id);
  return toChaosRunFull(runRow, plugs);
}

export async function findRecentCachedRun(
  targetUrl: string,
  sinceIso: string
): Promise<ChaosRunFull | null> {
  const data = await gql<{
    listChaosRunsByTargetUrl: { items: RawRunRow[] };
  }>(
    `query GetRecentRuns($target_url: String!, $sinceIso: String!) {
      listChaosRunsByTargetUrl(
        target_url: $target_url
        created_at: { ge: $sinceIso }
        sortDirection: DESC
        limit: 5
      ) {
        items { ${RUN_FULL_FIELDS} }
      }
    }`,
    { target_url: targetUrl, sinceIso }
  );

  const runRow = (data.listChaosRunsByTargetUrl?.items || []).find((r) => r.is_public);
  if (!runRow) return null;

  const plugs = await listPlugsByRunId(runRow.id);
  return toChaosRunFull(runRow, plugs);
}

export interface SaveExperimentInput {
  slug: string;
  targetUrl: string;
  targetHost: string;
  pageTitle: string;
  isFeatured: boolean;
  baselineStatusCode: number | null;
  baselineNoisePct: number;
  noisyBaseline: boolean;
  baselineDurationMs: number;
  totalDurationMs: number;
  thirdPartyCount: number;
  baselineScreenshotB64: string | null;
  baselineMeta: ChaosRunFull["baseline_meta"];
  plugs: Array<{
    plugOrder: number;
    origin: string;
    hostname: string;
    verdict: VerdictType;
    resourceTypes: string[];
    blockedRequestCount: number;
    rawVisualDiffPct: number;
    netVisualImpactPct: number;
    textLossPct: number;
    newBrokenImages: number;
    probeStatus: string;
    probeDetail: string | null;
    newPageErrors: string[];
    newConsoleErrors: string[];
    workerDurationMs: number;
    screenshotB64: string | null;
  }>;
}

export async function saveExperimentRun(input: SaveExperimentInput): Promise<ChaosRunFull> {
  const nowIso = new Date().toISOString();

  const createRunRes = await gql<{ createChaosRun: RawRunRow }>(
    `mutation CreateChaosRun($input: CreateChaosRunInput!) {
      createChaosRun(input: $input) {
        ${RUN_FULL_FIELDS}
      }
    }`,
    {
      input: {
        slug: input.slug,
        target_url: input.targetUrl,
        target_host: input.targetHost,
        page_title: input.pageTitle,
        status: "completed",
        is_featured: input.isFeatured,
        is_public: true,
        baseline_status_code: input.baselineStatusCode,
        baseline_noise_pct: input.baselineNoisePct,
        noisy_baseline: input.noisyBaseline,
        baseline_duration_ms: Math.round(input.baselineDurationMs),
        total_duration_ms: Math.round(input.totalDurationMs),
        third_party_count: Math.round(input.thirdPartyCount),
        baseline_screenshot_b64: input.baselineScreenshotB64,
        baseline_meta: JSON.stringify(input.baselineMeta ?? {}),
        created_at: nowIso
      }
    }
  );

  const savedRun = createRunRes.createChaosRun;

  const savedPlugs = await Promise.all(
    input.plugs.map(async (p) => {
      const res = await gql<{ createChaosPlug: RawPlugRow }>(
        `mutation CreateChaosPlug($input: CreateChaosPlugInput!) {
          createChaosPlug(input: $input) {
            ${PLUG_FULL_FIELDS}
          }
        }`,
        {
          input: {
            run_id: savedRun.id,
            plug_order: Math.round(p.plugOrder),
            origin: p.origin,
            hostname: p.hostname,
            verdict: p.verdict,
            resource_types: p.resourceTypes,
            blocked_request_count: Math.round(p.blockedRequestCount),
            raw_visual_diff_pct: p.rawVisualDiffPct,
            net_visual_impact_pct: p.netVisualImpactPct,
            text_loss_pct: p.textLossPct,
            new_broken_images: Math.round(p.newBrokenImages),
            probe_status: p.probeStatus,
            probe_detail: p.probeDetail,
            new_page_errors: JSON.stringify(p.newPageErrors ?? []),
            new_console_errors: JSON.stringify(p.newConsoleErrors ?? []),
            worker_duration_ms: Math.round(p.workerDurationMs),
            screenshot_b64: p.screenshotB64,
            created_at: nowIso
          }
        }
      );
      return res.createChaosPlug;
    })
  );

  return toChaosRunFull(savedRun, savedPlugs);
}

export function hashClientIp(ip: string): string {
  return crypto.createHash("sha256").update(`ptp-rl:${ip}`).digest("hex").slice(0, 16);
}

export async function consumeRateLimit(
  ipHash: string,
  { perIpPerHour = 10, globalPerDay = 80 } = {}
): Promise<{ allowed: boolean; reason?: string }> {
  const now = new Date();
  const hourBucket = `ip:${ipHash}:${now.toISOString().slice(0, 13)}`;
  const dayBucket = `global:${now.toISOString().slice(0, 10)}`;

  for (const [key, limit, label] of [
    [hourBucket, perIpPerHour, "IP_HOURLY_LIMIT"],
    [dayBucket, globalPerDay, "GLOBAL_DAILY_LIMIT"]
  ] as const) {
    try {
      const existingData = await gql<{
        getRateLimit: { bucket_key: string; hit_count: number } | null;
      }>(
        `query GetRateLimit($bucket_key: String!) {
          getRateLimit(bucket_key: $bucket_key) {
            bucket_key
            hit_count
          }
        }`,
        { bucket_key: key }
      );

      const existing = existingData.getRateLimit;
      const currentCount = Number(existing?.hit_count ?? 0);
      if (currentCount >= limit) {
        return { allowed: false, reason: label };
      }

      if (existing) {
        await gql(
          `mutation UpdateRateLimit($input: UpdateRateLimitInput!) {
            updateRateLimit(input: $input) { bucket_key }
          }`,
          {
            input: {
              bucket_key: key,
              hit_count: currentCount + 1,
              updated_at: now.toISOString()
            }
          }
        );
      } else {
        await gql(
          `mutation CreateRateLimit($input: CreateRateLimitInput!) {
            createRateLimit(input: $input) { bucket_key }
          }`,
          {
            input: {
              bucket_key: key,
              hit_count: 1,
              updated_at: now.toISOString()
            }
          }
        );
      }
    } catch {
      return { allowed: false, reason: "RATE_LIMIT_CHECK_FAILED" };
    }
  }

  return { allowed: true };
}
