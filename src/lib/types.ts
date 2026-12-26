export type VerdictType =
  | "CRITICAL_OUTAGE"
  | "DEGRADED"
  | "NOISY_INCONCLUSIVE"
  | "COSMETIC_SHIFT"
  | "RESILIENT";

export interface ChaosRunSummary {
  id: string;
  slug: string;
  target_url: string;
  target_host: string;
  page_title: string;
  status: string;
  is_featured: boolean;
  baseline_status_code: number | null;
  baseline_noise_pct: number;
  noisy_baseline: boolean;
  baseline_duration_ms: number;
  total_duration_ms: number;
  third_party_count: number;
  created_at: string;
  worst_verdict?: VerdictType | "NONE";
}

export interface ChaosPlug {
  id: string;
  run_id: string;
  plug_order: number;
  origin: string;
  hostname: string;
  verdict: VerdictType;
  resource_types: string[];
  blocked_request_count: number;
  raw_visual_diff_pct: number;
  net_visual_impact_pct: number;
  text_loss_pct: number;
  new_broken_images: number;
  probe_status: string;
  probe_detail: string | null;
  new_page_errors: string[];
  new_console_errors: string[];
  worker_duration_ms: number;
  screenshot_b64: string | null;
  created_at: string;
}

export interface ChaosRunFull {
  id: string;
  slug: string;
  target_url: string;
  target_host: string;
  page_title: string;
  status: string;
  is_featured: boolean;
  baseline_status_code: number | null;
  baseline_noise_pct: number;
  noisy_baseline: boolean;
  baseline_duration_ms: number;
  total_duration_ms: number;
  third_party_count: number;
  baseline_screenshot_b64: string | null;
  baseline_meta: {
    textLength?: number;
    totalImages?: number;
    brokenImages?: number;
    probeStatus?: string;
    probeDetail?: string | null;
    viewport?: { width: number; height: number };
    workerMemoryMb?: number;
    coldStart?: boolean;
    allOrigins?: Array<{
      origin: string;
      hostname: string;
      requestCount: number;
      resourceTypes: string[];
    }>;
  };
  created_at: string;
  plugs: ChaosPlug[];
}

export interface OriginFragilityRow {
  hostname: string;
  origin: string;
  total_tests: number;
  critical_count: number;
  degraded_count: number;
  noisy_count: number;
  cosmetic_count: number;
  resilient_count: number;
  avg_net_visual_impact_pct: number;
}
