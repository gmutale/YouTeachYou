# Payments & Swappable Gateways (`src/lib/paymentGateways/`)

You Teach You supports two online payment gateways for paid passes — **Stripe** and **Flutterwave** — behind one swappable interface. Buyers can pay by card in USD, AUD, or ZMW, or by Zambian mobile money (**MTN MoMo**, **Airtel Money**, and **Zamtel Kwacha**) in ZMW. Approved **Not-For-Profit / NGO** accounts still receive every pass free with no payment required.

This gateway layer is also designed as the foundation for moving payments to a Zambian company later: every payment is recorded in one unified ledger with its gateway and merchant account label, and switching which gateway or merchant account handles a pass is a configuration change rather than a code rewrite.

---

## Architecture Overview

```mermaid
flowchart TD
  UI["Checkout UI (/passes, /publish, /builder-pass)"]
  API["POST /api/payments/checkout & /api/payments/confirm"]
  WH_FLW["POST /api/flutterwave/webhook"]
  WH_STR["POST /api/stripe/webhook"]
  ADMIN["Admin Panel (/admin) & /api/admin/payment-gateways"]

  ORCH["Pass Checkout Orchestrator (src/lib/passCheckout.ts)"]
  CFG["Gateway Router & Config (src/lib/paymentGateways/config.ts)"]
  REG["Gateway Registry (src/lib/paymentGateways/registry.ts)"]

  STR["Stripe Adapter (adapters/stripe.ts)"]
  FLW["Flutterwave v3 Adapter (adapters/flutterwave.ts)"]

  LEDGER["Unified Payment Table (db.passPayments) + Idempotency (db.processedPaymentEvents)"]
  PASS["Canonical Pass Grants (grantPass / grantUniversityPass)"]

  UI --> API
  API --> ORCH
  WH_FLW --> ORCH
  ADMIN --> CFG
  ADMIN --> ORCH
  ORCH --> CFG
  ORCH --> REG
  REG --> STR
  REG --> FLW
  ORCH --> LEDGER
  ORCH --> PASS
  WH_STR --> STR
```

Every gateway adapter implements one five-method interface in [`src/lib/paymentGateways/types.ts`](../src/lib/paymentGateways/types.ts):

| Method | Purpose |
| --- | --- |
| `createCheckout` | Creates a hosted checkout session and returns a redirect URL and reference |
| `confirmPayment` | Verifies a transaction server-side against the gateway API (checking status, amount, currency, and `tx_ref`) |
| `handleWebhook` | Authenticates and parses an incoming webhook event |
| `refund` | Issues a full or partial refund against a settled transaction |
| `cancelSubscription` | Cancels a recurring payment plan/subscription while keeping access until current expiry |

---

## Supported Gateways & Payment Methods

### 1. Stripe (`adapters/stripe.ts`)

- Wraps the existing Stripe Checkout session creation and verification in [`src/lib/payments.ts`](../src/lib/payments.ts) with no behaviour change.
- Supports Credit / Debit Card, Apple Pay, and Google Pay in **USD**.
- Redirect confirmation runs server-side against `/v1/checkout/sessions/{id}` before activating any pass.

### 2. Flutterwave (`adapters/flutterwave.ts`)

- Uses the official **Flutterwave v3 Standard** hosted checkout API (`POST /v3/payments`).
- **ZMW Mobile Money (`mobilemoneyzambia`):** supports **MTN MoMo**, **Airtel Money**, and **Zamtel Kwacha** in Zambian Kwacha (`ZMW`).
- **Cards (`card`):** supports Visa and Mastercard in **ZMW**, **USD**, and **AUD**.
- Every checkout includes `pass`, `plan`, `account_id` (normalized account email), `tx_ref`, `billing_mode`, `merchant_account_id`, and (for Branding Passes) `university_id` in Flutterwave `meta`.

### Choosing a Gateway at Checkout

- When **both** gateways are enabled and configured, the buyer sees both options at checkout along with an explicit **Country / Currency** selector (`International (USD)`, `Zambia (ZMW)`, `Australia (AUD)`).
- Gateway ordering is driven by the buyer's explicit country or currency choice — **never guessed from IP address alone**:
  - Choosing **Zambia** or **ZMW** places **Mobile Money (MTN MoMo, Airtel Money, Zamtel Kwacha)** first as the recommended option, followed by Flutterwave Card and Stripe Card.
  - Choosing **USD** places Stripe Card first, with Flutterwave Card and Mobile Money available alongside it.
  - Choosing **AUD** highlights Flutterwave Card (direct AUD billing) alongside Stripe Card (USD).
