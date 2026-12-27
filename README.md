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

## Checks

Run `npm test`, `npm run lint` and `npm run build`. Use `npm start` to serve a production build. The app uses the Next.js App Router, React, Auth.js and Tailwind CSS. Lecture entries represent sessions and shared notes. The app does not host a video transport.

## Platform capabilities

- **About (`/about`) and Guidelines (`/guidelines`):** Plain-language overview and community rules.
- **Production data:** Production (`NODE_ENV=production`) starts with an empty `data/db.json` (no seeded demo universities or lectures) unless `YTY_SEED_DEMO=1` is set.
- **Private uploads (`/api/uploads`):** Course files, assignment hand-ins, and NGO proof documents are stored under `data/uploads/` and served only to authorized learners, teachers, or platform admins with strict `Content-Type` and `X-Content-Type-Options: nosniff` headers.
- **Offline PWA (`/offline`):** Courses and assignment hand-in queues are stored in IndexedDB scoped to the signed-in account on shared devices. The service worker (`public/sw.js`) caches only static assets and `/offline`, never signed-in HTML pages.
- **Cloning & course reuse:** Universities can set `Permit cloning` (`none`, `selected`, `everyone`) so permitted users can clone courses/materials into their own private university (excluding learners, progress, and comments), or copy individual visible courses via **Copy to my university**.
- **University branding:** Owners can set a custom logo and contrast-checked brand colours (`#RRGGBB`) on their university's own pages while platform pages keep the You Teach You look.
- **Environment variables:** See [`.env.example`](.env.example) for `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_URL`, `YTY_ADMIN_EMAILS`, and `STRIPE_SECRET_KEY`.
