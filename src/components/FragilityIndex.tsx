"use client";

import { X, Activity } from "lucide-react";
import type { OriginFragilityRow } from "@/lib/types";

interface FragilityIndexProps {
  open: boolean;
  onClose: () => void;
  rows: OriginFragilityRow[];
}

export default function FragilityIndex({ open, onClose, rows }: FragilityIndexProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-[#f4f2ec] border border-[var(--border)] rounded-lg w-full max-w-3xl max-h-[82vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#15171a] text-white">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold tracking-tight">Third-Party Fragility Index</h2>
              <p className="font-mono-tech text-[11px] text-neutral-400">
                Live cross-site aggregate from AWS Amplify Gen 2 Data (AppSync + DynamoDB)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-white/10 text-neutral-300 hover:text-white transition"
            aria-label="Close fragility index"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-auto p-5">
          {rows.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)] font-mono-tech">
              No origin experiments recorded yet. Run a test to populate the fragility index.
            </p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] font-mono-tech text-[11px] uppercase text-[var(--ink-muted)]">
                  <th className="py-2 pr-4">External Host</th>
                  <th className="py-2 px-2 text-right">Runs</th>
                  <th className="py-2 px-2 text-right text-red-700">Critical</th>
                  <th className="py-2 px-2 text-right text-amber-700">Degraded</th>
                  <th className="py-2 px-2 text-right text-emerald-700">Resilient</th>
                  <th className="py-2 pl-2 text-right">Avg Net Diff</th>
                </tr>
              </thead>
              <tbody className="font-mono-tech text-xs divide-y divide-[var(--border)]">
                {rows.map((row) => (
                  <tr key={row.origin} className="hover:bg-[#eae6dc]/60">
                    <td className="py-2.5 pr-4">
                      <div className="font-semibold text-neutral-900">{row.hostname}</div>
                      <div className="text-[10px] text-neutral-500">{row.origin}</div>
                    </td>
                    <td className="py-2.5 px-2 text-right text-neutral-700">{row.total_tests}</td>
                    <td className="py-2.5 px-2 text-right font-semibold text-red-700">{row.critical_count}</td>
                    <td className="py-2.5 px-2 text-right font-semibold text-amber-700">{row.degraded_count}</td>
                    <td className="py-2.5 px-2 text-right text-emerald-700">{row.resilient_count}</td>
                    <td className="py-2.5 pl-2 text-right text-neutral-800">
                      {row.avg_net_visual_impact_pct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
