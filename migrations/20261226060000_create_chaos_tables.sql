-- Pull the Plug: Serverless PostgreSQL 17 schema (Amplify Gen 3)
-- Every table lives in public, enables RLS explicitly, and grants only intended roles.

create table public.chaos_runs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  target_url text not null,
  target_host text not null,
  page_title text not null default '',
  status text not null default 'completed',
  is_featured boolean not null default false,
  is_public boolean not null default true,
  baseline_status_code integer,
  baseline_noise_pct numeric(5,2) not null default 0,
  noisy_baseline boolean not null default false,
  baseline_duration_ms integer not null default 0,
  total_duration_ms integer not null default 0,
  third_party_count integer not null default 0,
  baseline_screenshot_b64 text,
  baseline_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index chaos_runs_featured_idx on public.chaos_runs (is_featured, created_at desc);
create index chaos_runs_target_url_idx on public.chaos_runs (target_url, created_at desc);
create index chaos_runs_created_at_idx on public.chaos_runs (created_at desc);

alter table public.chaos_runs enable row level security;

create policy "chaos_runs_public_read" on public.chaos_runs for select
  to anon, authenticated
  using (is_public = true);

grant select on public.chaos_runs to anon, authenticated;

create table public.chaos_plugs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.chaos_runs(id) on delete cascade,
  plug_order integer not null default 0,
  origin text not null,
  hostname text not null,
  verdict text not null,
  resource_types jsonb not null default '[]'::jsonb,
  blocked_request_count integer not null default 0,
  raw_visual_diff_pct numeric(5,2) not null default 0,
  net_visual_impact_pct numeric(5,2) not null default 0,
  text_loss_pct numeric(5,2) not null default 0,
  new_broken_images integer not null default 0,
  probe_status text not null default 'none',
  probe_detail text,
  new_page_errors jsonb not null default '[]'::jsonb,
  new_console_errors jsonb not null default '[]'::jsonb,
  worker_duration_ms integer not null default 0,
  screenshot_b64 text,
  created_at timestamptz not null default now()
);

create index chaos_plugs_run_order_idx on public.chaos_plugs (run_id, plug_order);
create index chaos_plugs_hostname_verdict_idx on public.chaos_plugs (hostname, verdict);

alter table public.chaos_plugs enable row level security;

create policy "chaos_plugs_public_read" on public.chaos_plugs for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.chaos_runs r
      where r.id = run_id and r.is_public = true
    )
  );

grant select on public.chaos_plugs to anon, authenticated;

-- Strictly private rate-limiting ledger: accessible only via SigV4 service_role on the server.
create table public.rate_limits (
  bucket_key text primary key,
  hit_count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.rate_limits enable row level security;

-- Aggregated fragility leaderboard view honoring caller RLS (security_invoker = true).
create view public.origin_verdict_stats
with (security_invoker = true) as
select
  p.hostname,
  p.origin,
  count(*)::integer as total_tests,
  count(*) filter (where p.verdict = 'CRITICAL_OUTAGE')::integer as critical_count,
  count(*) filter (where p.verdict = 'DEGRADED')::integer as degraded_count,
  count(*) filter (where p.verdict = 'NOISY_INCONCLUSIVE')::integer as noisy_count,
  count(*) filter (where p.verdict = 'COSMETIC_SHIFT')::integer as cosmetic_count,
  count(*) filter (where p.verdict = 'RESILIENT')::integer as resilient_count,
  round(avg(p.net_visual_impact_pct), 2)::numeric(5,2) as avg_net_visual_impact_pct
from public.chaos_plugs p
group by p.hostname, p.origin
order by
  count(*) filter (where p.verdict = 'CRITICAL_OUTAGE') desc,
  count(*) filter (where p.verdict = 'DEGRADED') desc,
  count(*) desc,
  p.hostname asc;

grant select on public.origin_verdict_stats to anon, authenticated;
