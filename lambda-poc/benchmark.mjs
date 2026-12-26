import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runChaosExperiment } from "./chaos-runner.mjs";
import { startFixtureServers } from "./target-fixture/fixture.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROOF_OUT = path.resolve(__dirname, "..", "docs", "proof", "local-poc-benchmark.json");

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

async function runFixtureSuite(iterations = 10) {
  const fixture = await startFixtureServers();
  const runs = [];
  let accuracyMatches = 0;

  try {
    const expected = {
      [fixture.paymentsOrigin]: "CRITICAL_OUTAGE",
      [fixture.assetsOrigin]: "DEGRADED",
      [fixture.analyticsOrigin]: "RESILIENT"
    };

    for (let i = 1; i <= iterations; i += 1) {
      const report = await runChaosExperiment(fixture.targetUrl, {
        allowLocalFixture: true,
        allowedLocalHosts: ["127.0.0.1"],
        maxPlugs: 3,
        originsToUnplug: [fixture.paymentsOrigin, fixture.assetsOrigin, fixture.analyticsOrigin],
        navTimeoutMs: 10000,
        totalBudgetMs: 45000
      });

      const verdictMap = Object.fromEntries(report.experiments.map((e) => [e.origin, e.verdict]));
      const ok =
        verdictMap[fixture.paymentsOrigin] === expected[fixture.paymentsOrigin] &&
        verdictMap[fixture.assetsOrigin] === expected[fixture.assetsOrigin] &&
        verdictMap[fixture.analyticsOrigin] === expected[fixture.analyticsOrigin];

      if (ok) accuracyMatches += 1;

      runs.push({
        run: i,
        ok,
        durationMs: report.durationMs,
        naturalNoiseDiffPct: report.baseline.naturalNoiseDiffPct,
        payments: report.experiments.find((e) => e.origin === fixture.paymentsOrigin),
        assets: report.experiments.find((e) => e.origin === fixture.assetsOrigin),
        analytics: report.experiments.find((e) => e.origin === fixture.analyticsOrigin)
      });

      console.log(
        `Fixture #${i}: ${ok ? "PASS" : "FAIL"} | ${report.durationMs}ms | noise=${report.baseline.naturalNoiseDiffPct}% | ` +
          `payments=${verdictMap[fixture.paymentsOrigin]} assets=${verdictMap[fixture.assetsOrigin]} analytics=${verdictMap[fixture.analyticsOrigin]}`
      );
    }
  } finally {
    await fixture.closeAll();
  }

  const durations = runs.map((r) => r.durationMs);
  const noises = runs.map((r) => r.naturalNoiseDiffPct);
  return {
    iterations,
    accuracyMatches,
    accuracyPct: Number(((accuracyMatches / iterations) * 100).toFixed(1)),
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    avgNoisePct: Number((noises.reduce((a, b) => a + b, 0) / noises.length).toFixed(3)),
    sampleLastRun: runs[runs.length - 1]
  };
}

async function runPublicSiteSuite(sites, iterations = 3) {
  const results = [];
  for (const url of sites) {
    const runs = [];
    for (let i = 1; i <= iterations; i += 1) {
      try {
        const report = await runChaosExperiment(url, {
          allowLocalFixture: false,
          maxPlugs: 3,
          navTimeoutMs: 15000,
          totalBudgetMs: 45000
        });
        runs.push({
          run: i,
          ok: !report.baseline.navigationError,
          statusCode: report.baseline.statusCode,
          durationMs: report.durationMs,
          naturalNoiseDiffPct: report.baseline.naturalNoiseDiffPct,
          thirdPartyOriginCount: report.thirdPartyOrigins.length,
          experiments: report.experiments.map((e) => ({
            origin: e.origin,
            verdict: e.verdict,
            netVisualImpactPct: e.netVisualImpactPct,
            blockedRequestCount: e.blockedRequestCount,
            newPageErrors: e.newPageErrors.length,
            newConsoleErrors: e.newConsoleErrors.length
          }))
        });
        console.log(
          `Public ${url} #${i}: HTTP ${report.baseline.statusCode} | ${report.durationMs}ms | noise=${report.baseline.naturalNoiseDiffPct}% | ` +
            `3rdParty=${report.thirdPartyOrigins.length} | verdicts=${report.experiments.map((e) => e.verdict).join(",") || "none"}`
        );
      } catch (err) {
        runs.push({ run: i, ok: false, error: String(err?.message || err) });
        console.log(`Public ${url} #${i}: ERROR ${String(err?.message || err)}`);
      }
    }

    const okRuns = runs.filter((r) => r.ok);
    const durations = okRuns.map((r) => r.durationMs);
    results.push({
      url,
      iterations,
      succeeded: okRuns.length,
      p50Ms: percentile(durations, 50),
      p95Ms: percentile(durations, 95),
      runs
    });
  }
  return results;
}

const started = new Date().toISOString();
const fixtureSummary = await runFixtureSuite(10);
const publicSites = ["https://example.com", "https://news.ycombinator.com"];
const publicSummary = await runPublicSiteSuite(publicSites, 3);

const summary = {
  generatedAt: started,
  nodeVersion: process.version,
  platform: `${process.platform}-${process.arch}`,
  fixtureSummary,
  publicSummary
};

fs.mkdirSync(path.dirname(PROOF_OUT), { recursive: true });
fs.writeFileSync(PROOF_OUT, JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(`\nSaved benchmark summary to ${PROOF_OUT}`);

if (fixtureSummary.accuracyMatches < fixtureSummary.iterations) {
  process.exitCode = 1;
}
