// Minimal client for the Turnstile public API (https://docs.turnstile.ai/api).
// Server-side only: the public API is not CORS-enabled and the key must never reach a browser.
import { randomUUID } from "node:crypto";
import { config } from "./config.js";

export class TurnstileError extends Error {
  constructor(status, body, method, path) {
    const detail = body?.data?.blockingReasons?.length
      ? `${body.message} (${body.data.blockingReasons.join("; ")})`
      : body?.message || `HTTP ${status}`;
    super(`${method} ${path} failed: ${detail}`);
    this.status = status;
    this.body = body;
    this.requestId = body?.requestId;
  }
}

export function describeCause(err) {
  const c = err?.cause || err;
  const parts = [c?.code, c?.message].filter(Boolean).map(String);
  // Redact anything that could echo the key back.
  return parts.join(": ").split(config.apiKey || "\u0000").join("[redacted]").slice(0, 300);
}

function networkError(err, method, path, host) {
  const e = new Error(`${method} ${path} could not reach ${host}: ${describeCause(err) || "fetch failed"}`);
  e.status = 502;
  return e;
}

// Every call is recorded so the UI can show which public endpoints a quote took.
export function createClient(calls = []) {
  async function request(method, path, { query, body } = {}) {
    const url = new URL(config.apiBaseUrl + path);
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
    const headers = {
      "x-api-key": config.apiKey,
      "Turnstile-Version": config.apiVersion,
      Accept: "application/json",
    };
    if (method !== "GET") headers["Idempotency-Key"] = randomUUID();
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const started = Date.now();
    let res;
    try {
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (err) {
      // Network-level failure (DNS, TLS, reset). Report the cause, never the request headers.
      calls.push({ method, path, status: 0, ms: Date.now() - started });
      throw networkError(err, method, path, url.host);
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { message: text.slice(0, 300) }; }
    calls.push({ method, path, status: res.status, ms: Date.now() - started });
    if (!res.ok) throw new TurnstileError(res.status, json, method, path);
    return json;
  }

  return {
    calls,
    listProducts: (q) => request("GET", "/products", { query: q }),
    listUnits: (q) => request("GET", "/units", { query: q }),
    createUnit: (b) => request("POST", "/units", { body: b }),
    createQuote: (b) => request("POST", "/quotes", { body: b }),
    putCommercialTerms: (id, b) => request("PUT", `/quotes/${id}/commercial-terms`, { body: b }),
    getQuote: (id) => request("GET", `/quotes/${id}`),
    deleteQuote: (id) => request("DELETE", `/quotes/${id}`),
  };
}
