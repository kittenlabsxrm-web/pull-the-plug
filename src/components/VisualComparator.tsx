"use client";

import { useEffect, useRef, useState } from "react";
import { Columns2, Layers, SplitSquareHorizontal, ShieldAlert, Loader2 } from "lucide-react";
import type { ChaosPlug } from "@/lib/types";
import { toJpegDataUrl, VERDICT_META } from "./verdict-meta";

type ViewMode = "wipe" | "side" | "diff";

interface VisualComparatorProps {
  baselineB64: string | null;
  activePlug: ChaosPlug | null;
  baselineNoisePct: number;
  noisyBaseline: boolean;
  isRunning: boolean;
  runStage: string;
}

function PixelDiffCanvas({
  baselineUrl,
  unpluggedUrl
}: {
  baselineUrl: string;
  unpluggedUrl: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [computedPct, setComputedPct] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const imgA = new Image();
    const imgB = new Image();
    let loaded = 0;

    const renderDiff = () => {
      if (cancelled || !canvasRef.current) return;
      const w = Math.min(imgA.naturalWidth, imgB.naturalWidth);
      const h = Math.min(imgA.naturalHeight, imgB.naturalHeight);
      if (w === 0 || h === 0) return;

      const canvas = canvasRef.current;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const offA = document.createElement("canvas");
      offA.width = w;
      offA.height = h;
      const ctxA = offA.getContext("2d");
      const offB = document.createElement("canvas");
      offB.width = w;
      offB.height = h;
      const ctxB = offB.getContext("2d");
      if (!ctxA || !ctxB) return;

      ctxA.drawImage(imgA, 0, 0, w, h);
      ctxB.drawImage(imgB, 0, 0, w, h);

      const dataA = ctxA.getImageData(0, 0, w, h).data;
      const dataB = ctxB.getImageData(0, 0, w, h).data;
      const out = ctx.createImageData(w, h);
      let diffCount = 0;

      for (let i = 0; i < dataA.length; i += 4) {
        const dr = Math.abs(dataA[i] - dataB[i]);
        const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
        const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
        const delta = (dr + dg + db) / 3;

        if (delta > 22) {
          diffCount += 1;
          out.data[i] = 220;
          out.data[i + 1] = 38;
          out.data[i + 2] = 38;
          out.data[i + 3] = 235;
        } else {
          // Dim unchanged baseline pixels to crisp monochrome so crimson outage regions pop.
          const lum = Math.round(dataA[i] * 0.299 + dataA[i + 1] * 0.587 + dataA[i + 2] * 0.114);
          const muted = Math.round(lum * 0.35 + 22);
          out.data[i] = muted;
          out.data[i + 1] = muted;
          out.data[i + 2] = muted;
          out.data[i + 3] = 255;
        }
      }

      ctx.putImageData(out, 0, 0);
      setComputedPct(Number(((diffCount / (w * h)) * 100).toFixed(2)));
    };

    const onLoad = () => {
      loaded += 1;
      if (loaded === 2) renderDiff();
    };

    imgA.onload = onLoad;
    imgB.onload = onLoad;
    imgA.src = baselineUrl;
    imgB.src = unpluggedUrl;

    return () => {
      cancelled = true;
    };
  }, [baselineUrl, unpluggedUrl]);

  return (
    <div className="relative w-full h-full bg-[#111317] flex items-center justify-center">
      <canvas ref={canvasRef} className="w-full h-full object-contain block" />
      <div className="absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1 rounded bg-black/75 border border-white/15 text-[11px] font-mono-tech text-neutral-100">
        <span className="inline-block w-2 h-2 rounded-full bg-red-500" />
        PIXEL DELTA MAP {computedPct !== null ? `(${computedPct.toFixed(2)}%)` : ""}
      </div>
    </div>
  );
}