- Manual reference submissions (PayPal, Bank Transfer / Wise, and manual Mobile Money when Flutterwave is off) and University Credit swaps continue to work unchanged.

---

## Recurring Passes vs. Prepaid Mobile Money

- **Recurring card passes (Flutterwave):** Monthly and yearly card checkouts on Flutterwave attach a Flutterwave Payment Plan (`POST /v3/payment-plans` with interval `monthly` or `yearly`, cached per pass/plan/currency/merchant account or configured via `FLW_PLAN_<PASS>_<PLAN>_<CURRENCY>`). When Flutterwave bills a renewal, the `charge.completed` webhook verifies the new transaction server-side and extends the pass's `expiresAt` by one full billing period. Buyers can stop auto-renewal at any time via `POST /api/payments/subscription/cancel` (or the **Cancel auto-renewal** button on their active pass card).
- **Prepaid mobile money fallback:** Zambian mobile money providers do not support card-style silent auto-debit on Flutterwave. When a buyer selects mobile money, checkout automatically sets `billingMode: "prepaid"` (omitting `payment_plan`), grants the full monthly or annual period upon verified payment, and sets `renewalReminderAt` to 5 days before expiry. Administrators (or a scheduled job) can dispatch due reminder emails via `sendDuePrepaidRenewalReminders` (or the **Send due prepaid reminders** button on `/admin`), and the buyer also sees a clear prepaid notice on their pass page.

---

## Server-Side Verification & Security

The redirect URL after hosted checkout is **never trusted**. Even if a browser navigates directly to `/passes?gateway=flutterwave&status=successful&tx_ref=...`:

1. The server looks up the pending `PassPaymentRecord` created before checkout started.
2. The server calls Flutterwave's official verify endpoint (`GET /v3/transactions/{id}/verify` or `GET /v3/transactions/verify_by_reference?tx_ref=...`).
3. Before granting any pass, the server asserts **all four** conditions:
   - Flutterwave reports `status === "successful"`
   - `tx_ref` matches the expected checkout reference (`TX_REF_MISMATCH` otherwise)
   - `currency` matches the expected checkout currency (`CURRENCY_MISMATCH` otherwise)
   - `amount` (in integer minor units) matches the expected pass price (`TAMPERED_AMOUNT` otherwise)
4. If any check fails, the payment record is marked `failed` with the reason, an error is returned, and **no pass is granted**.

---

## Webhooks & Idempotency

### Flutterwave Webhook (`POST /api/flutterwave/webhook`)

1. Set your webhook URL in the Flutterwave dashboard to:
   ```text
   https://youteachyou.com/api/flutterwave/webhook
   ```
2. Copy the Secret Hash you set in Flutterwave into `FLW_SECRET_HASH` in `.env.local` (or production environment).
3. Every incoming webhook must send the `verif-hash` header matching `FLW_SECRET_HASH` (compared with `crypto.timingSafeEqual`). Missing or mismatched headers return `401`; missing server configuration fails closed with `500`.
4. **Idempotency:** Every processed transaction is recorded in `db.processedPaymentEvents` (keyed by event/transaction ID) and guarded by `passGranted: true` on the `PassPaymentRecord`.
   - If the same webhook arrives twice (or arrives after the buyer already returned to `/passes` and verified on redirect), the second request returns `200 { received: true, duplicate: true }` and **never grants or extends the pass twice**.
   - If a **new** recurring renewal charge arrives later with a **new** Flutterwave transaction ID, it is verified server-side, logged as a new row in `db.passPayments`, and extends the pass by one period.
5. `subscription.cancelled` webhooks mark `subscriptionCanceledAt` on the pass while keeping access active until the current `expiresAt`.

### Stripe Webhook (`POST /api/stripe/webhook`)

Unchanged — continues to verify `stripe-signature` against `STRIPE_WEBHOOK_SECRET` / `STRIPE_THIN_WEBHOOK_SECRET`.

---

## Environment Variables & Secrets

Add these variables to `.env.local` (never commit real keys; use test keys while developing):

