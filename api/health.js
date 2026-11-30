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
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(out, null, 2));
}
