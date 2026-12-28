# You Teach You

Build your own university, take one course, or follow a curriculum someone else maintains. The same account can do all three.

- [Design decisions](docs/design.md) explains the visual identity and the learning experience.
- [Teaching and enrolment](docs/courses.md) explains invitations, course offers and private progress.
- [GitHub project](https://github.com/users/gmutale/projects/25) tracks delivery and future experiments. [Repository issues](https://github.com/gmutale/YouTeachYou/issues) describe the work.

## Local development

Use Node 22.18+ and npm. Run `npm ci`, copy `.env.example` to `.env.local` for a fresh checkout and run `npm run dev`. Visit [the local app](http://localhost:3000). The first read seeds the ignored file `data/db.json`. Keep this file on persistent storage and back it up before upgrades. Run one server process with this file store.

In development, sign in as Dr. Elena Vance to teach at the public guild. Use Independent Builder in a separate browser profile to try enrolling with no university of your own. The local demo identities are shared test data. Keep the development server local.

Production requires a unique `AUTH_SECRET` and Google OAuth configuration for sign-in. Configure `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` with the callback path `/api/auth/callback/google`. Demo sign-in is disabled in production. Restart with a fresh secret when moving from a demo environment to invalidate its sessions.

## Hosting and TLS

The production site (`youteachyou.com`, `www.youteachyou.com`) is served behind Apache on `nix03.atihow.com` (`/etc/apache2/sites-available/youteachyou.com.conf`).

- **Certificate:** `/etc/ssl/cloudflare/youteachyou.com.pem` (`root:root`, `644`) — Cloudflare Origin CA certificate (`*.youteachyou.com`, `youteachyou.com`, valid Dec 27 2026 – Dec 23 2041).
- **Private key:** `/etc/ssl/cloudflare/youteachyou.com.key` (`root:root`, `600`).
- **Reload after cert rotation:** `apache2ctl configtest && systemctl reload apache2`.
- **Rate-limit proxy header:** Set `YTY_TRUSTED_PROXY=cloudflare` (or `apache` if serving directly behind Apache) so student sign-in rate limiting keys on the proxy-set client address and ignores spoofed client-supplied `X-Forwarded-For` values.

## Checks

Run `npm test`, `npm run lint` and `npm run build`. Use `npm start` to serve a production build. The app uses the Next.js App Router, React, Auth.js and Tailwind CSS. Lecture entries represent sessions and shared notes. The app does not host a video transport.

## Platform capabilities

- **About (`/about`) and Guidelines (`/guidelines`):** Plain-language overview and community rules.
- **Production data:** Production (`NODE_ENV=production`) starts with an empty `data/db.json` (no seeded demo universities or lectures) unless `YTY_SEED_DEMO=1` is set.
- **Private uploads (`/api/uploads`):** Course files, university logos, assignment hand-ins, and NGO proof documents are stored under `data/uploads/` with server-verified scope, ownership, and course/university write checks. Files are served only to authorized viewers with strict `Content-Type` and `X-Content-Type-Options: nosniff` headers. Assignment hand-ins only accept `/api/uploads/...` files uploaded by that learner for that course, and NGO applications only accept the applicant's own NGO upload.
- **Offline PWA (`/offline`) on shared devices:** `/offline` is statically rendered with no user identity baked into cached HTML, and `public/sw.js` precaches it with `credentials: "omit"`. Offline identity is chosen on the client: each account that signs in on the device is unlocked with its own PIN verified against a salted PBKDF2 hash stored in IndexedDB (never the plaintext PIN), with the same 5-attempt lockout as online sign-in. Courses and queued hand-ins are isolated per unlocked account, **Switch user** returns to the picker, and refused queued hand-ins (for example, if the learner is not enrolled) are reported and removed rather than retried forever.
- **Confirmed email upgrades:** Student-PIN accounts can upgrade to a real email address via a 6-digit code emailed to the new inbox (`RESEND_API_KEY` or `SMTP_HOST` + `EMAIL_FROM`). Codes are stored hashed, expire after 30 minutes, lock out after 5 wrong attempts, and are never returned to the browser. Until email delivery is configured, self-serve upgrades are turned off and a university owner/admin can confirm the student's email in person. Sessions refresh automatically after confirmation so the old identity is no longer used.
- **Cloning & course reuse:** Universities can set `Permit cloning` (`none`, `selected`, `everyone`) so permitted users can clone courses/materials into their own private university (excluding learners, progress, and comments), or copy individual visible courses via **Copy to my university**.
- **University branding:** Owners can upload a university logo (stored as a private/listing-checked upload rather than an outside link) and set contrast-checked brand colours (`#RRGGBB`) shown on the university page, course pages, Discover listings, and course offers while platform chrome keeps the You Teach You look.
- **Environment variables:** See [`.env.example`](.env.example) for `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `YTY_ADMIN_EMAILS`, `YTY_TRUSTED_PROXY`, `EMAIL_FROM`, `RESEND_API_KEY`, `SMTP_*`, and `STRIPE_SECRET_KEY`.

## Production data maintenance

Stop the app (or pause writes) before running one-off maintenance scripts against a live `data/db.json`. Both scripts default to a dry-run preview and create a timestamped backup (`data/db.json.bak-...`) before writing atomically when `--apply` is passed. Set `YTY_DATA_DIR` (or pass `--data-dir <path>`) if `db.json` lives outside `./data`.

### Backfill access records for legacy uploads

Files uploaded before access-checked uploads were added have no `db.uploads` record and return `403`. Run the idempotent upload migration to create missing records from the courses, logos, hand-ins, and NGO applications that reference them:

```bash
npm run migrate:uploads
npm run migrate:uploads -- --apply
```

### Remove seeded demo content from an existing production database

`cloneInitial` keeps demo content out of brand-new production databases. To clean an existing production database that started with seeded data — removing only the seeded demo universities, authors, lectures, goals, and unused `@youteachyou.edu` demo accounts while leaving all real data untouched:

```bash
npm run db:remove-demo
npm run db:remove-demo -- --apply
```
