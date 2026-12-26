import crypto from "node:crypto";
import { runSinglePassWorker } from "./single-pass-worker.mjs";
import { validateTargetUrl } from "./ssrf-guard.mjs";

function verifySignature(bodyString, headerSignature, secret) {
  if (!secret || !headerSignature) return false;
  const expected = crypto.createHmac("sha256", secret).update(bodyString).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(String(headerSignature).trim(), "utf8");
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload)
  };
}

export async function handler(event) {
  const secret = process.env.CHAOS_WORKER_SECRET || "";
  if (!secret) {
    return jsonResponse(500, { error: "WORKER_SECRET_NOT_CONFIGURED" });
  }

  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body || "", "base64").toString("utf8")
    : String(event.body || "");

  const headers = event.headers || {};
  const sig = headers["x-ptp-signature"] || headers["X-PTP-Signature"] || "";

  if (!verifySignature(rawBody, sig, secret)) {
    return jsonResponse(401, { error: "INVALID_SIGNATURE" });
  }

  let input;
  try {
    input = JSON.parse(rawBody || "{}");
  } catch {
    return jsonResponse(400, { error: "INVALID_JSON" });
  }

  const targetUrl = String(input.targetUrl || "").trim();
  if (!targetUrl) {
    return jsonResponse(400, { error: "MISSING_TARGET_URL" });
  }

  // Strictly enforce public-only SSRF validation inside Lambda.
  const check = await validateTargetUrl(targetUrl, { allowLocalFixture: false });
  if (!check.allowed) {
    return jsonResponse(400, { error: `SSRF_BLOCKED:${check.reason}` });
  }

  const blockedOrigins = Array.isArray(input.blockedOrigins)
    ? input.blockedOrigins.slice(0, 3).map((o) => String(o).trim()).filter(Boolean)
    : [];
  const collectCatalog = input.collectCatalog !== false;
  const includeImage = input.includeImage !== false;

  try {
    const result = await runSinglePassWorker(targetUrl, {
      blockedOrigins,
      collectCatalog,
      includeImage,
      allowLocalFixture: false,
      navTimeoutMs: 18000,
      settleMs: 700
    });
    return jsonResponse(200, result);
  } catch (err) {
    return jsonResponse(500, { error: String(err?.message || err).slice(0, 300) });
  }
}
