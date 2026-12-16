import { readEnv } from "./env.js";

export class ModelError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ModelError";
    this.code = code;
  }
}

export function modelConfig() {
  return {
    apiKey: readEnv("BAILIAN_API_KEY"),
    baseUrl: (readEnv("BAILIAN_BASE_URL") || "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1").replace(/\/$/, ""),
    model: readEnv("BAILIAN_MODEL") || "deepseek-v4.1-flash-1214",
  };
}

export function extractJson(text) {
  const cleaned = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/```json|```/g, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new ModelError("model_failed", "Model returned non-JSON content");
    }
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new ModelError("model_failed", "Model returned non-JSON content");
    }
  }
}

export async function callModel({
  messages,
  maxTokens = 1800,
  temperature = 0.3,
  timeoutMs = 25000,
  fetchImpl = fetch,
  webSearch = false,
  searchOptions = null,
}) {
  const { apiKey, baseUrl, model } = modelConfig();
  if (!apiKey) throw new ModelError("missing_key", "BAILIAN_API_KEY is not configured");

  const body = { model, messages, max_tokens: maxTokens, temperature, enable_thinking: false };
  if (webSearch) {
    body.enable_search = true;
    body.search_options = searchOptions || { forced_search: true, freshness: 180 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ModelError("model_failed", `Bailian HTTP ${response.status}`);
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new ModelError("model_failed", "Bailian returned empty content");
    return content;
  } catch (error) {
    if (error instanceof ModelError) throw error;
    if (error?.name === "AbortError") throw new ModelError("model_timeout", "Model request timed out");
    throw new ModelError("model_failed", String(error?.message || error));
  } finally {
    clearTimeout(timer);
  }
}
