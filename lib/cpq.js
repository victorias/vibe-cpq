// The two things the demo does: read the catalog, and turn a cart into a Turnstile quote.
import { config, assertLiveConfig } from "./config.js";
import { createClient } from "./turnstile.js";
import { mockCatalog, mockCreateQuote } from "./mock.js";

const MAX_QTY = 1_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- Catalog: GET /products ----------
export async function getCatalog() {
  if (config.mock) return mockCatalog();
  assertLiveConfig({ needCustomer: false });
  const client = createClient();
  const products = [];
  let startingAfter;
  for (let page = 0; page < 10; page++) {
    const res = await client.listProducts({ limit: 100, startingAfter });
    products.push(...res.data);
    if (!res.hasMore || !res.data.length) break;
    startingAfter = res.data[res.data.length - 1].id;
  }
  return mergePricebook(products, client.calls);
}

function mergePricebook(products, calls) {
  const prices = new Map(config.pricebook.map((p) => [p.productId, p]));
  // With a price book, show only priced products, in price-book order.
  // Without one, show the whole catalog and let the rep type prices.
  const chosen = prices.size
    ? config.pricebook.map((p) => products.find((x) => x.id === p.productId)).filter(Boolean)
    : products;
  return {
    currency: config.currency,
    termMonths: config.termMonths,
    products: chosen.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      description: p.description || "",
      unitPriceMinorUnits: prices.get(p.id)?.unitPriceMinorUnits ?? 0,
      unitLabel: prices.get(p.id)?.unitLabel ?? null,
    })),
    calls,
  };
}

// ---------- Quote: POST /quotes, PUT /quotes/{id}/commercial-terms, GET /quotes/{id} ----------
export function validateCart(input) {
  const items = Array.isArray(input?.items) ? input.items : [];
  const clean = items
    .map((i) => ({
      productId: String(i.productId || ""),
      name: String(i.name || "").slice(0, 200),
      quantity: Math.floor(Number(i.quantity)),
      unitPriceMinorUnits: Math.round(Number(i.unitPriceMinorUnits)),
    }))
    .filter((i) => i.quantity > 0);
  if (!clean.length) throw httpError(400, "Add at least one product with a quantity above zero.");
  for (const i of clean) {
    if (!UUID.test(i.productId)) throw httpError(400, `Not a product ID: ${i.productId}`);
    if (!i.name) throw httpError(400, "Each line needs a product name.");
    if (i.quantity > MAX_QTY) throw httpError(400, `Quantity above ${MAX_QTY} for ${i.name}.`);
    if (!Number.isFinite(i.unitPriceMinorUnits) || i.unitPriceMinorUnits < 0) {
      throw httpError(400, `Price must be zero or more for ${i.name}.`);
    }
  }
  const quoteName = String(input?.quoteName || "").trim().slice(0, 120) ||
    `Vibe CPQ quote ${new Date().toISOString().slice(0, 10)}`;
  return { items: clean, quoteName };
}

export function cartTotal(items) {
  return items.reduce((sum, i) => sum + i.quantity * i.unitPriceMinorUnits, 0);
}

export async function createQuoteFromCart(input) {
  const cart = validateCart(input);
  if (config.mock) return mockCreateQuote(cart);
  assertLiveConfig();

  const client = createClient();
  const { currencyUnitId, quantityUnitId } = await resolveUnits(client);

  const quote = await client.createQuote({
    customerId: config.demoCustomerId,
    name: cart.quoteName,
    currency: config.currency,
  });

  try {
    await client.putCommercialTerms(quote.id, buildCommercialTerms(cart.items, currencyUnitId, quantityUnitId));
  } catch (err) {
    // Don't leave a half-built draft behind in the demo org.
    await client.deleteQuote(quote.id).catch(() => {});
    throw err;
  }

  const saved = await client.getQuote(quote.id);
  return {
    quoteId: saved.id,
    quoteName: saved.name,
    quoteUrl: saved.quoteUrl,
    status: saved.status,
    currency: saved.currency,
    cartTotalMinorUnits: cartTotal(cart.items),
    turnstileTotalMinorUnits: saved.value?.totalContractValueInMinorUnits ?? null,
    calls: client.calls,
  };
}

