"use client";

import { useState } from "react";
import { Check, Copy, AlertTriangle, CheckCircle2, Terminal, Share2 } from "lucide-react";
import type { ChaosPlug, ChaosRunFull } from "@/lib/types";
import { VERDICT_META } from "./verdict-meta";

type TabId = "verdict" | "trace" | "telemetry";

interface EvidencePanelProps {
  run: ChaosRunFull;
  activePlug: ChaosPlug | null;
}

export default function EvidencePanel({ run, activePlug }: EvidencePanelProps) {
  const [tab, setTab] = useState<TabId>("verdict");
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/r/${run.slug}` : `/r/${run.slug}`;

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const meta = activePlug ? VERDICT_META[activePlug.verdict] : null;

  return (
    <div className="bg-white border border-[var(--border)] rounded-lg overflow-hidden shadow-[0_2px_10px_rgba(20,21,24,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 border-b border-[var(--border)] bg-[#faf8f4]">
        <div className="flex items-center">
          {(
            [
              ["verdict", "Verdict & Probe"],
              ["trace", "Console & Errors"],
              ["telemetry", "Telemetry & Share"]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition ${
                tab === id
                  ? "border-neutral-900 text-neutral-900"
                  : "border-transparent text-neutral-500 hover:text-neutral-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleCopyShare}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 my-1.5 rounded border border-[var(--border)] bg-white text-xs font-medium text-neutral-800 hover:bg-neutral-50 transition"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? "Copied link" : "Share report"}
        </button>
      </div>

      <div className="p-4">
        {tab === "verdict" && (
          <div>
            {!activePlug ? (
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-neutral-900">
                    Baseline healthy ({run.third_party_count} external origin
                    {run.third_party_count === 1 ? "" : "s"} discovered)
                  </p>
                  <p className="text-xs text-[var(--ink-muted)] mt-1 leading-relaxed">
                    Target <span className="font-mono-tech text-neutral-800">{run.target_url}</span> returned HTTP{" "}
                    <span className="font-mono-tech">{run.baseline_status_code ?? "N/A"}</span>. Flip any breaker switch
                    on the left panel to sever that origin and inspect visual, DOM, and functional probe damage.
                  </p>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className={`font-mono-tech text-[11px] font-semibold px-2 py-0.5 rounded border ${meta?.badgeClass}`}>
                      {meta?.label.toUpperCase()}
                    </span>
                    <span className="font-mono-tech text-xs text-neutral-500">{activePlug.origin}</span>
                  </div>
                  <p className="text-sm text-neutral-800 leading-relaxed">{meta?.description}</p>
                  {activePlug.probe_status !== "none" && (
                    <div
                      className={`mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded border font-mono-tech text-xs ${
                        activePlug.probe_status === "failed"
                          ? "bg-red-50 border-red-200 text-red-800"
                          : "bg-emerald-50 border-emerald-200 text-emerald-800"
                      }`}
                    >
                      {activePlug.probe_status === "failed" ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Interactive probe: {activePlug.probe_status.toUpperCase()}
                      {activePlug.probe_detail ? ` (${activePlug.probe_detail})` : ""}
                    </div>
                  )}
                </div>

                <div className="bg-[#faf8f4] border border-[var(--border)] rounded p-3 font-mono-tech text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Blocked requests</span>
                    <span className="font-semibold text-neutral-900">{activePlug.blocked_request_count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Net visual impact</span>
                    <span className="font-semibold text-neutral-900">
                      {activePlug.net_visual_impact_pct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Text loss</span>
                    <span className="font-semibold text-neutral-900">{activePlug.text_loss_pct.toFixed(2)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">New broken images</span>
                    <span className="font-semibold text-neutral-900">{activePlug.new_broken_images}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Uncaught JS errors</span>
                    <span
                      className={`font-semibold ${
                        activePlug.new_page_errors.length > 0 ? "text-red-700" : "text-neutral-900"
                      }`}
                    >
                      {activePlug.new_page_errors.length}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "trace" && (
          <div className="font-mono-tech text-xs space-y-3">
            {!activePlug ? (
              <p className="text-[var(--ink-muted)]">Select an unplugged breaker to inspect error deltas.</p>
            ) : activePlug.new_page_errors.length === 0 && activePlug.new_console_errors.length === 0 ? (
              <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2">
                <Terminal className="w-4 h-4 shrink-0" />
                Zero new uncaught page errors or non-network console errors triggered when{" "}
                {activePlug.hostname} was severed.
              </div>
            ) : (
              <>
                {activePlug.new_page_errors.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-red-700 mb-1.5">
                      New Uncaught Page Errors ({activePlug.new_page_errors.length})
                    </p>
                    <div className="bg-[#15171a] text-red-300 rounded p-3 space-y-1.5 overflow-x-auto">
                      {activePlug.new_page_errors.map((err, i) => (
                        <div key={i} className="whitespace-pre-wrap break-all">
                          {err}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {activePlug.new_console_errors.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800 mb-1.5">
                      New Console Errors ({activePlug.new_console_errors.length})
                    </p>
                    <div className="bg-[#15171a] text-amber-200 rounded p-3 space-y-1.5 overflow-x-auto">
                      {activePlug.new_console_errors.map((err, i) => (
                        <div key={i} className="whitespace-pre-wrap break-all">
                          {err}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === "telemetry" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono-tech text-xs">
            <div className="bg-[#faf8f4] border border-[var(--border)] rounded p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-neutral-500">Report Slug</span>
                <span className="text-neutral-900 font-semibold">{run.slug}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Baseline Pass A</span>
                <span className="text-neutral-900">{(run.baseline_duration_ms / 1000).toFixed(2)}s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Full Fan-Out Wall Clock</span>
                <span className="text-neutral-900">{(run.total_duration_ms / 1000).toFixed(2)}s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Worker Memory</span>
                <span className="text-neutral-900">{run.baseline_meta?.workerMemoryMb || 512} MB (AWS Lambda)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Persistence</span>
                <span className="text-neutral-900">Amplify Gen 2 Data (AppSync + DynamoDB)</span>
              </div>
            </div>
            <div className="bg-[#faf8f4] border border-[var(--border)] rounded p-3 flex flex-col justify-between">
              <div>
                <p className="text-neutral-500 mb-1 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5" /> Permalink
                </p>
                <p className="text-neutral-900 break-all">{shareUrl}</p>
              </div>
              <p className="text-[11px] text-neutral-500 mt-3">
                Note: Each live run executes 1 discovery pass plus parallel baseline and dependency-blocked Chromium
                passes inside an isolated SSRF-guarded Lambda worker.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
