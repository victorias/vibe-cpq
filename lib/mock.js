// TURNSTILE_MOCK=1: the same responses the live path returns, with no network calls.
// Useful for screenshots, offline demos and UI work. Mock data is fictional.
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { cartTotal } from "./cpq.js";

const products = [
  { id: "0b6f0c1e-4c1f-4a8e-9a51-6d1f6b2f0a01", name: "Platform license", sku: "PLAT", unitPriceMinorUnits: 1_200_00, unitLabel: "seat" },
  { id: "0b6f0c1e-4c1f-4a8e-9a51-6d1f6b2f0a02", name: "Usage credits (1,000)", sku: "CRED-1K", unitPriceMinorUnits: 250_00, unitLabel: "pack" },
  { id: "0b6f0c1e-4c1f-4a8e-9a51-6d1f6b2f0a03", name: "Premium support", sku: "SUP-P", unitPriceMinorUnits: 5_000_00, unitLabel: "plan" },
  { id: "0b6f0c1e-4c1f-4a8e-9a51-6d1f6b2f0a04", name: "Implementation", sku: "IMPL", unitPriceMinorUnits: 8_000_00, unitLabel: "project" },
];

export function mockCatalog() {
  return {
    currency: config.currency,
    termMonths: config.termMonths,
    products: products.map((p) => ({ ...p, description: "" })),
    calls: [{ method: "GET", path: "/products", status: 200, ms: 0, mock: true }],
  };
}

export function mockCreateQuote(cart) {
  const id = randomUUID();
  const total = cartTotal(cart.items);
  return {
    quoteId: id,
    quoteName: cart.quoteName,
    quoteUrl: `https://app.turnstile.ai/example/quotes/${id}`,
    status: "draft",
    currency: config.currency,
    cartTotalMinorUnits: total,
    turnstileTotalMinorUnits: total,
    mock: true,
    calls: [
      { method: "POST", path: "/quotes", status: 200, ms: 0, mock: true },
      { method: "PUT", path: `/quotes/${id}/commercial-terms`, status: 200, ms: 0, mock: true },
      { method: "GET", path: `/quotes/${id}`, status: 200, ms: 0, mock: true },
    ],
  };
}
