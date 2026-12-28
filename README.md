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
- **Sign-in rate limiting & proxy header:** Per-account lockout (5 wrong PINs for 5 minutes) is the primary guard for student sign-in. The per-address rate limit counts **only failed sign-ins** (successful sign-ins never consume the limit, so a whole class behind one shared address can sign in together) and defaults to 60 failed attempts per 5 minutes per address — configurable via `YTY_SIGNIN_RATE_LIMIT_MAX` and `YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS`. By default (`YTY_TRUSTED_PROXY=apache` or unset), rate limiting reads only the rightmost `X-Forwarded-For` address appended by Apache and ignores client-supplied `X-Forwarded-For`, `CF-Connecting-IP`, and `X-Real-IP` headers. **A site behind Cloudflare must set `YTY_TRUSTED_PROXY=cloudflare` and lock the origin server to Cloudflare** (for example, firewalling ports 80/443 to Cloudflare IP ranges and/or requiring Cloudflare Authenticated Origin Pulls in Apache); otherwise the default `apache` mode sees Cloudflare's proxy addresses and everyone shares Cloudflare's addresses. Never enable `YTY_TRUSTED_PROXY=cloudflare` without locking the origin to Cloudflare, or a direct caller could spoof `CF-Connecting-IP`. Set `YTY_TRUSTED_PROXY=none` to ignore all proxy headers.

## Checks

Run `npm test`, `npm run lint` and `npm run build`. Use `npm start` to serve a production build. The app uses the Next.js App Router, React, Auth.js and Tailwind CSS. Lecture entries represent sessions and shared notes (live streaming transport is not hosted by the app, while uploaded course video, audio, and images are stored privately with server-side low-data versions).

## Platform capabilities

