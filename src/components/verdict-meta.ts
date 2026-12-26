import type { VerdictType } from "@/lib/types";

export const VERDICT_META: Record<
  VerdictType,
  {
    label: string;
    shortLabel: string;
    dotClass: string;
    badgeClass: string;
    borderClass: string;
    description: string;
  }
> = {
  CRITICAL_OUTAGE: {
    label: "Critical Outage",
    shortLabel: "CRITICAL",
    dotClass: "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.85)]",
    badgeClass: "bg-red-600/15 text-red-700 border-red-600/30",
    borderClass: "border-red-500/60",
    description: "Unplugging this origin broke interactive execution, threw an uncaught page error, or dropped core content."
  },
  DEGRADED: {
    label: "Degraded",
    shortLabel: "DEGRADED",
    dotClass: "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]",
    badgeClass: "bg-amber-600/15 text-amber-800 border-amber-600/30",
    borderClass: "border-amber-500/55",
    description: "Core interaction survived, but layout, media, or console stability visibly degraded."
  },
  NOISY_INCONCLUSIVE: {
    label: "Noisy Baseline",
    shortLabel: "NOISY",
    dotClass: "bg-yellow-500 shadow-[0_0_6px_rgba(234,179,8,0.75)]",
    badgeClass: "bg-yellow-600/15 text-yellow-800 border-yellow-600/35",
    borderClass: "border-yellow-500/50",
    description: "No functional errors occurred, and visual change overlapped with natural dynamic banner/animation drift."
  },
  COSMETIC_SHIFT: {
    label: "Cosmetic Shift",
    shortLabel: "COSMETIC",
    dotClass: "bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.7)]",
    badgeClass: "bg-blue-600/12 text-blue-800 border-blue-600/30",
    borderClass: "border-blue-500/50",
    description: "Minor visual difference (such as fallback fonts or spacing) with zero broken features."
  },
  RESILIENT: {
    label: "Resilient",
    shortLabel: "RESILIENT",
    dotClass: "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]",
    badgeClass: "bg-emerald-600/12 text-emerald-800 border-emerald-600/30",
    borderClass: "border-emerald-500/50",
    description: "Page remained functionally intact and visually steady when this dependency was severed."
  }
};

export function toJpegDataUrl(b64: string | null | undefined): string | null {
  if (!b64) return null;
  if (b64.startsWith("data:")) return b64;
  return `data:image/jpeg;base64,${b64}`;
}
