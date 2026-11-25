// Request handlers shared by the Vercel functions (api/*.js) and the Node server (server.js).
import { timingSafeEqual } from "node:crypto";
import { config, publicConfig } from "./config.js";
import { getCatalog, createQuoteFromCart } from "./cpq.js";

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function fail(res, err) {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  // Turnstile's own error message is safe to show (it never carries the key); add its requestId for support.
  send(res, status >= 500 && !err.body ? 500 : status, {
    error: err.message || "Something went wrong",
    requestId: err.requestId,
  });
}

async function readJson(req) {
  if (req.body && typeof req.body === "object") return req.body; // Vercel pre-parses JSON
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 100_000) throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(c);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try { return text ? JSON.parse(text) : {}; } catch { throw Object.assign(new Error("Body must be JSON"), { status: 400 }); }
}

function accessCodeOk(req) {
  if (!config.accessCode) return true;
  const given = Buffer.from(String(req.headers["x-demo-code"] || ""));
  const want = Buffer.from(config.accessCode);
  return given.length === want.length && timingSafeEqual(given, want);
}

export async function handleCatalog(req, res) {
  if (req.method !== "GET") return send(res, 405, { error: "Use GET" });
  try {
    send(res, 200, { ...(await getCatalog()), config: publicConfig() });
  } catch (err) {
    fail(res, err);
  }
}

export async function handleQuote(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
  if (!accessCodeOk(req)) return send(res, 401, { error: "Wrong or missing access code." });
  try {
    send(res, 200, await createQuoteFromCart(await readJson(req)));
  } catch (err) {
    fail(res, err);
  }
}
