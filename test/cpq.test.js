import { test } from "node:test";
import assert from "node:assert/strict";

process.env.TURNSTILE_MOCK = "1";
const { buildCommercialTerms, validateCart, cartTotal, createQuoteFromCart } = await import("../lib/cpq.js");

const P1 = "6d2c8251-3a66-419d-9c94-d334bb9ae164";
const P2 = "12bc6302-f0ee-4720-a118-99a3f3f8fa16";

test("cart validation drops zero lines and rejects bad input", () => {
  const cart = validateCart({ items: [
    { productId: P1, name: "Core", quantity: 10, unitPriceMinorUnits: 120000 },
    { productId: P2, name: "Fee", quantity: 0, unitPriceMinorUnits: 500000 },
  ] });
  assert.equal(cart.items.length, 1);
  assert.throws(() => validateCart({ items: [] }), /at least one/);
  assert.throws(() => validateCart({ items: [{ productId: "x", name: "a", quantity: 1, unitPriceMinorUnits: 1 }] }), /product ID/);
  assert.throws(() => validateCart({ items: [{ productId: P1, name: "a", quantity: 1, unitPriceMinorUnits: -1 }] }), /zero or more/);
});

test("commercial terms: one prepaid-allotment line per product", () => {
  const items = [
    { productId: P1, name: "Turnstile Core", quantity: 10, unitPriceMinorUnits: 120000 },
    { productId: P2, name: "Platform Fee", quantity: 1, unitPriceMinorUnits: 500000 },
  ];
  const t = buildCommercialTerms(items, "cur-unit", "qty-unit");
  assert.equal(cartTotal(items), 1700000);
  assert.deepEqual(t.units, ["cur-unit", "qty-unit"]);
  assert.equal(t.phases.length, 1);
  assert.deepEqual(t.phases[0].termLength, { duration: 12, unit: "MONTHS" });
  assert.deepEqual(t.phases[0].lineItems.map((l) => l.expressionRefs), [["pre_l1", "pre_l1_grant"], ["pre_l2", "pre_l2_grant"]]);
  assert.equal(t.phases[0].lineItems[0].description, "10 × $1,200.00 per year");
  const total = t.parameters.find((p) => p.expressionRef === "pre_l1" && p.name === "total_cost_in_cents");
  assert.equal(total.numberValue, 1200000);
  const grant = t.expressions.find((e) => e.name === "pre_l1_grant");
  assert.equal(grant.expiresExpression, "CURRENT_PERIOD_END()");
  assert.equal(grant.unitId, "qty-unit");
});

test("mock quote returns a link and matching total", async () => {
  const r = await createQuoteFromCart({ items: [{ productId: P1, name: "Core", quantity: 3, unitPriceMinorUnits: 1000 }] });
  assert.equal(r.turnstileTotalMinorUnits, 3000);
  assert.match(r.quoteUrl, /^https:\/\/app\.turnstile\.ai\/example\/quotes\//);
});