| Variable | Default | Purpose |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | *(empty)* | Stripe secret key (`sk_test_...` or `sk_live_...`) |
| `STRIPE_WEBHOOK_SECRET` | *(empty)* | Stripe webhook signing secret (`whsec_...`) |
| `STRIPE_MERCHANT_ACCOUNT_ID` | `default` | Logical merchant account label for Stripe records |
| `FLW_PUBLIC_KEY` | *(empty)* | Flutterwave public key (`FLWPUBK_TEST-...` or `FLWPUBK-...`) |
| `FLW_SECRET_KEY` | *(empty)* | Flutterwave secret key (`FLWSECK_TEST-...` or `FLWSECK-...`) |
| `FLW_SECRET_HASH` | *(empty)* | Secret hash verified against Flutterwave's `verif-hash` webhook header |
| `FLW_ENV` | `test` | `test` (sandbox) or `live` |
| `FLW_MERCHANT_ACCOUNT_ID` | `default` | Logical merchant account label for Flutterwave records |
| `YTY_PASS_ZMW_PER_USD` | *(FX table)* | Optional explicit ZMW-per-USD conversion rate for passes |
| `YTY_PASS_AUD_PER_USD` | *(FX table)* | Optional explicit AUD-per-USD conversion rate for passes |

When neither `YTY_PASS_ZMW_PER_USD` nor `YTY_PASS_AUD_PER_USD` is set, pass amounts in ZMW and AUD are calculated automatically from the platform FX rates (`db.creditFxRates` / `DEFAULT_FX_RATES_TO_AUD` in `src/lib/creditsShared.ts`).

---

## Admin Settings & Unified Payment Records

On **`/admin`** (under **Stripe & Flutterwave Settings**, backed by `/api/admin/payment-gateways`), site administrators can:

- Turn **Stripe** on or off independently.
- Turn **Flutterwave** on or off independently.
- Set the active **merchant account profile** for each gateway (e.g. `default` or `zm-company`).
- Optionally pin any individual pass (`publishing`, `voice`, `certificates`, `builder`, `branding`) to prefer Stripe or Flutterwave.
- Inspect every payment across both gateways in one unified table (`db.passPayments`), storing:
  - `gateway` (`stripe` or `flutterwave`)
  - `merchantAccountId` (e.g. `default`, `zm-company`)
  - `gatewayRef` (`cs_...` or `tx_ref`) and `gatewayTransactionId`
  - `amount`, `amountMinor`, and `currency` (`USD`, `AUD`, `ZMW`)
  - `paymentMethod`, `billingMode` (`one-time`, `subscription`, `prepaid`), and `status` (`pending`, `succeeded`, `failed`, `refunded`, `canceled`)
- Filter payments by gateway or status, trigger refunds via the gateway adapter, or send due prepaid renewal reminders.

---

## Switching a Gateway's Merchant Account Later (e.g. Moving to a Zambian Company)

Because every gateway adapter resolves credentials by **merchant account profile** and every `PassPaymentRecord` stores `merchantAccountId`, moving payments to a Zambian company (either all at once or one pass at a time) requires **zero code changes**:

1. **Provision credentials for the new legal entity** (for example, profile name `zm-company`) and add its scoped secrets to the server's `.env.local` (or deployment environment):
   ```bash
   # Scoped credentials for merchant profile "zm-company"
   FLW_MERCHANT_ZM_COMPANY_PUBLIC_KEY=FLWPUBK-...
   FLW_MERCHANT_ZM_COMPANY_SECRET_KEY=FLWSECK-...
   FLW_MERCHANT_ZM_COMPANY_SECRET_HASH=new-entity-webhook-secret
   FLW_MERCHANT_ZM_COMPANY_ENV=live
   ```
   (The same pattern works for Stripe via `STRIPE_MERCHANT_<PROFILE>_SECRET_KEY` and `STRIPE_MERCHANT_<PROFILE>_WEBHOOK_SECRET`.)
2. **Switch the active merchant account in `/admin`:**
   - To move **all** Flutterwave payments at once: change the Flutterwave **Merchant account profile** field on `/admin` from `default` to `zm-company` and save (or set `FLW_MERCHANT_ACCOUNT_ID=zm-company`).
   - To migrate **one pass at a time** (for example, only `publishing` first): set `merchantAccounts.byPass.publishing = { gateway: "flutterwave", merchantAccountId: "zm-company" }` via `POST /api/admin/payment-gateways`.
3. **Update the Flutterwave webhook URL / secret** for the new entity's Flutterwave dashboard so `verif-hash` matches `FLW_MERCHANT_ZM_COMPANY_SECRET_HASH` (or update `FLW_SECRET_HASH` once cut over completely).
4. **Reconcile cleanly from one table:** All historical payments keep `merchantAccountId: "default"` and all new payments record `merchantAccountId: "zm-company"` in `db.passPayments`, so accounting exports and refunds automatically use each payment's original merchant account without mixing entities.
