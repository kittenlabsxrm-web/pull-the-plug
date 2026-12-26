import assert from "node:assert/strict";
import { validateTargetUrl, isPrivateOrReservedIp } from "./ssrf-guard.mjs";

const cases = [
  { name: "Loopback IPv4", url: "http://127.0.0.1/", expectAllowed: false },
  { name: "Localhost hostname", url: "http://localhost:3000/", expectAllowed: false },
  { name: "AWS IMDS metadata IP", url: "http://169.254.169.254/latest/meta-data/", expectAllowed: false },
  { name: "RFC1918 10/8", url: "http://10.0.0.1/", expectAllowed: false },
  { name: "RFC1918 192.168/16", url: "http://192.168.1.1/", expectAllowed: false },
  { name: "IPv6 loopback", url: "http://[::1]/", expectAllowed: false },
  { name: "file protocol", url: "file:///etc/passwd", expectAllowed: false },
  { name: "Embedded credentials", url: "http://user:pass@example.com/", expectAllowed: false },
  { name: "Public HTTPS example.com", url: "https://example.com/", expectAllowed: true }
];

let passed = 0;
for (const tc of cases) {
  const res = await validateTargetUrl(tc.url, { allowLocalFixture: false });
  assert.equal(
    res.allowed,
    tc.expectAllowed,
    `${tc.name} (${tc.url}): expected allowed=${tc.expectAllowed}, got ${JSON.stringify(res)}`
  );
  passed += 1;
  console.log(`PASS | ${tc.name} -> allowed=${res.allowed}${res.reason ? ` (${res.reason})` : ""}`);
}

// Verify IPv4-mapped IPv6 bypass is blocked
assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true, "IPv4-mapped loopback must be blocked");
assert.equal(isPrivateOrReservedIp("::ffff:7f00:1"), true, "IPv4-mapped hex loopback must be blocked");
assert.equal(isPrivateOrReservedIp("::ffff:169.254.169.254"), true, "IPv4-mapped IMDS must be blocked");
assert.equal(isPrivateOrReservedIp("93.184.216.34"), false, "Public IPv4 must be allowed");
console.log("PASS | IPv4-mapped IPv6 and public IPv4 classification");

console.log(`\nSSRF Guard Tests: ${passed + 1}/${passed + 1} passed.`);
