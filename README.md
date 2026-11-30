# Vibe CPQ

A one-screen CPQ built only on the [Turnstile public API](https://docs.turnstile.ai/api).
Pick products from the Turnstile catalog, set quantities, watch the total update, and create the
quote in Turnstile with one button. The page returns a link to the draft quote.

It is meant to be read as much as run: a sales demo, a developer reference and a marketing artifact.
No approvals, phases, signatures or publishing.

## How it works

```
Browser (public/index.html)          Server (api/*.js or server.js)          Turnstile public API
---------------------------          ------------------------------          --------------------
load page          ── GET /api/catalog ──▶  list products        ── GET  /products
pick products, qty (total is computed in the browser, no calls)
"Create quote"     ── POST /api/quote ──▶  find units            ── GET  /units  (POST /units once, if missing)
                                           create draft          ── POST /quotes
                                           price it              ── PUT  /quotes/{id}/commercial-terms
                                           read it back          ── GET  /quotes/{id}   → quoteUrl, total
```

The API key lives only on the server. The Turnstile public API is not CORS-enabled and is
[server-side only](https://docs.turnstile.ai/api/common/cors). Every request sends `x-api-key`,
a pinned `Turnstile-Version`, and an `Idempotency-Key` on writes.

Each product becomes one line on a single 12-month phase, priced as a prepaid allotment
(`pre_` fee: quantity N, total N × unit price, billed yearly in advance). That is the fee shape
Turnstile documents for anything priced by quantity. If pricing fails, the half-built draft is deleted.

The page lists every public API call it made, with status and timing, so a developer can see the flow.

## Files

| Path | What it is |
| --- | --- |
| `public/index.html` | The whole UI. Vanilla HTML/JS, no build step. |
| `api/catalog.js`, `api/quote.js` | Vercel serverless functions. |
| `server.js` | Plain Node server for local runs and Railway. Same handlers. |
| `lib/turnstile.js` | Thin public-API client (headers, idempotency, error envelope). |
| `lib/cpq.js` | Catalog merge, cart validation, quote creation, commercial-terms builder. |
| `lib/mock.js` | Fictional catalog for `TURNSTILE_MOCK=1`. |
| `test/cpq.test.js` | `npm test`. Uses Node's built-in test runner. |

No npm dependencies. Node 18 or later.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `TURNSTILE_API_KEY` | yes | Scopes: `product:read`, `quote:read`, `quote:write`, `units:read`. Add `units:write` only if the quantity unit doesn't exist yet. |
| `TURNSTILE_DEMO_CUSTOMER_ID` | yes | Every quote is created for this customer. Use a dedicated demo customer in a demo org, never a real one. |
| `TURNSTILE_API_BASE_URL` | no | Default `https://app.turnstile.ai/api/public-api`. The docs' `api.turnstile.com` host fails its TLS handshake as of 2026-11-30. `GET /api/health?probe=1` checks which hosts answer. |
| `TURNSTILE_API_VERSION` | no | Default `2025-12-15`. |
| `PRICEBOOK_JSON` | recommended | JSON array of `{ productId, unitPriceMinorUnits, unitLabel }`. Only these products are shown, in this order. Without it the whole catalog is shown at $0 and prices are typed in. A `pricebook.json` file works too. See `pricebook.example.json`. |
| `DEMO_ACCESS_CODE` | recommended on public URLs | When set, the page asks for this code before creating a quote. |
| `QUOTE_CURRENCY` | no | Default `USD`. |
| `QUOTE_TERM_MONTHS` | no | Default `12`. |
| `TURNSTILE_QUANTITY_UNIT_LABEL` | no | Named unit for quantities. Default `units`; created on first use if missing. |
| `TURNSTILE_CURRENCY_UNIT_ID`, `TURNSTILE_QUANTITY_UNIT_ID` | no | Skip the unit lookups. |
| `TURNSTILE_MOCK` | no | `1` = fictional catalog, no API calls. |

## Run locally

```bash
npm run dev            # mock data, http://localhost:3000
npm test

# against a real org
cp .env.example .env   # fill it in
set -a; . ./.env; set +a
npm start
```

## Deploy to Vercel

1. Push this folder to a GitHub repo (or run `vercel` from it).
2. Import it in Vercel. Framework preset: **Other**. No build command, no output directory.
   Vercel serves `public/` as static files and `api/*.js` as functions.
3. Add the environment variables above under Settings → Environment Variables.
4. Deploy. The page is at `/`, the functions at `/api/catalog` and `/api/quote`.

## Deploy to Railway

1. Create a project from the GitHub repo (or `railway up` from this folder).
2. Railway detects Node and runs `npm start` (`node server.js`), which listens on `$PORT`.
3. Add the environment variables in the service's Variables tab.
4. Generate a domain under Settings → Networking. Health check path: `/healthz`.

## Publishing (left out on purpose)

The public API can publish a quote: `POST /quotes/{quoteId}/publish`. Publishing starts the
customer workflow and emails the customer, so this demo stops at the draft. To add it later:
set an order flow with `PATCH /quotes/{quoteId}/workflow-settings`, add a signer, run
`POST /quotes/{quoteId}/validate`, then publish. `POST /quotes/{quoteId}/access-links` returns the
customer-facing view, sign or pay URL once a quote is published. A quote that matches an approval
rule cannot be published through the API.

## API gaps found

- **No list prices on products.** `GET /products` returns name, SKU and description only; pricing
  lives on quote and contract line items. The demo keeps its own price book (`PRICEBOOK_JSON`).
- **No public quote-pricing preview without a draft.** The live total is computed in the browser.
  Turnstile's own total (`value.totalContractValueInMinorUnits`) is read back after the quote is
  created and shown next to the link, so the two can be compared.
- **Units are a prerequisite.** Expression pricing needs a currency unit and a named unit, so the
  key needs `units:read` (and `units:write` once, if the named unit is missing).
- **`quoteUrl` opens the Turnstile app**, so only signed-in members of that org can view it.
  A customer-facing link exists only after publishing.
- **Expression-priced quotes are read-only for pricing in the Turnstile app.** Reps can still edit
  name, terms and contacts there, or duplicate the quote.
