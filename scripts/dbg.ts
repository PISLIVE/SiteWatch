import { performPinnedRequest } from "../src/lib/security/safe-fetch";
try {
  const res = await performPinnedRequest({
    url: new URL("https://example.com"),
    address: "93.184.216.34",
    family: 4,
    method: "GET",
    headers: {},
    timeoutMs: 8000,
    maxResponseBytes: 262144,
  });
  console.log(res.statusCode, res.body.length);
} catch (e) {
  console.log("ERR", e);
}