export default function VisualComparator({
  baselineB64,
  activePlug,
  baselineNoisePct,
  noisyBaseline,
  isRunning,
  runStage
}: VisualComparatorProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("wipe");
  const [wipePct, setWipePct] = useState(50);
  const draggingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const baselineUrl = toJpegDataUrl(baselineB64);
  const unpluggedUrl = toJpegDataUrl(activePlug?.screenshot_b64);

  const updateWipeFromClientX = (clientX: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setWipePct(Math.max(4, Math.min(96, pct)));
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      updateWipeFromClientX(e.clientX);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const meta = activePlug ? VERDICT_META[activePlug.verdict] : null;

  return (
    <div className="bg-white border border-[var(--border)] rounded-lg overflow-hidden shadow-[0_2px_10px_rgba(20,21,24,0.04)]">
      {/* Viewport Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#faf8f4] border-b border-[var(--border)]">
        <div className="flex items-center gap-2.5 min-w-0">
          {activePlug && meta ? (
            <>
              <span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${meta.dotClass}`} />
              <span className="font-mono-tech text-xs font-semibold text-neutral-900 truncate">
                UNPLUGGED: {activePlug.hostname}
              </span>
              <span className={`font-mono-tech text-[11px] font-medium px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                {meta.shortLabel}
              </span>
            </>
          ) : (
            <>
              <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0 bg-emerald-500" />
              <span className="font-mono-tech text-xs font-semibold text-neutral-900">
                ALL BREAKERS ON (BASELINE)
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 bg-[#eae6dc] p-0.5 rounded border border-[var(--border)]">
          <button
            type="button"
            disabled={!activePlug}
            onClick={() => setViewMode("wipe")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition ${
              viewMode === "wipe"
                ? "bg-white text-neutral-900 shadow-sm"
                : "text-neutral-600 hover:text-neutral-900 disabled:opacity-40"
            }`}
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            Wipe
          </button>
          <button
            type="button"
            disabled={!activePlug}
            onClick={() => setViewMode("side")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition ${
              viewMode === "side"
                ? "bg-white text-neutral-900 shadow-sm"
                : "text-neutral-600 hover:text-neutral-900 disabled:opacity-40"
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            Side by Side
          </button>
          <button
            type="button"
            disabled={!activePlug}
            onClick={() => setViewMode("diff")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition ${
              viewMode === "diff"
                ? "bg-white text-neutral-900 shadow-sm"
                : "text-neutral-600 hover:text-neutral-900 disabled:opacity-40"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Diff Map
          </button>
        </div>
      </div>

      {/* Viewport Stage */}
      <div className="relative aspect-[16/9] w-full bg-[#111317] select-none overflow-hidden">
        {isRunning && (
          <div className="absolute inset-0 z-30 bg-[#15171a]/92 backdrop-blur-sm flex flex-col items-center justify-center px-6 text-center">
            <Loader2 className="w-8 h-8 text-amber-400 animate-spin mb-4" />
            <p className="font-mono-tech text-xs uppercase tracking-wider text-amber-400 mb-1.5">
              Live AWS Lambda Experiment Running
            </p>
            <p className="text-sm text-neutral-100 max-w-md">{runStage}</p>
            <p className="font-mono-tech text-[11px] text-neutral-400 mt-3">
              512 MB single-pass Chromium fan-out in us-east-1 (typically 9s to 15s warm)
            </p>
          </div>
        )}

        {!baselineUrl ? (
          <div className="w-full h-full flex items-center justify-center text-neutral-400 font-mono-tech text-xs">
            No screenshot captured for this run.
          </div>
        ) : !activePlug || !unpluggedUrl ? (
          <div className="relative w-full h-full">
            <img src={baselineUrl} alt="Baseline page capture" className="w-full h-full object-contain block" />
            <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-black/75 border border-white/15 text-[11px] font-mono-tech text-emerald-300">
              ALL DEPENDENCIES CONNECTED
            </div>
            <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/75 border border-white/15 text-[11px] font-mono-tech text-neutral-200">
              Flip any breaker on the left rail to unplug it
            </div>
          </div>
        ) : viewMode === "diff" ? (
          <PixelDiffCanvas baselineUrl={baselineUrl} unpluggedUrl={unpluggedUrl} />
        ) : viewMode === "side" ? (
          <div className="grid grid-cols-2 gap-1 w-full h-full bg-[#2c3038] p-1">
            <div className="relative bg-[#111317] overflow-hidden">
              <img src={baselineUrl} alt="Baseline capture" className="w-full h-full object-contain block" />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 font-mono-tech text-[10px] text-emerald-300">
                NORMAL
              </span>
            </div>
            <div className="relative bg-[#111317] overflow-hidden">
              <img src={unpluggedUrl} alt={`Unplugged ${activePlug.hostname}`} className="w-full h-full object-contain block" />
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 font-mono-tech text-[10px] text-red-300">
                UNPLUGGED: {activePlug.hostname}
              </span>
            </div>
          </div>
        ) : (
          <div
            ref={containerRef}
            className="relative w-full h-full cursor-ew-resize"
            onPointerDown={(e) => {
              draggingRef.current = true;
              updateWipeFromClientX(e.clientX);
            }}
          >
            {/* Right layer: unplugged frame */}
            <img
              src={unpluggedUrl}
              alt={`Unplugged ${activePlug.hostname}`}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            {/* Left clipped layer: normal baseline */}
            <div
              className="absolute inset-0 overflow-hidden pointer-events-none"
              style={{ clipPath: `inset(0 ${100 - wipePct}% 0 0)` }}
            >
              <img
                src={baselineUrl}
                alt="Normal baseline"
                className="w-full h-full object-contain block"
              />
            </div>

            {/* Draggable divider bar */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)] pointer-events-none"
              style={{ left: `${wipePct}%` }}
            >
              <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-11 rounded-full bg-[#15171a] border-2 border-amber-400 flex items-center justify-center shadow-lg">
                <div className="flex gap-0.5">
                  <span className="w-0.5 h-3.5 bg-amber-300 rounded" />
                  <span className="w-0.5 h-3.5 bg-amber-300 rounded" />
                </div>
              </div>
            </div>

            <div className="absolute top-3 left-3 px-2 py-0.5 rounded bg-black/75 border border-white/15 font-mono-tech text-[10px] text-emerald-300 pointer-events-none">
              NORMAL (ALL ON)
            </div>
            <div className="absolute top-3 right-3 px-2 py-0.5 rounded bg-black/75 border border-white/15 font-mono-tech text-[10px] text-red-300 pointer-events-none">
              UNPLUGGED: {activePlug.hostname}
            </div>
          </div>
        )}
      </div>

      {/* Calibration Strip */}
      <div className="px-4 py-2 bg-[#faf8f4] border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tech text-[var(--ink-muted)]">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Baseline drift (A vs B): <strong className="text-neutral-900">{baselineNoisePct.toFixed(2)}%</strong>
          </span>
          {activePlug && (
            <>
              <span>
                Raw diff: <strong className="text-neutral-900">{activePlug.raw_visual_diff_pct.toFixed(2)}%</strong>
              </span>
              <span>
                Net visual impact:{" "}
                <strong className={activePlug.net_visual_impact_pct >= 4 ? "text-amber-700" : "text-neutral-900"}>
                  {activePlug.net_visual_impact_pct.toFixed(2)}%
                </strong>
              </span>
            </>
          )}
        </div>
        {noisyBaseline && (
          <span className="inline-flex items-center gap-1 text-amber-800">
            <ShieldAlert className="w-3.5 h-3.5" />
            Dynamic page detected (noise subtracted)
          </span>
        )}
      </div>
    </div>
  );
}
