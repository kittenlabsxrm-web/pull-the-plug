import dns from "node:dns/promises";
import net from "node:net";

const FORBIDDEN_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.aws.internal",
  "instance-data"
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inCidr4(ipInt: number | null, baseStr: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseStr);
  if (baseInt === null || ipInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
  return ((ipInt & mask) >>> 0) === ((baseInt & mask) >>> 0);
}

const PRIVATE_CIDRS_4: Array<[string, number]> = [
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

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = String(rawIp || "").trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const family = net.isIP(ip);
  if (family === 4) {
    const ipInt = ipv4ToInt(ip);
    return PRIVATE_CIDRS_4.some(([base, prefix]) => inCidr4(ipInt, base, prefix));
  }
  if (family === 6) {
    if (ip === "::" || ip === "::1") return true;
    const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mappedDotted) return isPrivateOrReservedIp(mappedDotted[1]);
    const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      return isPrivateOrReservedIp(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    const first = Number.parseInt(ip.split(":")[0] || "0", 16);
    if (Number.isNaN(first)) return true;
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export async function validatePublicUrl(rawUrl: string): Promise<
  | { allowed: true; url: URL; resolvedIps: string[] }
  | { allowed: false; reason: string }
> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl).trim());
  } catch {
    return { allowed: false, reason: "INVALID_URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: `DISALLOWED_PROTOCOL:${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: "EMBEDDED_CREDENTIALS" };
  }

  const host = parsed.hostname.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (!host) return { allowed: false, reason: "EMPTY_HOSTNAME" };

  if (
    FORBIDDEN_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return { allowed: false, reason: "FORBIDDEN_HOSTNAME" };
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      return { allowed: false, reason: "PRIVATE_IP_LITERAL" };
    }
    return { allowed: true, url: parsed, resolvedIps: [host] };
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    return { allowed: false, reason: "DNS_RESOLUTION_FAILED" };
  }
  if (!records || records.length === 0) {
    return { allowed: false, reason: "DNS_EMPTY" };
  }

  const resolvedIps = records.map((r) => r.address);
  for (const ip of resolvedIps) {
    if (isPrivateOrReservedIp(ip)) {
      return { allowed: false, reason: `PRIVATE_DNS_IP:${ip}` };
    }
  }

  return { allowed: true, url: parsed, resolvedIps };
}
