export function adaptVercelHandler(handler) {
  return async function onRequest(context) {
    const { request, env } = context;
    globalThis.__SPONSORSHIP_ENV__ = env || {};

    const headers = {};
    for (const [name, value] of request.headers) headers[name.toLowerCase()] = value;
    if (!headers["x-forwarded-for"] && headers["cf-connecting-ip"]) {
      headers["x-forwarded-for"] = headers["cf-connecting-ip"];
    }

    let body = "";
    if (request.method !== "GET" && request.method !== "HEAD") {
      body = await request.text();
    }

    const req = {
      method: request.method,
      headers,
      body,
      socket: { remoteAddress: headers["x-forwarded-for"] || "" },
    };

    let status = 200;
    const responseHeaders = new Headers();
    let payload = "";

    const res = {
      status(code) {
        status = code;
        return this;
      },
      setHeader(name, value) {
        responseHeaders.set(name, String(value));
        return this;
      },
      json(value) {
        responseHeaders.set("content-type", "application/json; charset=utf-8");
        payload = JSON.stringify(value);
        return this;
      },
      send(value) {
        payload = typeof value === "string" ? value : JSON.stringify(value ?? "");
        return this;
      },
      end(value) {
        if (value != null && !payload) payload = String(value);
        return this;
      },
    };

    try {
      await handler(req, res);
    } catch {
      status = 500;
      responseHeaders.set("content-type", "application/json; charset=utf-8");
      payload = JSON.stringify({ error: { code: "internal_error", message: "服务暂时不可用，请稍后再试" } });
    }

    return new Response(payload, { status, headers: responseHeaders });
  };
}
