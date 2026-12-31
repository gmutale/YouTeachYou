# Pricing & Pass Structure

You Teach You does not charge per learner or force creators into a single expensive SaaS tier. Learning and private study are always free, verified not-for-profits get every pass free, and commercial creators or organisations buy only the individual passes they actually need.

---

## Core principles

1. **Learners never pay.** Studying public courses, enrolling, completing quizzes and assignments, downloading offline packages, building a portfolio, and using university-issued Student ID & PIN accounts are **$0 forever**.
2. **Private study and manual drafting are free.** Anyone can build a private university, author courses manually, record teacher audio, and use built-in on-device read-aloud without a pass.
3. **Verified not-for-profits get all five passes free.** Registered charities, community schools, and NGOs receive Publishing, Enhanced Voice, Certificate, Builder, and per-university Branding Passes (for every university they own) at no cost, subject to standard usage limits. Site admins' accounts and universities are covered the same way.
4. **Separate, independent passes.** Instead of bundling AI generation, cloud voice, certificates, and institutional branding into one high-priced plan, each capability is an independent pass with its own monthly or annual plan and expiry date.
5. **Non-destructive expiry.** When a pass ends, nothing is deleted. Courses, learners, progress, already-issued certificates, already-downloaded offline packages, and saved branding settings remain intact; only the pass-gated capability pauses until renewal.

---

## Architecture overview

```text
                    +-------------------------------------------+
                    |  Single Source of Truth                   |
                    |  src/lib/payments.ts (PASS_PRICE_CONFIG)  |
                    |  + env overrides (YTY_PASS_*_CENTS)       |
                    +---------------------+---------------------+
                                          |
            +-----------------------------+-----------------------------+
            |                             |                             |
            v                             v                             v
  Public Pricing Page            Signed-In Checkout            Server Enforcement
  /pricing (anonymous &          /passes, /publish,            src/lib/vetting.ts
  signed-in, dynamic SSR)        /builder-pass, /credits       - hasPass(db, email, kind)
                                 (Stripe + credit swaps)       - hasUniversityPass(db, uniId, "branding")

  Pass Scopes:
  ├── Account-level (4 passes on UserAccount.passes)
  │   ├── Publishing Pass     (requires creator approval)
  │   ├── Enhanced Voice Pass (metered ElevenLabs TTS cap)
  │   ├── Certificate Pass    (requires creator approval; checked on university owner)
  │   └── Builder Pass        (metered AI Prompt-to-Build daily cap)
  └── University-level (1 pass on University.brandingPass)
      └── Branding Pass       (belongs to the university, not the buyer)
```

---

## Current pricing ladder

All default prices are in US dollars (stored as integer cents in `src/lib/payments.ts`), with a consistent **26%–31% annual discount** across all five passes.

| Pass | Scope | Approval needed? | Monthly | Annual | Annual savings | Env vars (USD cents) |
| --- | --- | --- | --- | --- | --- | --- |
| **Certificate Pass** | Per account | Yes | $5 / month | $42 / year | 30% | `YTY_PASS_CERTIFICATES_MONTHLY_CENTS`, `YTY_PASS_CERTIFICATES_ANNUAL_CENTS` |
| **Publishing Pass** | Per account | Yes | $7 / month | $59 / year | 30% | `YTY_PASS_PUBLISHING_MONTHLY_CENTS`, `YTY_PASS_PUBLISHING_ANNUAL_CENTS` |
| **Branding Pass** | **Per university** | No | $9 / month | $79 / year | 27% | `YTY_PASS_BRANDING_MONTHLY_CENTS`, `YTY_PASS_BRANDING_ANNUAL_CENTS` |
| **Enhanced Voice Pass** | Per account | No | $10 / month | $89 / year | 26% | `YTY_PASS_VOICE_MONTHLY_CENTS`, `YTY_PASS_VOICE_ANNUAL_CENTS` |
| **Builder Pass** | Per account | No | $12 / month | $99 / year | 31% | `YTY_PASS_BUILDER_MONTHLY_CENTS`, `YTY_PASS_BUILDER_ANNUAL_CENTS` |

---

## Reasoning & unit economics by pass

