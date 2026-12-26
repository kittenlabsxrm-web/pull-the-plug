import dns from "node:dns/promises";
import net from "node:net";

const FORBIDDEN_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.aws.internal",
  "instance-data"
]);

function ipv4ToInt(ip) {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ipInt, baseStr, prefixLen) {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null || ipInt === null) return false;
  const mask = prefixLen === 0 ? 0 : ((0xffffffff << (32 - prefixLen)) >>> 0);
  return ((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0);
}

const PRIVATE_CIDRS_4 = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4]
];

export function isPrivateOrReservedIp(rawIp) {
  const ip = String(rawIp || "").trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const family = net.isIP(ip);
  if (family === 4) {
    const ipInt = ipv4ToInt(ip);
    return PRIVATE_CIDRS_4.some(([base, prefix]) => inCidr4(ipInt, base, prefix));
  }
  if (family === 6) {
    if (ip === "::" || ip === "::1") return true;
    // IPv4-mapped IPv6 addresses (dotted or hex form)
    const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mappedDotted) {
      return isPrivateOrReservedIp(mappedDotted[1]);
    }
    const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIp(v4);
    }
    //fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    const first = Number.parseInt(ip.split(":")[0] || "0", 16);
    if (Number.isNaN(first)) return true;
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

function normalizeHost(hostname) {
  return String(hostname || "").trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
}

export async function validateTargetUrl(
  rawUrl,
  { allowLocalFixture = false, allowedLocalHosts = [], dnsCache = null } = {}
) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    return { allowed: false, reason: "INVALID_URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: `DISALLOWED_PROTOCOL:${parsed.protocol}` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: "EMBEDDED_CREDENTIALS" };
  }

  const host = normalizeHost(parsed.hostname);
  if (!host) {
    return { allowed: false, reason: "EMPTY_HOSTNAME" };
  }

  const allowedSet = new Set(allowedLocalHosts.map((h) => normalizeHost(h)));
  if (allowLocalFixture && allowedSet.has(host)) {
    return { allowed: true, url: parsed, resolvedIps: ["127.0.0.1"], localFixture: true };
  }

  if (
    FORBIDDEN_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return { allowed: false, reason: "FORBIDDEN_HOSTNAME" };
  }

  const ipFamily = net.isIP(host);
  if (ipFamily !== 0) {
    if (isPrivateOrReservedIp(host)) {
      return { allowed: false, reason: "PRIVATE_IP_LITERAL" };
    }
    return { allowed: true, url: parsed, resolvedIps: [host] };
  }

  let records;
  if (dnsCache && dnsCache.has(host)) {
    records = dnsCache.get(host);
  } else {
    try {
      records = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      return { allowed: false, reason: "DNS_RESOLUTION_FAILED" };
    }
    if (!records || records.length === 0) {
      return { allowed: false, reason: "DNS_EMPTY" };
    }
    if (dnsCache) {
      dnsCache.set(host, records);
    }
  }

  const resolvedIps = records.map((r) => r.address);
  for (const ip of resolvedIps) {
    if (isPrivateOrReservedIp(ip)) {
      return { allowed: false, reason: `PRIVATE_DNS_IP:${ip}` };
    }
  }

  return { allowed: true, url: parsed, resolvedIps };
}

export async function attachSsrfRouteGuard(
  contextOrPage,
  { allowLocalFixture = false, allowedLocalHosts = [], blockedOrigins = [], onBlocked = null } = {}
) {
  const dnsCache = new Map();
  const blockSet = new Set(blockedOrigins.map((o) => String(o).toLowerCase().replace(/\/+$/, "")));

  await contextOrPage.route("**/*", async (route) => {
    const request = route.request();
    const urlStr = request.url();

    if (urlStr.startsWith("data:") || urlStr.startsWith("blob:") || urlStr === "about:blank") {
      await route.continue();
      return;
    }

    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      if (onBlocked) onBlocked({ url: urlStr, reason: "INVALID_URL", kind: "ssrf" });
      await route.abort("blockedbyclient");
      return;
    }

    const originLower = parsed.origin.toLowerCase();
    if (blockSet.has(originLower)) {
      if (onBlocked) {
        onBlocked({
          url: urlStr,
          origin: parsed.origin,
          resourceType: request.resourceType(),
          reason: "UNPLUGGED_ORIGIN",
          kind: "unplug"
        });
      }
      await route.abort("failed");
      return;
    }

    const check = await validateTargetUrl(urlStr, {
      allowLocalFixture,
      allowedLocalHosts,
      dnsCache
    });

    if (!check.allowed) {
      if (onBlocked) {
        onBlocked({
          url: urlStr,
          origin: parsed.origin,
          resourceType: request.resourceType(),
          reason: check.reason,
          kind: "ssrf"
        });
      }
      await route.abort("blockedbyclient");
      return;
    }

    await route.continue();
  });
}
