// Plain Node server for local runs and Railway. No dependencies.
// Serves public/ and routes /api/catalog and /api/quote to the same handlers Vercel uses.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, dirname, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handleCatalog, handleQuote } from "./lib/http.js";
import handleHealth from "./api/health.js";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "public");
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".ico": "image/x-icon" };

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/api/catalog") return handleCatalog(req, res);
  if (pathname === "/api/quote") return handleQuote(req, res);
  if (pathname === "/api/health") return handleHealth(req, res);
  if (pathname === "/healthz") { res.end("ok"); return; }

  const file = normalize(join(publicDir, pathname === "/" ? "index.html" : pathname));
  if (!file.startsWith(publicDir)) { res.statusCode = 403; return res.end(); }
  try {
    const body = await readFile(file);
    res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end("Not found");
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`Vibe CPQ on http://localhost:${port}`));
