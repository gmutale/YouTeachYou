<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# You Teach You — Agent Guidelines

## Local Development (`nebula`)

- **Host:** `nebula` (local Ubuntu workstation)
- **App Server:** `npm run dev` on `http://localhost:3000` (or `npm run build && npm run start`).

## Hosting & Deployment (`nix03.atihow.com`)

- **Server:** `nix03.atihow.com`
- **SSH User:** Use `deploy@nix03.atihow.com` for deploying, building, and updating the application. Only use `root@nix03.atihow.com` when privileged system operations are required (such as managing `systemd` units, Apache2 virtual hosts, or `/etc/ssl`).
- **Do not deploy the git repository:** Never copy `.git/`, clone the repository onto the remote server, or upload `README.md` / `AGENTS.md`.
- **Node.js / Next.js deploy pattern:**
  ```bash
  rsync -az --delete --exclude='.git' --exclude='node_modules' --exclude='.next' --exclude='.env*' --exclude='data' ./ deploy@nix03.atihow.com:/opt/youteachyou/
  ssh deploy@nix03.atihow.com "cd /opt/youteachyou && npm ci && npm run build"
  ```
  Then restart the service as `root` if managed by `systemd`:
  ```bash
  ssh root@nix03.atihow.com "systemctl restart youteachyou"
  ```

## Git Workflow & Documentation

- **Default branch:** `main` (direct commits for routine updates and `/fast` refreshes; feature branches/PRs for larger changes).
- **Commit style:** Use conventional prefixes (`feat:`, `fix:`, `docs:`, `chore:`) with an imperative summary.
- **Diagrams & Docs:** Write documentation for a reader who has never seen the system before, and keep diagrams in plain-text (ASCII/Mermaid) so they live in git and diff cleanly.

## Browsing & Live Links

- When browsing a website, try `/browse <website>` (using the `browse` skill / `browse` CLI) first.
- Always output a clickable link in the session when referencing the live website.
