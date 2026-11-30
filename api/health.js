// Vercel serverless function: GET /api/health
// Connectivity check for the Turnstile API host. Sends no API key and returns no secrets.
import { lookup } from "node:dns/promises";
import { config } from "../lib/config.js";
import { describeCause } from "../lib/turnstile.js";

export default async function handler(req, res) {
  const host = new URL(config.apiBaseUrl).host;
  const out = { apiBaseUrl: config.apiBaseUrl, mock: config.mock, keyPresent: Boolean(config.apiKey),
    keyHadWhitespace: (process.env.TURNSTILE_API_KEY || "") !== (process.env.TURNSTILE_API_KEY || "").trim(),
    customerIdPresent: Boolean(config.demoCustomerId), node: process.version };
  try { out.dns = await lookup(host, { all: true }); } catch (err) { out.dns = { error: describeCause(err) }; }
  const started = Date.now();
  try {
    const r = await fetch(config.apiBaseUrl + "/products", { headers: { Accept: "application/json", "Turnstile-Version": config.apiVersion } });
    out.unauthenticatedProbe = { status: r.status, ms: Date.now() - started, server: r.headers.get("server"), body: (await r.text()).slice(0, 200) };
  } catch (err) {
    out.unauthenticatedProbe = { error: describeCause(err), ms: Date.now() - started };
  }
  // ?probe=1 checks a fixed list of candidate hosts (no key sent), to find where the public API answers.
  if (new URL(req.url || "/", "http://x").searchParams.get("probe") === "1") {
    const candidates = [
      "https://api.turnstile.com/api/public-api/products",
      "https://api.turnstile.ai/api/public-api/products",
      "https://workers.app.turnstile.ai/api/public-api/products",
      "https://app.turnstile.ai/api/public-api/products",
      "https://workers.app.turnstile.ai/api/healthcheck",
    ];
    out.probes = await Promise.all(candidates.map(async (u) => {
      const t = Date.now();
      try {
        const r = await fetch(u, { headers: { Accept: "application/json", "Turnstile-Version": config.apiVersion }, redirect: "manual", signal: AbortSignal.timeout(8000) });
        return { url: u, status: r.status, type: r.headers.get("content-type"), location: r.headers.get("location"), body: (await r.text()).slice(0, 150), ms: Date.now() - t };
      } catch (err) { return { url: u, error: describeCause(err), ms: Date.now() - t }; }
    }));
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(out, null, 2));
}