// One 12-month phase (configurable), one prepaid-allotment line per product:
// quantity N at a total price of N x unit price, billed yearly in advance.
// This is the fee shape Turnstile documents for anything priced by quantity.
export function buildCommercialTerms(items, currencyUnitId, quantityUnitId) {
  const parameters = [];
  const expressions = [];
  const lineItems = [];
  const year = { duration: 1, unit: "YEARS" };
  const num = (name, ref, value) => ({
    name, expressionRef: ref, unitId: null, valueType: "NUMBER",
    numberValue: value, stringValue: null, boolValue: null,
  });

  items.forEach((item, idx) => {
    const ns = `pre_l${idx + 1}`;
    parameters.push(
      num("count", ns, item.quantity),
      num("per", ns, 1),
      num("total_cost_in_cents", ns, item.quantity * item.unitPriceMinorUnits),
      num("discount_in_cents", ns, 0),
    );
    expressions.push(
      {
        name: ns, outputType: "CHARGE", body: "p_total_cost_in_cents - p_discount_in_cents",
        cadence: year, unitId: currencyUnitId, proration: "DAYS", expiresExpression: null,
        billingSchedule: [{ type: "RECURRING", billingDue: "IN_ADVANCE", billingCadence: year }],
      },
      {
        name: `${ns}_grant`, outputType: "GRANT", body: "p_count / p_per",
        cadence: year, unitId: quantityUnitId, proration: null,
        expiresExpression: "CURRENT_PERIOD_END()", billingSchedule: [],
      },
    );
    lineItems.push({
      name: item.name,
      productId: item.productId,
      expressionRefs: [ns, `${ns}_grant`],
      description: `${item.quantity} × ${formatMoney(item.unitPriceMinorUnits)} per year`,
    });
  });

  return {
    currency: config.currency,
    units: [currencyUnitId, quantityUnitId],
    metrics: [],
    parameters,
    expressions,
    phases: [{
      name: "Year 1",
      start: null, // starts on acceptance
      termLength: { duration: config.termMonths, unit: "MONTHS" },
      alignment: "ROLLING",
      autoRenewDuration: null,
      milestone: null,
      lineItems,
    }],
  };
}

// Units back expression pricing: one currency unit for the charge, one named unit for the quantity.
const unitCache = {};
async function resolveUnits(client) {
  if (config.currencyUnitId && config.quantityUnitId) {
    return { currencyUnitId: config.currencyUnitId, quantityUnitId: config.quantityUnitId };
  }
  if (!unitCache.currencyUnitId) {
    unitCache.currencyUnitId = config.currencyUnitId ||
      (await client.listUnits({ currency: config.currency, limit: 1 })).data[0]?.id;
    if (!unitCache.currencyUnitId) {
      unitCache.currencyUnitId = (await client.createUnit({
        kind: "CURRENCY", label: config.currency, currency: config.currency,
      })).id;
    }
  }
  if (!unitCache.quantityUnitId) {
    const label = config.quantityUnitLabel;
    unitCache.quantityUnitId = config.quantityUnitId ||
      (await client.listUnits({ kind: "NAMED", label, limit: 100 })).data
        .find((u) => u.label.toLowerCase() === label.toLowerCase())?.id;
    if (!unitCache.quantityUnitId) {
      unitCache.quantityUnitId = (await client.createUnit({
        kind: "NAMED", label, measure: label.replace(/s$/i, "") || label,
      })).id;
    }
  }
  return { currencyUnitId: unitCache.currencyUnitId, quantityUnitId: unitCache.quantityUnitId };
}

export function formatMoney(minor) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: config.currency }).format(minor / 100);
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
