"use client";

import { useState } from "react";
import { Power, PlugZap, Activity, ArrowUpRight, AlertCircle, RotateCcw } from "lucide-react";
import type { ChaosRunFull, ChaosRunSummary, OriginFragilityRow } from "@/lib/types";
import VisualComparator from "./VisualComparator";
import EvidencePanel from "./EvidencePanel";
import FragilityIndex from "./FragilityIndex";
import { VERDICT_META } from "./verdict-meta";

interface SwitchboardAppProps {
  initialRun: ChaosRunFull | null;
  initialRuns: ChaosRunSummary[];
  initialFragility: OriginFragilityRow[];
}

export default function SwitchboardApp({
  initialRun,
  initialRuns,
  initialFragility
}: SwitchboardAppProps) {
  const [activeRun, setActiveRun] = useState<ChaosRunFull | null>(initialRun);
  const [runs, setRuns] = useState<ChaosRunSummary[]>(initialRuns);
  const [fragility, setFragility] = useState<OriginFragilityRow[]>(initialFragility);
  const [unpluggedPlugId, setUnpluggedPlugId] = useState<string | null>(
    () => {
      if (!initialRun || initialRun.plugs.length === 0) return null;
      const firstWorst =
        initialRun.plugs.find((p) => p.verdict === "CRITICAL_OUTAGE") ||
        initialRun.plugs.find((p) => p.verdict === "DEGRADED") ||
        initialRun.plugs[0];
      return firstWorst ? firstWorst.id : null;
    }
  );
  const [urlInput, setUrlInput] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [runStage, setRunStage] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [indexOpen, setIndexOpen] = useState(false);

  const activePlug = activeRun?.plugs.find((p) => p.id === unpluggedPlugId) ?? null;

  const refreshList = async () => {
    const res = await fetch("/api/experiments", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { runs: ChaosRunSummary[]; fragility: OriginFragilityRow[] };
    setRuns(data.runs || []);
    setFragility(data.fragility || []);
  };

  const loadRunBySlug = async (slug: string) => {
    setErrorMsg(null);
    setIsRunning(true);
    setRunStage(`Loading saved report ${slug} from Amplify Data...`);
    try {
      const res = await fetch(`/api/experiments/${encodeURIComponent(slug)}`, { cache: "no-store" });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as { run: ChaosRunFull };
      setActiveRun(data.run);
      const firstWorst =
        data.run.plugs.find((p) => p.verdict === "CRITICAL_OUTAGE") ||
        data.run.plugs.find((p) => p.verdict === "DEGRADED") ||
        data.run.plugs[0] ||
        null;
      setUnpluggedPlugId(firstWorst ? firstWorst.id : null);
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", `/r/${data.run.slug}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRunning(false);
      setRunStage("");
    }
  };

  const handleRunLive = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed || isRunning) return;

    setErrorMsg(null);
    setIsRunning(true);
    setRunStage("Validating target URL against SSRF guard...");

    const stageTimer1 = setTimeout(() => {
      setRunStage("Running Baseline A in isolated AWS Lambda Chromium worker...");
    }, 1200);
    const stageTimer2 = setTimeout(() => {
      setRunStage("Fanning out Baseline B + up to 3 unplugged dependency passes in parallel...");
    }, 5200);
    const stageTimer3 = setTimeout(() => {
      setRunStage("Computing pixel deltas, noise subtraction, and saving to Amplify Data...");
    }, 9800);

    try {
      const res = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed })
      });
      const data = (await res.json().catch(() => ({}))) as {
        run?: ChaosRunFull;
        slug?: string;
        error?: string;
      };
      if (!res.ok || !data.run) {
        throw new Error(data.error || `Experiment failed (HTTP ${res.status})`);
      }
      setActiveRun(data.run);
      const firstWorst =
        data.run.plugs.find((p) => p.verdict === "CRITICAL_OUTAGE") ||
        data.run.plugs.find((p) => p.verdict === "DEGRADED") ||
        data.run.plugs[0] ||
        null;
      setUnpluggedPlugId(firstWorst ? firstWorst.id : null);
      setUrlInput("");
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", `/r/${data.run.slug}`);
      }
      await refreshList();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
      clearTimeout(stageTimer3);
      setIsRunning(false);
      setRunStage("");
    }
  };

  const featuredTabs = runs.slice(0, 4);

  return (
    <div className="min-h-screen drafting-grid flex flex-col">
      {/* Slim Single-Row Utility Bar */}
      <header className="sticky top-0 z-20 h-14 bg-[#15171a] border-b border-[#2c3038] text-white px-4 flex items-center gap-3">
        <a
          href="/"
          className="flex items-center gap-2 shrink-0 pr-3 border-r border-[#2c3038] hover:opacity-90 transition"
        >
          <span className="w-6 h-6 rounded bg-amber-400 text-[#15171a] flex items-center justify-center">
            <PlugZap className="w-4 h-4 stroke-[2.4]" />
          </span>
          <span className="font-mono-tech text-xs font-semibold tracking-wider">PULL THE PLUG</span>
        </a>

        <form onSubmit={handleRunLive} className="flex-1 flex items-center gap-2 max-w-2xl">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Enter any public URL (e.g. python.org)"
            disabled={isRunning}
            className="w-full h-9 px-3 rounded bg-[#1e2126] border border-[#2f343d] text-xs font-mono-tech text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-amber-400 transition"
          />
          <button
            type="submit"
            disabled={isRunning || !urlInput.trim()}
            className="h-9 px-3.5 rounded bg-amber-400 hover:bg-amber-300 disabled:bg-neutral-700 disabled:text-neutral-400 text-[#15171a] font-semibold text-xs shrink-0 transition cursor-pointer"
          >
            {isRunning ? "Running..." : "Pull the Plug"}
          </button>
        </form>

        <div className="ml-auto flex items-center gap-2 shrink-0">
          <a
            href="/lab/roastlab"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1 h-8 px-2.5 rounded border border-[#2f343d] text-[11px] font-mono-tech text-neutral-300 hover:text-white hover:border-neutral-500 transition"
          >
            Target Lab
            <ArrowUpRight className="w-3 h-3" />
          </a>
          <button
            type="button"
            onClick={() => setIndexOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded border border-[#2f343d] bg-[#1e2126] text-[11px] font-mono-tech text-neutral-200 hover:border-amber-400/60 transition cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5 text-amber-400" />
            Index ({fragility.length})
          </button>
        </div>
      </header>

      {/* Saved Experiment Selector Strip */}
      <div className="bg-[#eae6dc] border-b border-[var(--border)] px-4 py-1.5 flex items-center gap-2 overflow-x-auto">
        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-neutral-600 shrink-0 mr-1">
          Runs
        </span>
        {featuredTabs.length === 0 ? (
          <span className="font-mono-tech text-[11px] text-neutral-500">
            No saved runs yet. Submit a public URL above to run your first live experiment.
          </span>
        ) : (
          featuredTabs.map((item) => {
            const isActive = activeRun?.slug === item.slug;
            const dotColor =
              item.worst_verdict === "CRITICAL_OUTAGE"
                ? "bg-red-500"
                : item.worst_verdict === "DEGRADED"
                  ? "bg-amber-500"
                  : "bg-emerald-500";
            return (
              <button
                key={item.slug}
                type="button"
                disabled={isRunning}
                onClick={() => loadRunBySlug(item.slug)}
                className={`inline-flex items-center gap-2 px-2.5 py-1 rounded font-mono-tech text-[11px] shrink-0 border transition cursor-pointer ${
                  isActive
                    ? "bg-[#15171a] text-white border-[#15171a]"
                    : "bg-[#f4f2ec] text-neutral-800 border-[var(--border)] hover:border-neutral-500"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${dotColor}`} />
                {item.page_title.includes("RoastLab") ? "RoastLab Checkout" : item.target_host}
                <span className={isActive ? "text-neutral-400" : "text-neutral-500"}>
                  {item.third_party_count} ext
                </span>
              </button>
            );
          })
        )}
      </div>

      {errorMsg && (
        <div className="mx-4 mt-3 px-3.5 py-2 rounded border border-red-300 bg-red-50 text-red-800 text-xs font-mono-tech flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Physical Switchboard Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] gap-4 items-start">
        {/* Left Matte-Charcoal Circuit Breaker Panel */}
        <aside className="bg-[#15171a] panel-grid border border-[#2c3038] rounded-lg overflow-hidden text-white shadow-lg">
          <div className="px-4 py-3 border-b border-[#2c3038] flex items-center justify-between">
            <div>
              <h1 className="font-mono-tech text-xs font-semibold tracking-wider text-neutral-100">
                CIRCUIT BREAKERS
              </h1>
              <p className="font-mono-tech text-[10px] text-neutral-400 mt-0.5 truncate max-w-[220px]">
                {activeRun ? activeRun.target_host : "Awaiting target"}
              </p>
            </div>
            {unpluggedPlugId && (
              <button
                type="button"
                onClick={() => setUnpluggedPlugId(null)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#23272f] hover:bg-[#2f343d] font-mono-tech text-[10px] text-emerald-300 border border-[#3a404c] transition cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset All
              </button>
            )}
          </div>

          <div className="p-3 space-y-2.5">
            {!activeRun || activeRun.plugs.length === 0 ? (
              <div className="p-4 rounded bg-[#1e2126] border border-[#2c3038] font-mono-tech text-xs text-neutral-400 leading-relaxed">
                {activeRun
                  ? "This site loaded zero external third-party origins."
                  : "Submit any public website URL above to discover its third-party origins and test unplugging each one."}
              </div>
            ) : (
              activeRun.plugs.map((plug, idx) => {
                const isOff = unpluggedPlugId === plug.id;
                const meta = VERDICT_META[plug.verdict];
                return (
                  <button
                    key={plug.id}
                    type="button"
                    onClick={() => setUnpluggedPlugId(isOff ? null : plug.id)}
                    className={`w-full text-left rounded-md p-3 border transition cursor-pointer ${
                      isOff
                        ? `bg-[#1c1f25] ${meta.borderClass} ring-1 ring-amber-400/20`
                        : "bg-[#1a1d22] border-[#2c3038] hover:border-[#424854]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`} />
                          <span className="font-mono-tech text-[10px] text-neutral-400">
                            CH {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="font-mono-tech text-[10px] font-semibold text-neutral-200">
                            {meta.shortLabel}
                          </span>
                        </div>
                        <div className="font-mono-tech text-xs font-semibold text-white mt-1.5 break-all">
                          {plug.hostname}
                        </div>
                      </div>

                      {/* Mechanical Rocker Switch */}
                      <div
                        className={`shrink-0 w-12 h-7 rounded p-0.5 flex items-center border transition ${
                          isOff
                            ? "bg-red-950/90 border-red-500/70 justify-start"
                            : "bg-emerald-950/80 border-emerald-500/50 justify-end"
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-sm flex items-center justify-center shadow ${
                            isOff ? "bg-red-500 text-white" : "bg-emerald-400 text-[#0d1411]"
                          }`}
                        >
                          <Power className="w-3 h-3 stroke-[2.5]" />
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between font-mono-tech text-[10px] text-neutral-400">
                      <span className="truncate">{plug.resource_types.join(", ")}</span>
                      <span className={isOff ? "text-red-300 font-semibold" : "text-neutral-300"}>
                        {isOff ? "PLUG PULLED" : `diff ${plug.net_visual_impact_pct.toFixed(1)}%`}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-4 py-3 border-t border-[#2c3038] bg-[#111317] font-mono-tech text-[10px] text-neutral-400 space-y-1">
            <div className="flex justify-between">
              <span>Worker Runtime</span>
              <span className="text-neutral-200">Lambda 512 MB</span>
            </div>
            <div className="flex justify-between">
              <span>State Store</span>
              <span className="text-neutral-200">Amplify Gen 2 Data</span>
            </div>
            <div className="flex justify-between">
              <span>SSRF Protection</span>
              <span className="text-emerald-400">DNS + IP Active</span>
            </div>
          </div>
        </aside>

        {/* Right Visual Forensic Stage & Evidence Drawer */}
        <section className="space-y-4 min-w-0">
          <VisualComparator
            baselineB64={activeRun?.baseline_screenshot_b64 ?? null}
            activePlug={activePlug}
            baselineNoisePct={activeRun?.baseline_noise_pct ?? 0}
            noisyBaseline={Boolean(activeRun?.noisy_baseline)}
            isRunning={isRunning}
            runStage={runStage}
          />
          {activeRun && <EvidencePanel run={activeRun} activePlug={activePlug} />}
        </section>
      </main>

      <FragilityIndex open={indexOpen} onClose={() => setIndexOpen(false)} rows={fragility} />
    </div>
  );
}