- **About (`/about`) and Guidelines (`/guidelines`):** Plain-language overview and community rules.
- **Production data:** Production (`NODE_ENV=production`) starts with an empty `data/db.json` (no seeded demo universities or lectures) unless `YTY_SEED_DEMO=1` is set.
- **Private uploads (`/api/uploads`):** Course files (including video such as MP4, WebM, MOV, and OGG up to `YTY_MAX_VIDEO_UPLOAD_MB`, default 100 MB, and images, audio, PDFs, and documents up to 10 MB), university logos, assignment hand-ins, and NGO proof documents are stored under `data/uploads/` with server-verified scope, ownership, and course/university write checks. Files are served only to authorized viewers with HTTP `Range` support for media playback and strict `Content-Type` and `X-Content-Type-Options: nosniff` headers. Assignment hand-ins only accept `/api/uploads/...` files uploaded by that learner for that course, and NGO applications only accept the applicant's own NGO upload.
- **Low-data mode & server-side media versions (requires `ffmpeg`):** Install `ffmpeg` on the server (or set `YTY_FFMPEG_PATH`). After a course media file is uploaded, a non-blocking server background job builds lighter versions and stores each as its own access-checked `UploadRecord` linked to the original with its byte size: for video, a low-resolution video (`light-video`), an audio-only MP3 (`audio-only`), and an optional automatic transcript; for images, a resized compressed copy (`light-image`); for audio, a lower-bitrate copy (`light-audio`). Automatic speech-to-text transcription is optional and configured via `YTY_STT_ENDPOINT` (with optional `YTY_STT_API_KEY` and `YTY_STT_MODEL`); teachers can always write, edit, upload (`.txt`, `.vtt`, `.srt`, `.md`), and translate transcripts directly. Light versions are selected by default when the browser's Network Information API reports a slow or metered connection, when the learner sets **Data mode** to light, or when a university sets light mode as its course default. Every item clearly displays the active version and its size alongside one-tap buttons for all other versions. The course download page (`/university/[id]/courses/[courseId]/download`) shows full and light package sizes up front and lets learners download **light**, **full**, or **per-item** offline packages (`YTY_MAX_PACKAGE_INLINE_MB`, default 50 MB per embedded file).
- **Offline PWA (`/offline`) on shared devices:** `/offline` is statically rendered with no user identity baked into cached HTML, and `public/sw.js` precaches it with `credentials: "omit"`. Offline identity is chosen on the client using a **separate device offline PIN or passphrase** (minimum 8 characters, 10+ recommended — never reusing or storing anything derived from the online sign-in PIN), verified against a salted PBKDF2 hash in IndexedDB with the same 5-attempt lockout as online sign-in. Each account's offline courses and queued hand-ins (including file/photo attachments) are encrypted at rest in IndexedDB with a per-account AES-256-GCM key derived from its device offline PIN (with a separate salt), cleared from memory on **Switch user** or **Sign out**, and refused queued hand-ins (for example, if the learner is not enrolled) are reported and removed rather than retried forever.
- **Confirmed email upgrades:** Student-PIN accounts can upgrade to a real email address via a 6-digit code emailed to the new inbox (`RESEND_API_KEY` or `SMTP_HOST` + `EMAIL_FROM`). Codes are stored hashed, expire after 30 minutes, lock out after 5 wrong attempts, and are never returned to the browser. Until email delivery is configured, self-serve upgrades are turned off and a university owner/admin can confirm the student's email in person. Sessions refresh automatically after confirmation so the old identity is no longer used.
- **Cloning & course reuse:** Universities can set `Permit cloning` (`none`, `selected`, `everyone`) so permitted users can clone courses/materials into their own private university (excluding learners, progress, and comments), or copy individual visible courses via **Copy to my university**.
- **University branding:** Owners can upload a university logo (stored as a private/listing-checked upload rather than an outside link) and set contrast-checked brand colours (`#RRGGBB`) shown on the university page, course pages, Discover listings, course offers, quizzes, certificates, and `/offline` while platform chrome keeps the You Teach You look.
- **Thinking quizzes, certificates & lesson discussion:** Teachers can attach translatable quizzes (open “why/how” plus auto-marked multiple choice and short answer with worked explanations and a non-blocking recall-question nudge) to courses or lessons, confirm course completion to issue PDF-downloadable, rate-limited publicly verifiable certificates (`/verify`, private by default, showing only chosen public fields and supporting withdrawal), and run moderated lesson discussions with class/university/public visibility and children's safeguards (display names only, never public for university-made student accounts, link/image controls, word filter). All three work offline using downloaded course packages and the encrypted per-account queue.
- **On-device read-aloud:** Lessons, quiz questions and answer options, assignment instructions, discussion posts, study circle posts, lecture notes, and transcripts include a **Listen** button powered strictly by the browser's built-in on-device speech synthesis (`speechSynthesis`, excluding remote cloud voices so no lesson text ever leaves the device and no extra data is used; the button is hidden where speech synthesis is unsupported unless a teacher recording is attached). Read-aloud matches the language tag of the active course or translation, lets learners pick a preferred voice per language and remember their speed (`0.75x`–`1.5x`), highlights and scrolls the active sentence (and word where boundary events allow), supports play/pause and sentence back/forward, works offline on downloaded courses in `/offline`, works with keyboards and screen readers (never auto-starting and stopping on page leave or screen-reader navigation), and shows a plain message with alternatives (another available language or an optional teacher-recorded audio upload stored with the existing private course upload checks) when the device has no voice for that language.
- **Study circles (`/university/[id]/courses/[courseId]/circles/[circleId]`):** Learners enrolled in a course can form open or invite-only study circles (default size cap of 8, configurable per university in Settings), set meetups (`in-person` or `online` with an optional place or link note, stored in UTC and displayed in each member's own time zone with quiet in-app reminders shortly before start), post check-in messages and rate-limited gentle nudges, and opt into sharing their course progress with the circle using the same both-sides consent rule (off by default, turn off any time, never shown outside the circle). Children's accounts are strictly limited to circles within their own university/class with no private one-to-one messaging, lesson discussion safeguards (reporting, moderation, word filter, link/image limits, paused learners) apply to circle posts, and teachers/university admins have full oversight across every circle in their university (including removing posts or members). Circle pages, member lists, next meetups, and recent posts are saved encrypted for offline reading in `/offline`, and posts written offline queue in the encrypted per-account queue and sync when online. All circle screens use the translation system and support keyboards, screen readers, and small phones.
- **Environment variables:** See [`.env.example`](.env.example) for `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `YTY_ADMIN_EMAILS`, `YTY_TRUSTED_PROXY`, `YTY_SIGNIN_RATE_LIMIT_MAX`, `YTY_SIGNIN_RATE_LIMIT_WINDOW_SECONDS`, `YTY_CERT_VERIFY_RATE_LIMIT_MAX`, `YTY_FFMPEG_PATH`, `YTY_MAX_VIDEO_UPLOAD_MB`, `YTY_MAX_PACKAGE_INLINE_MB`, `YTY_STT_ENDPOINT`, `YTY_STT_API_KEY`, `YTY_STT_MODEL`, `EMAIL_FROM`, `RESEND_API_KEY`, `SMTP_*`, and `STRIPE_SECRET_KEY`.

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
