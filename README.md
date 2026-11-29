# Grev.dad

Grev.dad is the companion site for Grev Home: accounts, profiles, friends and messages, and the
link between a Grev Home console and its grev.dad account.

## Layout

- `src/worker-grev-home.ts` is the Worker entry point. It handles Grev Home's `/api/grev-home/*`
  routes and passes everything else to `src/site-worker.ts`.
- `src/site-worker.ts` serves the sign-in pages, the single app page (`public/app/`) for Home,
  Profile, Friends, Grev Home, Settings and Admin, and the website APIs:
  - `src/site-api.ts`: the `/api/v2` website API;
  - `src/account-api.ts`: sign-up, sign-in, sessions, usernames and the admin account list.
- `migrations/` holds the D1 schema. Database changes are migrations only; requests never alter
  the schema.

## Environments

- `main` deploys to **grev.dad** (Worker `grev-dad`, D1 `grev-dad-production`, R2 `grev-dad-saves`)
  through `.github/workflows/deploy-production.yml` on every push.
- Local development uses `wrangler.jsonc`'s top level (D1 `grev-dad-dev`, R2 `grev-dad-saves-dev`):

```bash
npm install
npx wrangler d1 migrations apply grev-dad-dev --local
npx wrangler dev --local
```

## Checks

```bash
npm run typecheck
npm run verify:grev-home
npm run verify:profile-tiles
node scripts/e2e-grev-home-client.mjs http://localhost:8787
```

## Required GitHub secrets

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN` (Workers, D1 and **Workers R2 Storage: Edit**)
- `LADMIN_BOOTSTRAP_PASSWORD` (the protected Owner account the deploy configures)
- `RETROACHIEVEMENTS_API_KEY` (optional: the RetroAchievements Web API key, set on the worker each deploy)

Secrets live only in GitHub and Cloudflare, never in this repository.