### 1. Certificate Pass — $5/month · $42/year (save 30%)
- **Marginal cost:** Near zero. Certificates are generated locally as PDFs (`src/lib/certificatePdf.ts`) and verified against the local database at `/verify`.
- **Pricing rationale:** Priced as a low-friction add-on to Publishing so an independent teacher who wants public courses plus verifiable credentials pays **$12/month ($101/year)** combined.
- **Guardrails:** Requires an approved creator account so public certificates stay trustworthy. Checked against the university owner's pass so collaborators can issue certificates on the university's behalf; previously issued certificates remain valid and verifiable if the pass expires.

### 2. Publishing Pass — $7/month · $59/year (save 30%)
- **Marginal cost:** Low-to-moderate fixed hosting, bandwidth, private upload storage (including `ffmpeg` low-data transcoding), and human creator-vetting overhead.
- **Pricing rationale:** Intentionally kept affordable once Enhanced Voice and Certificates were split into separate passes, serving as the accessible entry point for independent educators worldwide.
- **Guardrails:** Requires creator vetting approval before content is visible to other people.

### 3. Branding Pass — $9/month · $79/year per university (save 27%)
- **Marginal cost:** Negligible (small private uploads for logo, tab/offline icon, and home banner; bundled offline-safe fonts with zero third-party font hosting).
- **Why per university:** Branding belongs to the institution, not the individual account. A creator or organisation running three distinct universities pays for three Branding Passes; if ownership transfers, the pass stays with the university; cloning a university copies branding settings but not the pass.
- **Pricing rationale:** Positioned at **$9/month ($79/year)** per university to stay within reach of small private schools, local training centres, and emerging-market academies (matching the platform's 7 supported languages: `en`, `es`, `fr`, `pt`, `sw`, `ny`, `bem`), while still scaling revenue naturally with multi-campus organisations.
  - *B2B option to revisit later:* If demand comes primarily from corporate training teams and larger commercial academies, **$15/month ($129/year)** per university is a viable higher-value tier (since NGOs and community schools already receive it free).
- **Legacy migration:** Universities that configured branding while it was free can be granted a configurable grace period (`YTY_BRANDING_GRACE_DAYS`, default 30 days) using `npm run migrate:branding`.

### 4. Enhanced Voice Pass — $10/month · $89/year (save 26%)
- **Marginal cost (metered API):** Driven by ElevenLabs (`eleven_multilingual_v2`, configured in `src/lib/tts/config.ts`).
  - Default per-pass cap: `YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS=50000` characters/month (platform cap: `500,000` characters/month).
  - At typical ElevenLabs Creator/Pro/Scale rates (~$0.165–$0.22 per 1,000 characters), a pass holder who consumes 100% of the 50,000-character monthly cap costs roughly **$8.25–$11.00/month** in upstream API fees, plus Stripe processing (~2.9% + $0.30).
  - Server-side lesson audio caching (`scope="tts"`) reuses generated audio across replays and across pass holders, keeping typical monthly usage well below the 50k cap once courses are cached.
- **Pricing rationale:** **$10/month ($89/year)** sits just below Builder Pass while covering expected average ElevenLabs usage. Built-in on-device speech synthesis and teacher-recorded audio always remain free.
- **Margin levers if heavy usage grows:**
  1. Lower `YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS` from `50000` to `35000` (~45–60 minutes of fresh audio/month on top of cached lessons), **or**
  2. Raise the pass price via env vars to **$12/month ($99/year)** to match Builder Pass and protect margin even at 100% cap utilization.

### 5. Builder Pass — $12/month · $99/year (save 31%)
- **Marginal cost (metered API):** Driven by upstream LLM token usage during Prompt-to-Build planning and agent steps, bounded by `YTY_AI_DAILY_BUILD_LIMIT` and per-build course/lesson/quiz/step limits.
- **Pricing rationale:** Sits at the top of the single-pass ladder to reflect metered AI inference costs while remaining affordable for individual educators who only buy it during active curriculum-authoring months (manual authoring stays free).

---

## How common combinations compare

| Buyer profile | Passes used | Monthly total | Annual total |
| --- | --- | --- | --- |
| **Learner / student / private self-study** | None | $0 | $0 |
| **Verified NGO / charity / community school** | All 5 passes (any number of universities) | $0 | $0 |
| **Independent teacher** | Publishing + Certificates | $12 / month | $101 / year |
| **Small private school / training centre** | Publishing + Certificates + Branding (1 uni) | $21 / month | $180 / year |
| **Full-featured commercial creator** | All 5 passes (1 uni) | $43 / month | $368 / year |

For reference, typical hosted LMS platforms (such as Teachable, Thinkific, or Kajabi) generally start between **$39 and $149/month** and often restrict custom branding or certificates to higher tiers. You Teach You's modular pass structure keeps the common school setup (**$21/month**) significantly more accessible while ensuring metered API features (AI Builder and ElevenLabs Voice) pay for themselves.

---

## Ways to pay

You Teach You supports six payment options (rendered from `getPassPaymentOptions()` in `src/lib/payments.ts` on both `/pricing` and `/passes`):

1. **Credit or Debit Card via Stripe *(Preferred · Instant activation)*** — Visa, Mastercard, or Amex. Clearly badged as the **Preferred** option because it activates passes automatically with zero manual verification delay and lowest processing overhead.
2. **Apple Pay / Google Pay *(Instant activation)*** — Express mobile and browser wallet checkout through Stripe.
3. **PayPal *(Wallet or transfer)*** — Users pay with PayPal and submit their transaction ID via `/api/payments/manual` for one-click admin confirmation on `/admin` (instructions configurable via `YTY_PAYPAL_DETAILS`).
4. **Bank Transfer / Wise *(Schools & organisations)*** — Designed for schools, colleges, and institutions without corporate cards; users submit their transfer reference for admin verification (instructions configurable via `YTY_BANK_TRANSFER_DETAILS`).
5. **Mobile Money *(M-Pesa, MTN MoMo, Airtel Money)*** — Phone-based payments for East and Southern Africa; users submit their SMS receipt reference for admin verification (instructions configurable via `YTY_MOBILE_MONEY_DETAILS`).
6. **University Credits *(Earned on platform)*** — Contributors swap earned University Credits for any pass (including a Branding Pass for a chosen university) at `/credits`.

Verified not-for-profits and NGOs can also apply on `/passes` to receive all five passes free.

---

## Configuring, overriding, or hiding prices

- **Code defaults:** `PASS_PRICE_CONFIG` in `src/lib/payments.ts`.
- **Environment overrides:** Set any `YTY_PASS_<KIND>_MONTHLY_CENTS` or `YTY_PASS_<KIND>_ANNUAL_CENTS` variable in `.env.local` (values in US cents, e.g. `1500` for $15.00) and restart the server.
- **Hiding a pass's Buy button:** Set a pass's env var(s) to `"unset"` or `"none"`. The public `/pricing` page shows *"Pricing coming soon"*, checkout UI hides the Buy button, and the server refuses checkout with `PASS_PRICE_NOT_SET`.
- **Public vs. signed-in pages:**
  - `/pricing` is dynamically server-rendered (`force-dynamic`) and visible to **anonymous visitors** as well as signed-in users, always reflecting current live prices.
  - `/passes` (plus `/publish` and `/builder-pass`) handles checkout, renewal, NGO applications, and per-university Branding Pass selection.
  - `/credits` lets community contributors swap **University Credits** for passes (including Branding Passes for a chosen university).

---

## Open pricing choices for future consideration

- **Custom domains** (e.g. `learn.yourschool.org`): Not yet built; decide later whether custom domains belong inside Branding Pass or as a separate infrastructure add-on.
- **Branding Pass B2B adjustment:** Revisit $9/mo vs. $15/mo per university once real commercial vs. small-school adoption data comes in.
- **Enhanced Voice cap vs. price:** Monitor `/admin` monthly TTS character logs and adjust `YTY_TTS_MONTHLY_CHAR_LIMIT_PER_PASS` or `YTY_PASS_VOICE_*_CENTS` if average per-pass utilization approaches 50,000 characters/month.
- **Branded emails & platform attribution:** Currently, the You Teach You platform header/name remains visible on branded universities and emails use platform branding; decide later whether white-label emails or reduced attribution warrant a higher tier.
