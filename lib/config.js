// Runtime configuration, read from environment variables.
// Everything here stays on the server. Nothing in this file is sent to the browser
// except the public fields returned by publicConfig().
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadPricebook() {
  // A price list keyed by Turnstile product ID. Turnstile products carry no price,
  // so the demo supplies list prices itself (see README, "API gaps").
  const raw = process.env.PRICEBOOK_JSON
    ? process.env.PRICEBOOK_JSON
    : existsSync(join(root, "pricebook.json"))
      ? readFileSync(join(root, "pricebook.json"), "utf8")
      : "[]";
  const list = JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error("PRICEBOOK_JSON must be a JSON array");
  return list.map((p) => ({
    productId: String(p.productId),
    unitPriceMinorUnits: Math.round(Number(p.unitPriceMinorUnits ?? 0)),
    unitLabel: p.unitLabel ? String(p.unitLabel) : null,
  }));
}

export const config = {
  mock: process.env.TURNSTILE_MOCK === "1",
  apiBaseUrl: (process.env.TURNSTILE_API_BASE_URL || "https://api.turnstile.com/api/public-api").replace(/\/+$/, ""),
  // Trimmed: a key pasted into a CLI prompt often carries a trailing newline.
  apiKey: (process.env.TURNSTILE_API_KEY || "").trim(),
  apiVersion: process.env.TURNSTILE_API_VERSION || "2025-12-15",
  demoCustomerId: process.env.TURNSTILE_DEMO_CUSTOMER_ID || "",
  currency: (process.env.QUOTE_CURRENCY || "USD").toUpperCase(),
  termMonths: Number(process.env.QUOTE_TERM_MONTHS || 12),
  quantityUnitLabel: process.env.TURNSTILE_QUANTITY_UNIT_LABEL || "units",
  currencyUnitId: process.env.TURNSTILE_CURRENCY_UNIT_ID || "",
  quantityUnitId: process.env.TURNSTILE_QUANTITY_UNIT_ID || "",
  accessCode: process.env.DEMO_ACCESS_CODE || "",
  pricebook: loadPricebook(),
};

export function publicConfig() {
  return {
    mock: config.mock,
    currency: config.currency,
    termMonths: config.termMonths,
    accessCodeRequired: Boolean(config.accessCode),
  };
}

// The catalog needs only the API key; creating a quote also needs the demo customer.
export function assertLiveConfig({ needCustomer = true } = {}) {
  const missing = [];
  if (!config.apiKey) missing.push("TURNSTILE_API_KEY");
  if (needCustomer && !config.demoCustomerId) missing.push("TURNSTILE_DEMO_CUSTOMER_ID");
  if (missing.length) {
    const err = new Error(`Missing environment variables: ${missing.join(", ")}`);
    err.status = 500;
    throw err;
  }
}
