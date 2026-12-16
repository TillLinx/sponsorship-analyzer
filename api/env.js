const cloudflareEnv = () => globalThis.__SPONSORSHIP_ENV__;

export function readEnv(name) {
  if (typeof process !== "undefined" && process.env && process.env[name] != null) {
    return process.env[name];
  }
  const env = cloudflareEnv();
  if (env && typeof env === "object" && env[name] != null) return env[name];
  return undefined;
}
