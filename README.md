# You Teach You

Build your own university, take one course, or follow a curriculum someone else maintains. The same account can do all three.

- [Design decisions](docs/design.md) explains the visual identity and the learning experience.
- [Teaching and enrolment](docs/courses.md) explains invitations, course offers and private progress.
- [GitHub project](https://github.com/users/gmutale/projects/25) tracks delivery and future experiments. [Repository issues](https://github.com/gmutale/YouTeachYou/issues) describe the work.

## Local development

Use Node 22.18+ and npm. Run `npm ci`, copy `.env.example` to `.env.local` for a fresh checkout and run `npm run dev`. Visit [the local app](http://localhost:3000). The first read seeds the ignored file `data/db.json`. Keep this file on persistent storage and back it up before upgrades. Run one server process with this file store.

In development, sign in as Dr. Elena Vance to teach at the public guild. Use Independent Builder in a separate browser profile to try enrolling with no university of your own. The local demo identities are shared test data. Keep the development server local.

Production requires a unique `AUTH_SECRET` and Google OAuth configuration for sign-in. Configure `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` with the callback path `/api/auth/callback/google`. Demo sign-in is disabled in production. Restart with a fresh secret when moving from a demo environment to invalidate its sessions.

## Checks

Run `npm test`, `npm run lint` and `npm run build`. Use `npm start` to serve a production build. The app uses the Next.js App Router, React, Auth.js and Tailwind CSS. Lecture entries represent sessions and shared notes. The app does not host a video transport.
