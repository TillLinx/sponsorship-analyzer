import { readEnv } from "./env.js";

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;
const buckets = new Map();

export function errorBody(code, message) {
  return { error: { code, message } };
}

export function normalizeAccessCode(value) {
  return String(value ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

export function isAuthorized(req) {
  const expected = readEnv("ACCESS_CODE");
  if (!expected) return true;
  const raw = req.headers?.["x-access-code"];
  const got = Array.isArray(raw) ? raw[0] : raw;
  if (typeof got !== "string") return false;
  return normalizeAccessCode(got) === normalizeAccessCode(expected);
}

export function getClientIp(req) {
  const raw = req.headers?.["x-forwarded-for"] || req.headers?.["x-real-ip"] || "";
  const first = String(Array.isArray(raw) ? raw[0] : raw).split(",")[0].trim();
  return first || req.socket?.remoteAddress || "unknown";
}

export function takeRateLimit(ip, now = Date.now()) {
  const recent = (buckets.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) {
    buckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  buckets.set(ip, recent);
  return true;
}

export function resetRateLimits() {
  buckets.clear();
}

export function applyGuards(req, res) {
  if (!isAuthorized(req)) {
    res.status(401).json(errorBody("unauthorized", "访问码无效"));
    return false;
  }
  if (!takeRateLimit(getClientIp(req))) {
    res.status(429).json(errorBody("rate_limited", "请求过于频繁，请一分钟后再试"));
    return false;
  }
  return true;
}
